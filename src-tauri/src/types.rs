use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::Instant;

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Rgb {
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Edge {
    Left,
    Top,
    Right,
    Bottom,
}

impl Default for Edge {
    fn default() -> Self {
        Edge::Left
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Segment {
    pub edge: Edge,
    pub count: usize,
    pub start: f32,
    pub end: f32,
    pub reverse: bool,
}

impl Default for Segment {
    fn default() -> Self {
        Self {
            edge: Edge::Left,
            count: 16,
            start: 0.0,
            end: 1.0,
            reverse: false,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub mode: String, // "screen" | "audio" | "game"
    pub audio_enabled: bool,
    pub audio_sensitivity: f32,
    pub audio_noise_floor: f32,
    pub audio_game_mode: bool,
    pub audio_low_color: [u8; 3],
    pub audio_mid_color: [u8; 3],
    pub audio_high_color: [u8; 3],
    pub audio_stereo_split: bool,

    pub audio_effect: String, // spectrum_lr / spectrum_mirror / vu_meter / peak_vu / bass_pulse / aurora_breath / rainbow_beat / meteor_audio / energy_wave / waveform / game_cue / combo_spectrum
    pub audio_speed: f32,
    pub audio_decay: f32,
    pub audio_peak_hold: bool,
    pub audio_mirror: bool,

    pub segments: Vec<Segment>,
    pub reverse_all: bool,
    pub mirror_h: bool,
    pub mirror_v: bool,

    pub inset_enabled: bool,
    pub inset_left: u32,
    pub inset_right: u32,
    pub inset_top: u32,
    pub inset_bottom: u32,

    pub sample_multiplier: u8,
    pub spatial_smooth: u8,
    pub ema_alpha: f32,

    pub brightness: f32,
    pub max_brightness: f32,
    pub gamma: f32,
    pub gamma_mode: String,
    pub contrast: f32,
    pub saturation: f32,
    pub gain_r: f32,
    pub gain_g: f32,
    pub gain_b: f32,
    pub dead_zone: f32,
    pub min_brightness: f32,

    pub monitor_index: usize,
    pub capture_fps: u64,
    pub send_fps: u64,
    pub adaptive_idle: bool,
    pub idle_fps: u64,
    pub idle_diff_threshold: f32,
    pub idle_frames: u32,

    pub esp_ip: String,
    pub udp_port: u16,
    pub heartbeat_timeout_sec: u64,
    pub log_enabled: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            mode: "screen".to_string(),
            audio_enabled: true,
            audio_sensitivity: 1.8,//这里改成1.5也行
            audio_noise_floor: 0.015,
            audio_game_mode: true,
            audio_low_color: [255, 40, 20],
            audio_mid_color: [40, 160, 255],
            audio_high_color: [40, 255, 120],
            audio_stereo_split: true,
            audio_effect: "combo_spectrum".to_string(),
            audio_speed: 1.0,
            audio_decay: 0.88,
            audio_peak_hold: true,
            audio_mirror: false,
            segments: vec![
                Segment { edge: Edge::Left, count: 16, start: 0.0, end: 1.0, reverse: false },
                Segment { edge: Edge::Top, count: 26, start: 0.0, end: 1.0, reverse: false },
                Segment { edge: Edge::Right, count: 16, start: 0.0, end: 1.0, reverse: false },
            ],
            reverse_all: false,
            mirror_h: false,
            mirror_v: false,
            inset_enabled: true,
            inset_left: 8,
            inset_right: 8,
            inset_top: 8,
            inset_bottom: 8,
            sample_multiplier: 2,
            spatial_smooth: 1,
            ema_alpha: 0.65,
            brightness: 0.8,
            max_brightness: 1.0,
            gamma: 2.2,
            gamma_mode: "gamma".to_string(),
            contrast: 1.0,
            saturation: 1.0,
            gain_r: 1.0,
            gain_g: 1.0,
            gain_b: 1.0,
            dead_zone: 0.03,
            min_brightness: 0.02,
            monitor_index: 0,
            capture_fps: 20,
            send_fps: 30,
            adaptive_idle: true,
            idle_fps: 3,
            idle_diff_threshold: 0.01,
            idle_frames: 10,
            esp_ip: "192.168.1.8".to_string(),
            udp_port: 21324,
            heartbeat_timeout_sec: 5,
            log_enabled: true,
        }
    }
}

impl Settings {
    pub fn total_leds(&self) -> usize {
        self.segments.iter().map(|s| s.count).sum()
    }
}


#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct UiSettings {
    pub language: String,
    pub theme: String,
    pub accent: String,
    pub glass: bool,
    pub compact: bool,
    pub preview_overlay: bool,
    pub sidebar_width: f32,
    pub bg_mode: String,
    pub wallpaper: String,
    pub bg_dim: f32,  
    pub wall_mode: String,      // "dark" | "light" | "black" | "white" | "custom"
    pub wall_wallpaper: String, // 虚拟桌面自定义壁纸 dataURL
    pub wall_dim: f32,          // 壁纸/墙面压暗程度 0.0~0.8

    // 预览高级校正
    pub show_leds: bool,
    pub halo_enabled: bool,
    pub halo_strength: f32,
    pub halo_radius: f32,
    pub halo_gamma: f32,
    pub halo_max_alpha: f32,

    // 多显示器预览
    pub show_monitors: bool,
    pub hidden_monitors: Vec<usize>,
}

impl Default for UiSettings {
    fn default() -> Self {
        Self {
            language: "zh".to_string(),
            theme: "dark".to_string(),
            accent: "blue".to_string(),
            glass: true,
            compact: false,
            preview_overlay: true,
            bg_mode: "default".to_string(),
            wallpaper: String::new(),
            bg_dim: 0.25,
            wall_mode: "default".to_string(),
            wall_wallpaper: String::new(),
            wall_dim: 0.5,
            sidebar_width: 340.0,
            show_leds: true,
            halo_enabled: true,
            halo_strength: 0.55,
            halo_radius: 0.26,
            halo_gamma: 1.8,
            halo_max_alpha: 0.26,
            show_monitors: true,
            hidden_monitors: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
    pub struct AppConfig {
    pub active_profile: String,
    pub profiles: BTreeMap<String, Settings>,
    pub ui: UiSettings,
    pub autostart: bool,
}



impl Default for AppConfig {
    fn default() -> Self {
        let mut profiles = BTreeMap::new();
        profiles.insert("默认".to_string(), Settings::default());

        let mut office = Settings::default();
        office.capture_fps = 15;
        office.send_fps = 20;
        office.ema_alpha = 0.5;
        office.brightness = 0.65;
        office.saturation = 0.9;
        profiles.insert("办公".to_string(), office);

        let mut gaming = Settings::default();
        gaming.capture_fps = 30;
        gaming.send_fps = 30;
        gaming.ema_alpha = 0.85;
        gaming.contrast = 1.15;
        gaming.saturation = 1.2;
        gaming.max_brightness = 1.1;
        gaming.adaptive_idle = false;
        profiles.insert("游戏".to_string(), gaming);

        let mut movie = Settings::default();
        movie.capture_fps = 20;
        movie.send_fps = 30;
        movie.ema_alpha = 0.35;
        movie.saturation = 1.1;
        movie.brightness = 0.85;
        profiles.insert("电影".to_string(), movie);

        Self {
            active_profile: "默认".to_string(),
            profiles,
            ui: UiSettings::default(),
            autostart: false,
        }
        
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct MonitorInfo {
    pub index: usize,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub is_primary: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct DeviceInfo {
    pub ip: String,
    pub port: u16,
    pub info: String,
    pub rtt_ms: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct StatsSummary {
    pub running: bool,
    pub capture_fps: f32,
    pub send_fps: f32,
    pub packets_sent: u64,
    pub packets_failed: u64,
    pub last_error: Option<String>,
    pub adaptive_sleeping: bool,
    pub monitor_size: (u32, u32),
    pub total_leds: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RuntimeStats {
    pub running: bool,
    pub capture_fps: f32,
    pub send_fps: f32,
    pub packets_sent: u64,
    pub packets_failed: u64,
    pub last_error: Option<String>,
    pub adaptive_sleeping: bool,
    pub monitor_size: (u32, u32),
    pub total_leds: usize,
    pub logs: Vec<String>,
}

impl Default for RuntimeStats {
    fn default() -> Self {
        Self {
            running: false,
            capture_fps: 0.0,
            send_fps: 0.0,
            packets_sent: 0,
            packets_failed: 0,
            last_error: None,
            adaptive_sleeping: false,
            monitor_size: (0, 0),
            total_leds: 58,
            logs: Vec::new(),
        }
    }
}

impl RuntimeStats {
    pub fn summary(&self) -> StatsSummary {
        StatsSummary {
            running: self.running,
            capture_fps: self.capture_fps,
            send_fps: self.send_fps,
            packets_sent: self.packets_sent,
            packets_failed: self.packets_failed,
            last_error: self.last_error.clone(),
            adaptive_sleeping: self.adaptive_sleeping,
            monitor_size: self.monitor_size,
            total_leds: self.total_leds,
        }
    }
}

#[derive(Clone, Serialize)]
pub struct FrameEvent {
    pub leds: Vec<Rgb>,
    pub stats: StatsSummary,
}

#[derive(Clone, Serialize)]
pub struct StatePayload {
    pub config: AppConfig,
    pub stats: RuntimeStats,
    pub leds: Vec<Rgb>,
    pub monitors: Vec<MonitorInfo>,
}

pub struct AppState {
    pub config: AppConfig,
    pub config_path: PathBuf,
    pub leds: Vec<Rgb>,
    pub stats: RuntimeStats,
    pub monitors: Vec<MonitorInfo>,
    pub current_stop: Option<Arc<AtomicBool>>,
    pub last_save: Instant,
    pub logs: VecDeque<String>,

    pub capture_curr: Vec<Rgb>,
    pub capture_prev: Vec<Rgb>,
    pub last_capture_at: Instant,
    pub capture_interval_ms: f32,
}

impl AppState {
    pub fn audio_source_active(&self) -> bool {
        let s = self.active_settings();
        s.audio_enabled && (s.mode == "audio" || s.mode == "game")
    }

    pub fn clear_audio_frame(&mut self) {
        let n = self.active_settings().total_leds();
        self.leds = vec![Rgb::default(); n];
    }

    pub fn new(config: AppConfig, config_path: PathBuf, monitors: Vec<MonitorInfo>) -> Self {
        Self {
            config,
            config_path,
            leds: Vec::new(),
            stats: RuntimeStats::default(),
            monitors,
            current_stop: None,
            last_save: Instant::now(),
            logs: VecDeque::new(),
            capture_curr: Vec::new(),
            capture_prev: Vec::new(),
            last_capture_at: Instant::now(),
            capture_interval_ms: 50.0,
        }
    }

    pub fn active_settings(&self) -> Settings {
        self.config
            .profiles
            .get(&self.config.active_profile)
            .cloned()
            .unwrap_or_default()
    }

    pub fn set_active_settings(&mut self, s: Settings) {
        self.config
            .profiles
            .insert(self.config.active_profile.clone(), s);
    }

    pub fn push_log(&mut self, msg: impl Into<String>) {
        if !self.active_settings().log_enabled {
            return;
        }
        let line = format!("[{}] {}", self.stats.packets_sent, msg.into());
        self.logs.push_back(line);
        while self.logs.len() > 200 {
            self.logs.pop_front();
        }
        self.stats.logs = self.logs.iter().cloned().collect();
        
    }
}