mod audio;
mod capture;
mod config;
mod processor;
mod types;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;

use capture::{discover_devices_blocking, refresh_monitors_list, spawn_capture, spawn_telemetry_thread};

use config::save_config;
use types::{
    AppState, DeviceInfo, MonitorInfo, RuntimeStats, Settings, StatePayload, UiSettings,
};

static LAST_TRAY_EVENT: OnceLock<Mutex<Option<Instant>>> = OnceLock::new();
static LAST_FOCUS_LOST: OnceLock<Mutex<Option<Instant>>> = OnceLock::new();

fn tray_debounce() -> bool {
    let m = LAST_TRAY_EVENT.get_or_init(|| Mutex::new(None));
    let mut guard = m.lock().unwrap();
    let now = Instant::now();
    if let Some(last) = *guard {
        if now.duration_since(last) < Duration::from_millis(300) {
            return false;
        }
    }
    *guard = Some(now);
    true
}

// 托盘点击切换：后台/最小化 -> 前台；刚在前台 -> 最小化；被遮挡 -> 置前
fn toggle_main_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        let minimized = win.is_minimized().unwrap_or(false);

        if !visible || minimized {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
            return;
        }

        let recently_focused = {
            let m = LAST_FOCUS_LOST.get_or_init(|| Mutex::new(None));
            let guard = m.lock().unwrap();
            match *guard {
                None => true,
                Some(t) => t.elapsed() < Duration::from_millis(500),
            }
        };

        if recently_focused {
            let _ = win.minimize();
        } else {
            let _ = win.set_focus();
        }
    }
}

// 右键菜单“显示/隐藏”专用
fn toggle_window_visible(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        let minimized = win.is_minimized().unwrap_or(false);
        if visible && !minimized {
            let _ = win.hide();
        } else {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
        }
    }
}

fn start_capture_impl(app: AppHandle, state: Arc<Mutex<AppState>>) {
    let stop = {
        let mut st = state.lock().unwrap();
        if st.stats.running {
            return;
        }
        st.stats.running = true;
        st.stats.last_error = None;
        let flag = Arc::new(AtomicBool::new(false));
        st.current_stop = Some(flag.clone());
        st.push_log("Capture thread started");
        flag
    };
    spawn_capture(app, state, stop);
}

fn stop_capture_impl(state: &Arc<Mutex<AppState>>) {
    let mut st = state.lock().unwrap();
    if let Some(flag) = st.current_stop.take() {
        flag.store(true, Ordering::Relaxed);
    }
    st.stats.running = false;
    st.push_log("Capture stop requested");
}

fn persist_throttled(st: &mut AppState) {
    if st.last_save.elapsed() >= Duration::from_millis(300) {
        let _ = save_config(&st.config, &st.config_path);
        st.last_save = Instant::now();
    }
}

fn build_payload(st: &AppState) -> StatePayload {
    let mut stats: RuntimeStats = st.stats.clone();
    stats.total_leds = st.active_settings().total_leds();
    stats.logs = st.logs.iter().cloned().collect();
    StatePayload {
        config: st.config.clone(),
        stats,
        leds: st.leds.clone(),
        monitors: st.monitors.clone(),
        device_telemetry: st.device_telemetry.clone(),
    }
}
#[tauri::command]
fn get_state(state: State<'_, Arc<Mutex<AppState>>>) -> StatePayload {
    let st = state.lock().unwrap();
    build_payload(&st)
}


#[tauri::command]
fn update_settings(
    settings: Settings,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Settings {
    let mut st = state.lock().unwrap();
    let old_mode = st.active_settings().mode.clone();
    st.set_active_settings(settings.clone());
    if old_mode != settings.mode {
        st.push_log(format!("Mode switched: {} -> {}", old_mode, settings.mode));
    }
    if !st.audio_source_active() {
        st.clear_audio_frame();
    }
    persist_throttled(&mut st);
    settings
}


#[tauri::command]
fn update_ui_settings(
    ui: UiSettings,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> UiSettings {
    let mut st = state.lock().unwrap();
    st.config.ui = ui.clone();
    persist_throttled(&mut st);
    ui
}

#[tauri::command]
fn reset_settings(state: State<'_, Arc<Mutex<AppState>>>) -> Settings {
    let mut st = state.lock().unwrap();
    let def = Settings::default();
    st.set_active_settings(def.clone());
    st.clear_audio_frame();
    let _ = save_config(&st.config, &st.config_path);
    st.push_log("Settings reset to defaults");
    def
}

#[tauri::command]
fn switch_profile(
    name: String,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<StatePayload, String> {
    let mut st = state.lock().unwrap();
    if !st.config.profiles.contains_key(&name) {
        return Err(format!("Profile not found: {name}"));
    }
    st.config.active_profile = name.clone();
    if !st.audio_source_active() {
        st.clear_audio_frame();
    }
    let _ = save_config(&st.config, &st.config_path);
    st.push_log(format!("Switched profile: {name}"));
    Ok(build_payload(&st))
}

#[tauri::command]
fn save_profile_as(
    name: String,
    settings: Settings,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<StatePayload, String> {
    let trimmed = name.trim().to_string();
    if trimmed.is_empty() {
        return Err("Profile name is empty".into());
    }
    let mut st = state.lock().unwrap();
    st.config.profiles.insert(trimmed.clone(), settings);
    st.config.active_profile = trimmed.clone();
    if !st.audio_source_active() {
        st.clear_audio_frame();
    }
    let _ = save_config(&st.config, &st.config_path);
    st.push_log(format!("Saved profile: {trimmed}"));
    Ok(build_payload(&st))
}

#[tauri::command]
fn delete_profile(
    name: String,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<StatePayload, String> {
    let mut st = state.lock().unwrap();
    if st.config.profiles.len() <= 1 {
        return Err("Cannot delete the last profile".into());
    }
    if st.config.active_profile == name {
        return Err("Cannot delete active profile".into());
    }
    st.config.profiles.remove(&name);
    let _ = save_config(&st.config, &st.config_path);
    st.push_log(format!("Deleted profile: {name}"));
    Ok(build_payload(&st))
}

#[tauri::command]
fn refresh_monitors(state: State<'_, Arc<Mutex<AppState>>>) -> Vec<MonitorInfo> {
    let list = refresh_monitors_list();
    let mut st = state.lock().unwrap();
    st.monitors = list.clone();
    st.push_log(format!("Refreshed monitors: {} found", list.len()));
    list
}

#[tauri::command]
fn start_capture(app: AppHandle, state: State<'_, Arc<Mutex<AppState>>>) {
    start_capture_impl(app, state.inner().clone());
}

#[tauri::command]
fn stop_capture(state: State<'_, Arc<Mutex<AppState>>>) {
    stop_capture_impl(state.inner());
}

#[tauri::command]
fn clear_logs(state: State<'_, Arc<Mutex<AppState>>>) {
    let mut st = state.lock().unwrap();
    st.logs.clear();
    st.stats.logs.clear();
}

#[tauri::command]
async fn discover_devices(
    port: u16,
    timeout_ms: u64,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<Vec<DeviceInfo>, String> {
    let extra_ip = {
        let st = state.lock().unwrap();
        Some(st.active_settings().esp_ip)
    };
    tauri::async_runtime::spawn_blocking(move || {
        discover_devices_blocking(port, timeout_ms, extra_ip)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn send_test_pulse(ip: String, port: u16, led_count: usize) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let sock = std::net::UdpSocket::bind("0.0.0.0:0").map_err(|e| e.to_string())?;
        let addr = format!("{}:{}", ip.trim(), port);
        let colors = [(255u8, 0u8, 0u8), (0, 255, 0), (0, 0, 255), (255, 255, 255)];
        for (r, g, b) in colors {
            let mut pkt = Vec::with_capacity(3 + led_count * 3);
            pkt.extend_from_slice(&[2, 5, 0]);
            for _ in 0..led_count {
                pkt.push(r);
                pkt.push(g);
                pkt.push(b);
            }
            sock.send_to(&pkt, &addr).map_err(|e| e.to_string())?;
            std::thread::sleep(Duration::from_millis(180));
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn set_autostart(
    app: AppHandle,
    enabled: bool,
    state: State<'_, Arc<Mutex<AppState>>>,
) -> Result<bool, String> {
    use tauri_plugin_autostart::ManagerExt;
    let autolaunch = app.autolaunch();
    if enabled {
        autolaunch.enable().map_err(|e| e.to_string())?;
    } else {
        autolaunch.disable().map_err(|e| e.to_string())?;
    }
    let mut st = state.lock().unwrap();
    st.config.autostart = enabled;
    let _ = save_config(&st.config, &st.config_path);
    Ok(autolaunch.is_enabled().unwrap_or(enabled))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .invoke_handler(tauri::generate_handler![
            get_state,
            update_settings,
            update_ui_settings,
            reset_settings,
            switch_profile,
            save_profile_as,
            delete_profile,
            refresh_monitors,
            start_capture,
            stop_capture,
            clear_logs,
            discover_devices,
            send_test_pulse,
            set_autostart
        ])
                .setup(|app| {
            let (config, path) = config::load_or_init(app.handle());
            let monitors = refresh_monitors_list();
            let state = Arc::new(Mutex::new(AppState::new(config, path, monitors)));
            app.manage(state.clone());

            // 音频线程只启动一次
            let state_audio = app.state::<Arc<Mutex<AppState>>>().inner().clone();
            audio::spawn_audio_thread(state_audio);

            // 系统托盘
            let show_i = MenuItem::with_id(app, "show", "显示/隐藏窗口", true, None::<&str>)?;
            let toggle_i = MenuItem::with_id(app, "toggle", "启停抓屏", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &toggle_i, &quit_i])?;

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "quit" => app.exit(0),
                    "show" => {
                        toggle_window_visible(app);
                    }
                    "toggle" => {
                        let state = app.state::<Arc<Mutex<AppState>>>().inner().clone();
                        let is_running = state.lock().unwrap().stats.running;
                        if is_running {
                            stop_capture_impl(&state);
                        } else {
                            start_capture_impl(app.clone(), state);
                        }
                    }
                    _ => {}
                })
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    let app = tray.app_handle();
                    match event {
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } => {
                            if tray_debounce() {
                                toggle_main_window(app);
                            }
                        }
                        TrayIconEvent::DoubleClick {
                            button: MouseButton::Left,
                            ..
                        } => {
                            if tray_debounce() {
                                toggle_main_window(app);
                            }
                        }
                        _ => {}
                    }
                })
                .build(app)?;

            // 关闭窗口最小化到托盘 + 记录焦点变化
            if let Some(win) = app.get_webview_window("main") {
                let win_for_close = win.clone();
                win.on_window_event(move |event| match event {
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let _ = win_for_close.hide();
                    }
                    WindowEvent::Focused(focused) => {
                        let m = LAST_FOCUS_LOST.get_or_init(|| Mutex::new(None));
                        let mut guard = m.lock().unwrap();
                        if *focused {
                            *guard = None;
                        } else {
                            *guard = Some(Instant::now());
                        }
                    }
                    _ => {}
                });
            }

            // 自动启动抓屏 + 遥测线程
            start_capture_impl(app.handle().clone(), state.clone());
            spawn_telemetry_thread(app.handle().clone(), state.clone());

            Ok(())
        })
                .run(tauri::generate_context!())
        .expect("error while running tauri application");
}