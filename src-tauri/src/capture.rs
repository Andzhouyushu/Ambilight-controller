use std::net::UdpSocket;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter};
use xcap::Monitor;

use crate::processor::{ema_smooth, lerp_leds, sample_leds, spatial_smooth};
use crate::types::{AppState, DeviceInfo, FrameEvent, MonitorInfo, Rgb};

pub fn refresh_monitors_list() -> Vec<MonitorInfo> {
    Monitor::all()
        .map(|list| {
            list.into_iter()
                .enumerate()
                .map(|(index, m)| MonitorInfo {
                    index,
                    name: m.name().unwrap_or_else(|_| format!("Monitor {}", index + 1)),
                    width: m.width().unwrap_or(0),
                    height: m.height().unwrap_or(0),
                    is_primary: m.is_primary().unwrap_or(false),
                })
                .collect()
        })
        .unwrap_or_default()
}

fn pick_monitor(index: usize) -> Option<(Monitor, usize)> {
    let list = Monitor::all().ok()?;
    if list.is_empty() {
        return None;
    }
    let idx = index.min(list.len() - 1);
    let primary_idx = list
        .iter()
        .position(|m| m.is_primary().unwrap_or(false))
        .unwrap_or(0);

    let chosen_idx = if index < list.len() { idx } else { primary_idx };

    list.into_iter()
        .nth(chosen_idx)
        .map(|m| (m, chosen_idx))
}

pub fn spawn_capture(
    app: AppHandle,
    state: Arc<Mutex<AppState>>,
    stop: Arc<std::sync::atomic::AtomicBool>,
) {
    // ---------- 线程 1：抓屏 + 采样（仅在 screen 模式工作） ----------
    {
        let state_cap = state.clone();
        let stop_cap = stop.clone();

        thread::spawn(move || {
            let mut current_monitor: Option<Monitor> = None;
            let mut current_idx: usize = usize::MAX;
            let mut last_monitor_refresh = Instant::now()
                .checked_sub(Duration::from_secs(10))
                .unwrap_or_else(Instant::now);
            let mut last_capture = Instant::now()
                .checked_sub(Duration::from_secs(10))
                .unwrap_or_else(Instant::now);

            let mut prev_ema: Vec<Rgb> = Vec::new();
            let mut prev_idle_frame: Vec<Rgb> = Vec::new();
            let mut idle_count: u32 = 0;
            let mut adaptive_sleeping = false;

            let mut cap_frames = 0u32;
            let mut rate_window = Instant::now();

            while !stop_cap.load(Ordering::Relaxed) {
                let s = {
                    let st = state_cap.lock().unwrap();
                    st.active_settings()
                };

                // 音频/游戏模式暂停屏幕抓取，省 CPU
                if s.mode != "screen" {
                    adaptive_sleeping = false;
                    {
                        let mut st = state_cap.lock().unwrap();
                        st.stats.capture_fps = 0.0;
                        st.stats.adaptive_sleeping = false;
                    }
                    cap_frames = 0;
                    rate_window = Instant::now();
                    thread::sleep(Duration::from_millis(80));
                    continue;
                }

                // 显示器选择
                if current_monitor.is_none()
                    || current_idx != s.monitor_index
                    || last_monitor_refresh.elapsed() >= Duration::from_secs(5)
                {
                    last_monitor_refresh = Instant::now();
                    match pick_monitor(s.monitor_index) {
                        Some((m, idx)) => {
                            let w = m.width().unwrap_or(0);
                            let h = m.height().unwrap_or(0);
                            current_monitor = Some(m);
                            current_idx = idx;
                            let mut st = state_cap.lock().unwrap();
                            st.stats.monitor_size = (w, h);
                            st.push_log(format!("Monitor selected: #{idx} {w}x{h}"));
                        }
                        None => {
                            let mut st = state_cap.lock().unwrap();
                            st.stats.last_error = Some("No monitor found".into());
                            thread::sleep(Duration::from_millis(500));
                            continue;
                        }
                    }
                }

                let cap_fps = if adaptive_sleeping {
                    s.idle_fps.max(1)
                } else {
                    s.capture_fps.max(1)
                };
                let cap_interval = Duration::from_millis(1000 / cap_fps);

                if last_capture.elapsed() < cap_interval {
                    thread::sleep(Duration::from_millis(4));
                    continue;
                }
                last_capture = Instant::now();

                if let Some(ref monitor) = current_monitor {
                    match monitor.capture_image() {
                        Ok(img) => {
                            let sampled = sample_leds(&img, &s);
                            let spatial = spatial_smooth(&sampled, s.spatial_smooth);
                            let smoothed = ema_smooth(&prev_ema, &spatial, s.ema_alpha);
                            prev_ema = smoothed.clone();

                            if s.adaptive_idle
                                && !prev_idle_frame.is_empty()
                                && prev_idle_frame.len() == smoothed.len()
                            {
                                let mut sum_diff = 0.0f32;
                                for (a, b) in smoothed.iter().zip(prev_idle_frame.iter()) {
                                    let dr = (a.r as i32 - b.r as i32).abs() as f32;
                                    let dg = (a.g as i32 - b.g as i32).abs() as f32;
                                    let db = (a.b as i32 - b.b as i32).abs() as f32;
                                    sum_diff += (dr + dg + db) / (3.0 * 255.0);
                                }
                                let avg_diff = sum_diff / smoothed.len() as f32;
                                if avg_diff < s.idle_diff_threshold {
                                    idle_count = idle_count.saturating_add(1);
                                } else {
                                    idle_count = 0;
                                }
                            }
                            prev_idle_frame = smoothed.clone();
                            adaptive_sleeping =
                                s.adaptive_idle && idle_count >= s.idle_frames;

                            {
                                let mut st = state_cap.lock().unwrap();
                                let old = std::mem::replace(&mut st.capture_curr, smoothed);
                                st.capture_prev = old;
                                st.last_capture_at = Instant::now();
                                st.capture_interval_ms = cap_interval.as_secs_f32() * 1000.0;
                                st.stats.adaptive_sleeping = adaptive_sleeping;
                                st.stats.total_leds = s.total_leds();
                            }

                            cap_frames += 1;
                        }
                        Err(e) => {
                            let mut st = state_cap.lock().unwrap();
                            st.stats.last_error = Some(format!("Capture error: {e}"));
                            st.push_log(format!("Capture error: {e}"));
                            thread::sleep(Duration::from_millis(300));
                        }
                    }
                }

                if rate_window.elapsed() >= Duration::from_secs(1) {
                    let elapsed = rate_window.elapsed().as_secs_f32();
                    let cap_rate = cap_frames as f32 / elapsed;
                    cap_frames = 0;
                    rate_window = Instant::now();
                    let mut st = state_cap.lock().unwrap();
                    st.stats.capture_fps = cap_rate;
                }
            }
        });
    }

    // ---------- 线程 2：按 send_fps 发 UDP + 预览事件 ----------
    {
        let app_snd = app;
        let state_snd = state;
        let stop_snd = stop;

        thread::spawn(move || {
            let sock = match UdpSocket::bind("0.0.0.0:0") {
                Ok(s) => s,
                Err(e) => {
                    let mut st = state_snd.lock().unwrap();
                    st.stats.running = false;
                    st.stats.last_error = Some(format!("UDP bind failed: {e}"));
                    st.push_log(format!("UDP bind failed: {e}"));
                    return;
                }
            };

            let mut last_send = Instant::now()
                .checked_sub(Duration::from_secs(10))
                .unwrap_or_else(Instant::now);
            let mut last_emit = Instant::now()
                .checked_sub(Duration::from_secs(10))
                .unwrap_or_else(Instant::now);
            let mut last_stats_emit = Instant::now()
                .checked_sub(Duration::from_secs(10))
                .unwrap_or_else(Instant::now);

            let mut send_frames = 0u32;
            let mut rate_window = Instant::now();

            while !stop_snd.load(Ordering::Relaxed) {
                let s = {
                    let st = state_snd.lock().unwrap();
                    st.active_settings()
                };

                let send_interval = Duration::from_millis(1000 / s.send_fps.max(1));
                if last_send.elapsed() < send_interval {
                    thread::sleep(Duration::from_millis(2));
                    continue;
                }
                last_send = Instant::now();

                let out_frame: Vec<Rgb> = {
                    let mut st = state_snd.lock().unwrap();
                    let frame = if s.mode == "screen" {
                        if st.capture_curr.is_empty() {
                            vec![Rgb::default(); s.total_leds()]
                        } else if st.capture_prev.len() == st.capture_curr.len() {
                            let t = (st.last_capture_at.elapsed().as_secs_f32() * 1000.0
                                / st.capture_interval_ms.max(1.0))
                            .clamp(0.0, 1.0);
                            lerp_leds(&st.capture_prev, &st.capture_curr, t)
                        } else {
                            st.capture_curr.clone()
                        }
                    } else {
                        if st.leds.len() == s.total_leds() {
                            st.leds.clone()
                        } else {
                            vec![Rgb::default(); s.total_leds()]
                        }
                    };
                    st.leds = frame.clone();
                    frame
                };

                let mut packet = Vec::with_capacity(3 + out_frame.len() * 3);
                packet.extend_from_slice(&[2, 5, 0]);
                for led in &out_frame {
                    packet.push(led.r);
                    packet.push(led.g);
                    packet.push(led.b);
                }

                let addr = format!("{}:{}", s.esp_ip.trim(), s.udp_port);
                let ok = sock.send_to(&packet, &addr).is_ok();

                send_frames += 1;
                {
                    let mut st = state_snd.lock().unwrap();
                    if ok {
                        st.stats.packets_sent += 1;
                        st.stats.last_error = None;
                    } else {
                        st.stats.packets_failed += 1;
                        st.stats.last_error = Some(format!("UDP send failed: {addr}"));
                    }
                }

                if last_emit.elapsed() >= Duration::from_millis(66) {
                    last_emit = Instant::now();
                    let (leds, summary) = {
                        let st = state_snd.lock().unwrap();
                        (st.leds.clone(), st.stats.summary())
                    };
                    let _ = app_snd.emit("led_frame", FrameEvent { leds, stats: summary });
                }

                if rate_window.elapsed() >= Duration::from_secs(1) {
                    let elapsed = rate_window.elapsed().as_secs_f32();
                    let send_rate = send_frames as f32 / elapsed;
                    send_frames = 0;
                    rate_window = Instant::now();

                    let full_stats = {
                        let mut st = state_snd.lock().unwrap();
                        st.stats.send_fps = send_rate;
                        st.stats.total_leds = s.total_leds();
                        st.stats.logs = st.logs.iter().cloned().collect();
                        st.stats.clone()
                    };
                    if last_stats_emit.elapsed() >= Duration::from_millis(900) {
                        last_stats_emit = Instant::now();
                        let _ = app_snd.emit("runtime_stats", full_stats);
                    }
                }
            }

            let mut st = state_snd.lock().unwrap();
            if st
                .current_stop
                .as_ref()
                .map(|cur| Arc::ptr_eq(cur, &stop_snd))
                .unwrap_or(true)
            {
                st.stats.running = false;
                st.current_stop = None;
                st.push_log("Capture/Send threads stopped");
            }
        });
    }
}

pub fn discover_devices_blocking(port: u16, timeout_ms: u64) -> Vec<DeviceInfo> {
    let mut results = Vec::new();
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        let _ = sock.set_broadcast(true);
        let _ = sock.set_read_timeout(Some(Duration::from_millis(100)));
        let _ = sock.send_to(b"AMB_DISCOVER", format!("255.255.255.255:{port}"));

        let start = Instant::now();
        let timeout = Duration::from_millis(timeout_ms.clamp(200, 3000));
        let mut buf = [0u8; 256];

        while start.elapsed() < timeout {
            if let Ok((n, addr)) = sock.recv_from(&mut buf) {
                let ip = addr.ip().to_string();
                let info = String::from_utf8_lossy(&buf[..n]).to_string();
                if !results.iter().any(|d: &DeviceInfo| d.ip == ip && d.port == port) {
                    results.push(DeviceInfo {
                        ip,
                        port,
                        info,
                        rtt_ms: start.elapsed().as_millis() as u64,
                    });
                }
            }
        }
    }
    results
}