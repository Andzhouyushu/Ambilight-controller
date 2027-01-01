import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "./App.css";

type Rgb = { r: number; g: number; b: number };
type Edge = "left" | "top" | "right" | "bottom";
type Segment = { edge: Edge; count: number; start: number; end: number; reverse: boolean };

type Settings = {
  
  audio_low_hz: number;
  audio_low_mid_hz: number;
  audio_high_hz: number;
  audio_max_hz: number;
  audio_gain_low: number;
  audio_gain_mid: number;
  audio_gain_high: number;
  color_temperature: number;
  dithering: boolean;


  mode: string;
  audio_enabled: boolean;
  audio_effect: string;
  audio_sensitivity: number;
  audio_noise_floor: number;
  audio_speed: number;
  audio_decay: number;
  audio_peak_hold: boolean;
  audio_mirror: boolean;
  audio_game_mode: boolean;
  audio_low_color: [number, number, number];
  audio_mid_color: [number, number, number];
  audio_high_color: [number, number, number];
  audio_stereo_split: boolean;

  segments: Segment[];
  reverse_all: boolean;
  mirror_h: boolean;
  mirror_v: boolean;
  
 
  inset_enabled: boolean;
  inset_left: number;
  inset_right: number;
  inset_top: number;
  inset_bottom: number;

  sample_multiplier: number;
  spatial_smooth: number;
  ema_alpha: number;

  brightness: number;
  max_brightness: number;
  gamma: number;
  gamma_mode: string;
  contrast: number;
  saturation: number;
  gain_r: number;
  gain_g: number;
  gain_b: number;
  dead_zone: number;
  min_brightness: number;

  monitor_index: number;
  capture_fps: number;
  send_fps: number;
  adaptive_idle: boolean;
  idle_fps: number;
  idle_diff_threshold: number;
  idle_frames: number;

  esp_ip: string;
  udp_port: number;
  heartbeat_timeout_sec: number;
  log_enabled: boolean;

   wifi_tx_power: number;
};

type UiSettings = {


  show_led_indices: boolean;



  advanced_mode: boolean;
  bg_blur: number;
  bg_opacity: number;
  bg_saturation: number;
  bg_color_a: string;
  bg_color_b: string;


  language: string;
  theme: string;
  accent: string;
  glass: boolean;
  compact: boolean;
  preview_overlay: boolean;
  bg_mode: string;
  wallpaper: string;
  bg_dim: number;
  wall_mode: string;
  wall_wallpaper: string;
  wall_dim: number;
  sidebar_width: number;
  show_leds: boolean;
  halo_enabled: boolean;
  halo_strength: number;
  halo_radius: number;
  halo_gamma: number;
  halo_max_alpha: number;
  show_monitors: boolean;
  hidden_monitors: number[];
  show_status_bar: boolean;
  simple_mode: boolean;
};

type AppConfig = {
  active_profile: string;
  profiles: Record<string, Settings>;
  ui: UiSettings;
  autostart: boolean;
};

type StatsSummary = {
  capture_ms: number;
  process_ms: number;
  frame_ms: number;
  capture_backend: string;

  running: boolean;
  capture_fps: number;
  send_fps: number;
  packets_sent: number;
  packets_failed: number;
  last_error: string | null;
  adaptive_sleeping: boolean;
  monitor_size: [number, number];
  total_leds: number;
};

type RuntimeStats = StatsSummary & {  

  capture_ms: number;
  process_ms: number;
  frame_ms: number;
  capture_backend: string;
  logs: string[] };

type MonitorInfo = {
  index: number;
  name: string;
  width: number;
  height: number;
  is_primary: boolean;
};

type DeviceInfo = {
  ip: string;
  port: number;
  info: string;
  rtt_ms: number;
};

type StatePayload = {
  config: AppConfig;
  stats: RuntimeStats;
  leds: Rgb[];
  monitors: MonitorInfo[];
  device_telemetry: DeviceTelemetry;
};


const clampPct = (v: number, min: number, max: number) =>
  Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100));

type DeviceTelemetry = {
  online: boolean;
  heap_free: number;
  heap_total: number;
  heap_min_free: number;
  heap_max_alloc: number;
  psram_free: number;
  psram_total: number;
  rssi: number;
  wifi_channel: number;
  tx_power_dbm: number;
  uptime_s: number;
  leds: number;
  dev_fps: number;
  cpu_load: number;
  power_w: number;
  reset_reason: number;
};
const STRINGS = {
  zh: {
    appTitle: "Ambilight Controller",
    running: "运行中",
    stopped: "已停止",
    sleeping: "节能休眠",
    mon: "显示器",
    cap: "抓取",
    snd: "发送",
    pkt: "包",
    fail: "失败",
    profile: "方案",
    saveAs: "存为新方案",
    delete: "删除",
    profilePlaceholder: "新方案名",
    dark: "暗色",
    light: "亮色",
    system: "跟随系统",
    glass: "毛玻璃",
    compact: "紧凑",
    autostart: "开机自启",
    tabLayout: "布局/映射",
    tabCapture: "抓取/显示",
    tabColor: "色彩/背景",
    tabAudio: "音频/游戏",
    tabDevice: "设备/日志",
    presets: "预设",
    presetU: "U型(16/26/16)",
    presetRect: "四边环绕",
    presetBottomGap: "底部中心空(两侧)",
    presetSides: "仅两侧",
    segments: "分段 (EDGE / 数量 / START / END / 反转)",
    addSegment: "添加分段",
    totalLeds: "总灯数",
    reverseAll: "整体反转灯序",
    mirrorH: "水平镜像",
    mirrorV: "垂直镜像",
    insets: "独立内缩 (PX)",
    left: "左",
    right: "右",
    top: "上",
    bottom: "下",
    sampling: "采样与平滑",
    multiplier: "采样倍数",
    spatial: "空间平滑",
    spatial0: "关闭",
    spatial1: "3抽头",
    spatial2: "5抽头",
    ema: "时间平滑 EMA",
    display: "显示器与抓取",
    monitor: "显示器",
    refresh: "刷新",
    capFps: "抓取 FPS",
    sendFps: "发送 FPS",
    adaptive: "空闲自动降频",
    idleFps: "空闲 FPS",
    idleThresh: "空闲差异阈值",
    idleFrames: "连续空闲帧数",
    roiOverlay: "ROI/内缩预览框",
    color: "色彩处理",
    brightness: "亮度",
    maxBrightness: "最大亮度限制",
    gamma: "Gamma",
    gammaMode: "曲线",
    gammaGamma: "Gamma",
    gammaPerceptual: "感知(Sqrt)",
    gammaLinear: "线性",
    contrast: "对比度",
    saturation: "饱和度",
    gains: "RGB 独立增益 / 白平衡",
    deadZone: "黑场死区",
    minBrightness: "最小亮度",
    device: "设备与连接",
    ip: "ESP IP",
    port: "UDP 端口",
    testPulse: "测试脉冲(红绿蓝白)",
    discover: "自动发现设备",
    discovering: "发现中...",
    devicesFound: "发现设备 (点击应用)",
    noDevices: "未发现设备：自定义固件会回复发现包；WLED 请手动填写 IP",
    heartbeat: "心跳超时 (秒)",
    logs: "日志",
    clearLogs: "清空日志",
    start: "启动抓屏",
    stop: "停止抓屏",
    reset: "恢复默认设置",
    previewHint: "拖拽平移 · 滚轮缩放 · 自适应比例",
  },
  en: {
    appTitle: "Ambilight Controller",
    running: "Running",
    stopped: "Stopped",
    sleeping: "Idle Sleep",
    mon: "Monitor",
    cap: "Cap",
    snd: "Send",
    pkt: "Pkts",
    fail: "Fail",
    profile: "Profile",
    saveAs: "Save As",
    delete: "Delete",
    profilePlaceholder: "New profile name",
    dark: "Dark",
    light: "Light",
    system: "System",
    glass: "Glass",
    compact: "Compact",
    autostart: "Autostart",
    tabLayout: "Layout",
    tabCapture: "Capture",
    tabColor: "Color/Bg",
    tabAudio: "Audio/Game",
    tabDevice: "Device/Logs",
    presets: "Presets",
    presetU: "U-Shape (16/26/16)",
    presetRect: "Full Rect",
    presetBottomGap: "Bottom Center Gap",
    presetSides: "Sides Only",
    segments: "Segments (EDGE / Count / Start / End / Rev)",
    addSegment: "Add Segment",
    totalLeds: "Total LEDs",
    reverseAll: "Reverse All LEDs",
    mirrorH: "Mirror H",
    mirrorV: "Mirror V",
    insets: "Independent Insets (px)",
    left: "Left",
    right: "Right",
    top: "Top",
    bottom: "Bottom",
    sampling: "Sampling & Smoothing",
    multiplier: "Sample Multiplier",
    spatial: "Spatial Smooth",
    spatial0: "Off",
    spatial1: "3-tap",
    spatial2: "5-tap",
    ema: "Temporal EMA",
    display: "Monitor & Capture",
    monitor: "Monitor",
    refresh: "Refresh",
    capFps: "Capture FPS",
    sendFps: "Send FPS",
    adaptive: "Adaptive Idle",
    idleFps: "Idle FPS",
    idleThresh: "Idle Diff Threshold",
    idleFrames: "Idle Frames",
    roiOverlay: "ROI/Inset Overlay",
    color: "Color Pipeline",
    brightness: "Brightness",
    maxBrightness: "Max Brightness",
    gamma: "Gamma",
    gammaMode: "Gamma Mode",
    gammaGamma: "Gamma",
    gammaPerceptual: "Perceptual(Sqrt)",
    gammaLinear: "Linear",
    contrast: "Contrast",
    saturation: "Saturation",
    gains: "RGB Gains / White Balance",
    deadZone: "Dead Zone",
    minBrightness: "Min Brightness",
    device: "Device & Connection",
    ip: "ESP IP",
    port: "UDP Port",
    testPulse: "Test Pulse (RGBW)",
    discover: "Discover Devices",
    discovering: "Discovering...",
    devicesFound: "Found devices (click to apply)",
    noDevices: "No device found. Check firmware reply / network",
    heartbeat: "Heartbeat Timeout (s)",
    logs: "Logs",
    clearLogs: "Clear Logs",
    start: "Start Capture",
    stop: "Stop Capture",
    reset: "Reset Defaults",
    previewHint: "Drag to pan · Scroll to zoom · Adaptive aspect",
  },
} as const;

type LangKey = keyof typeof STRINGS.zh;
type TabKey =
  | "layout"
  | "capture"
  | "color"
  | "audio"
  | "device"
  | "theme"
  | "advanced";
const TAB_ORDER: TabKey[] = [
  "layout",
  "capture",
  "color",
  "audio",
  "device",
  "theme",
  "advanced",
];

const AUDIO_EFFECTS = [
  { value: "combo_spectrum", zh: "综合律动混音", en: "Combo Spectrum" },
  { value: "spectrum_lr", zh: "左右声道频谱", en: "L/R Spectrum" },
  { value: "spectrum_mirror", zh: "镜像频谱", en: "Mirror Spectrum" },
  { value: "vu_meter", zh: "音量电平条", en: "VU Meter" },
  { value: "peak_vu", zh: "峰值保持 VU", en: "Peak Hold VU" },
  { value: "bass_pulse", zh: "低音脉冲呼吸", en: "Bass Pulse" },
  { value: "aurora_breath", zh: "极光呼吸", en: "Aurora Breath" },
  { value: "rainbow_beat", zh: "彩虹声控律动", en: "Rainbow Beat" },
  { value: "meteor_audio", zh: "声控流星雨", en: "Audio Meteor" },
  { value: "energy_wave", zh: "能量波流光", en: "Energy Wave" },
  { value: "waveform", zh: "音频波形示波器", en: "Waveform" },
  { value: "fire", zh: "火焰/火堆", en: "Fire" },
  { value: "game_cue", zh: "游戏枪声/脚步提示", en: "Game Stereo Cue" },
] as const;

const rgbToHex = (c: [number, number, number]) =>
  `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const hexToRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

const defaultSettings: Settings = {
  audio_low_hz: 20,
  audio_low_mid_hz: 200,
  audio_high_hz: 2000,
  audio_max_hz: 8000,
  audio_gain_low: 1,
  audio_gain_mid: 1,
  audio_gain_high: 1,
  color_temperature: 6500,
  dithering: false,


  
  mode: "screen",

  audio_enabled: true,
  audio_effect: "combo_spectrum",
  audio_sensitivity: 1.8,
  audio_noise_floor: 0.015,
  audio_speed: 1.0,
  audio_decay: 0.88,
  audio_peak_hold: true,
  audio_mirror: false,
  audio_game_mode: false,
  audio_low_color: [255, 40, 20],
  audio_mid_color: [40, 160, 255],
  audio_high_color: [40, 255, 120],
  audio_stereo_split: false,
  segments: [
    { edge: "left", count: 16, start: 0, end: 1, reverse: false },
    { edge: "top", count: 26, start: 0, end: 1, reverse: false },
    { edge: "right", count: 16, start: 0, end: 1, reverse: false },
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
  gamma_mode: "gamma",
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
  esp_ip: "192.168.1.8",
  udp_port: 21324,
  heartbeat_timeout_sec: 5,
  log_enabled: true,
  wifi_tx_power: 8,
};

const defaultUi: UiSettings = {

  show_led_indices: false,




  advanced_mode: false,
  bg_blur: 18,
  bg_opacity: 0.72,
  bg_saturation: 160,
  bg_color_a: "#1b2433",
  bg_color_b: "#0d1117",


  language: "zh",
  theme: "dark",
  accent: "blue",
  glass: true,
  compact: false,
  preview_overlay: true,
  bg_mode: "default",
  wallpaper: "",
  bg_dim: 0.25,
  wall_mode: "dark",
  wall_wallpaper: "",
  wall_dim: 0.25,
  sidebar_width: 340,
  show_leds: true,
  halo_enabled: true,
  halo_strength: 0.55,
  halo_radius: 0.26,
  halo_gamma: 1.8,
  halo_max_alpha: 0.26,
  show_status_bar: true,
  show_monitors: true,
  hidden_monitors: [],
  simple_mode: false,
};

export default function App() {

  const defaultTelemetry: DeviceTelemetry = {
    online: false,
    heap_free: 0,
    heap_total: 357808,
    heap_min_free: 0,
    heap_max_alloc: 0,
    psram_free: 0,
    psram_total: 0,
    rssi: 0,
    wifi_channel: 0,
    tx_power_dbm: 0,
    uptime_s: 0,
    leds: 0,
    dev_fps: 0,
    cpu_load: 0,
    power_w: 0,
    reset_reason: 0,
  };

const [telemetry, setTelemetry] = useState<DeviceTelemetry>({
  online: false,
  heap_free: 0,
  heap_total: 357808,
  heap_min_free: 0,
  heap_max_alloc: 0,
  psram_free: 0,
  psram_total: 0,
  rssi: 0,
  wifi_channel: 0,
  tx_power_dbm: 0,
  uptime_s: 0,
  leds: 0,
  dev_fps: 0,
  cpu_load: 0,
  power_w: 0,
  reset_reason: 0,
});

//前端增加“图示 / 列表 / 隐藏”三种数字孪生视图

const [twinVisible, setTwinVisible] = useState(true);


    // 按钮点击涟漪 + 左/中/右分区反馈
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const el = target?.closest(
        ".btn, .nav-item, .seg-btn, .tab, .accent-dot"
      ) as HTMLElement | null;
      if (!el) return;

      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const xRatio = (e.clientX - rect.left) / rect.width;
      const zone = xRatio < 0.34 ? "left" : xRatio > 0.66 ? "right" : "mid";
      el.dataset.zone = zone;

      // 涟漪中心按真实点击位置
      const size = Math.max(rect.width, rect.height) * 1.25;
      const ripple = document.createElement("span");
      ripple.className = "ripple";
      ripple.style.width = `${size}px`;
      ripple.style.height = `${size}px`;
      ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
      ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
      el.appendChild(ripple);

      window.setTimeout(() => {
        ripple.remove();
      }, 480);
    };

    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, []);


//添加 booting 状态
  const [booting, setBooting] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setBooting(false), 850);
    return () => clearTimeout(timer);
  }, []);
    // 禁用默认右键菜单（另存为/复制图像/检查）
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    window.addEventListener("contextmenu", onContextMenu);
    return () => window.removeEventListener("contextmenu", onContextMenu);
  }, []);


  const [resizingSidebar, setResizingSidebar] = useState(false);
  const resizeStartRef = useRef({ x: 0, width: 340 });
  const [config, setConfig] = useState<AppConfig>({
    active_profile: "默认",
    profiles: { "默认": defaultSettings },
    ui: defaultUi,
    autostart: false,
  });
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [stats, setStats] = useState<RuntimeStats>({


    capture_ms: 0,
    process_ms: 0,
    frame_ms: 0,
    capture_backend: "xcap",
    running: false,
    capture_fps: 0,
    send_fps: 0,
    packets_sent: 0,
    packets_failed: 0,
    last_error: null,
    adaptive_sleeping: false,
    monitor_size: [0, 0],
    total_leds: 58,
    logs: [],
  });
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>("layout");
  const [slideDir, setSlideDir] = useState<"right" | "left">("right");
  const [profileInput, setProfileInput] = useState("");
  const [syncInset, setSyncInset] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ledsRef = useRef<Rgb[]>([]);
  const monitorSizeRef = useRef<[number, number]>([2560, 1440]);
  const monitorsRef = useRef<MonitorInfo[]>([]);
  useEffect(() => {
    monitorsRef.current = monitors;
  }, [monitors]);
  const wallpaperImgRef = useRef<HTMLImageElement | null>(null);
  const settingsRef = useRef<Settings>(defaultSettings);
  const uiRef = useRef<UiSettings>(defaultUi);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const dragRef = useRef({ active: false, x: 0, y: 0 });

  // 先声明 ui，再写依赖 ui 的 effect
  const ui = config.ui || defaultUi;
  const lang = ui.language === "en" ? "en" : "zh";
  const t = (k: LangKey) => STRINGS[lang][k];


    useEffect(() => {
    const src = ui.wall_wallpaper || "";
    if (!src) {
      wallpaperImgRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      wallpaperImgRef.current = img;
    };
    img.src = src;
  }, [ui.wall_wallpaper]);


  // 虚拟壁纸预加载（放在 ui 声明之后）
  useEffect(() => {
    const src = ui.wall_wallpaper || "";
    if (!src) {
      wallpaperImgRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      wallpaperImgRef.current = img;
    };
    img.src = src;
  }, [ui.wall_wallpaper]);

  useEffect(() => {
    monitorSizeRef.current = stats.monitor_size;
  }, [stats.monitor_size]);

  const switchTab = (tab: TabKey) => {
    const from = TAB_ORDER.indexOf(activeTab);
    const to = TAB_ORDER.indexOf(tab);
    setSlideDir(to >= from ? "right" : "left");
    setActiveTab(tab);
  };

 
  useEffect(() => {
    const root = document.documentElement;

    const applyTheme = () => {
      // 1. 明暗主题
      const isDark =
        ui.theme === "dark" ||
        (ui.theme === "system" &&
          window.matchMedia("(prefers-color-scheme: dark)").matches);
      root.dataset.theme = isDark ? "dark" : "light";

      // 2. 强调色：预设 or 自定义 #RRGGBB
      const accent = ui.accent || "blue";
      const isHex = /^#[0-9a-fA-F]{6}$/.test(accent);
      if (isHex) {
        const r = parseInt(accent.slice(1, 3), 16);
        const g = parseInt(accent.slice(3, 5), 16);
        const b = parseInt(accent.slice(5, 7), 16);
        root.dataset.accent = "custom";
        root.style.setProperty("--accent", accent);
        root.style.setProperty("--accent-soft", `rgba(${r}, ${g}, ${b}, 0.16)`);
      } else {
        root.dataset.accent = accent;
        root.style.removeProperty("--accent");
        root.style.removeProperty("--accent-soft");
      }

      // 3. 界面模式
      root.dataset.glass = String(ui.glass);
      root.dataset.compact = String(ui.compact);
      root.dataset.bg = ui.bg_mode || "default";
      root.dataset.simple = String(ui.simple_mode ?? false);

      // 4. 布局与背景变量
      root.style.setProperty("--sidebar-width", `${ui.sidebar_width ?? 340}px`);
      root.style.setProperty("--bg-dim", String(ui.bg_dim ?? 0.25));
      root.style.setProperty("--bg-blur", `${ui.bg_blur ?? 18}px`);
      root.style.setProperty("--bg-opacity", String(ui.bg_opacity ?? 0.72));
      root.style.setProperty("--bg-saturation", `${ui.bg_saturation ?? 160}%`);
      root.style.setProperty("--bg-color-a", ui.bg_color_a || "#1b2433");
      root.style.setProperty("--bg-color-b", ui.bg_color_b || "#0d1117");

      // 5. 自定义应用壁纸
      if (ui.wallpaper) {
        root.style.setProperty("--wallpaper", `url("${ui.wallpaper}")`);
      } else {
        root.style.removeProperty("--wallpaper");
      }
    };

    applyTheme();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", applyTheme);
    return () => mq.removeEventListener("change", applyTheme);
  },     [
    ui.theme,
    ui.accent,
    ui.glass,
    ui.compact,
    ui.bg_mode,
    ui.wallpaper,
    ui.bg_dim,
    ui.sidebar_width, // 必须加进来
    ui.bg_dim,
    ui.simple_mode,
    ui.bg_blur,
    ui.bg_opacity,
    ui.bg_saturation,
    ui.bg_color_a,
    ui.bg_color_b,
  ]);

  useEffect(() => {
    settingsRef.current = settings;
    uiRef.current = ui;
  }, [settings, ui]);

  useEffect(() => {
    invoke<StatePayload>("get_state")
      .then((payload) => {
        const normalizedUi: UiSettings = { ...defaultUi, ...(payload.config?.ui || {}) };
        setConfig({ ...payload.config, ui: normalizedUi });
        const active =
          payload.config?.profiles?.[payload.config.active_profile] || defaultSettings;
        setSettings({ ...defaultSettings, ...active });
        setStats({ ...stats, ...payload.stats });
        setMonitors(payload.monitors || []);
        if (payload.device_telemetry) {
          setTelemetry({ ...defaultTelemetry, ...payload.device_telemetry });
        }
        ledsRef.current = payload.leds || [];
      })
      .catch((err) => console.error("get_state failed", err));

    const unlistenFrame = listen<any>("led_frame", (event) => {
      const p = event.payload;
      if (p?.leds) ledsRef.current = p.leds;
      if (p?.stats) {
        setStats((prev) => ({ ...prev, ...p.stats, logs: prev.logs }));
      }
    });

    const unlistenStats = listen<RuntimeStats>("runtime_stats", (event) => {
      if (event.payload) {
        setStats((prev) => ({
          ...prev,
          ...event.payload,
          logs: Array.isArray(event.payload.logs) ? event.payload.logs : prev.logs,
        }));
      }
    });
        const unlistenTelemetry = listen<DeviceTelemetry>("device_telemetry", (event) => {
      if (event.payload) setTelemetry(event.payload);
    });

    return () => {
      unlistenFrame.then((fn) => fn());
      unlistenStats.then((fn) => fn());
      unlistenTelemetry.then((fn) => fn());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      invoke("update_settings", { settings }).catch((e) =>
        console.error("update_settings failed", e)
      );
    }, 70);
    return () => clearTimeout(timer);
  }, [settings]);

  useEffect(() => {
    const timer = setTimeout(() => {
      invoke("update_ui_settings", { ui }).catch((e) =>
        console.error("update_ui_settings failed", e)
      );
    }, 120);
    return () => clearTimeout(timer);
  }, [ui]);

   // Canvas 绘制：虚拟桌面 + 墙面映射光晕
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (
        canvas.width !== Math.round(rect.width * dpr) ||
        canvas.height !== Math.round(rect.height * dpr)
      ) {
        canvas.width = Math.max(1, Math.round(rect.width * dpr));
        canvas.height = Math.max(1, Math.round(rect.height * dpr));
      }
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const s = settingsRef.current;
      const uiset = uiRef.current;
      const leds = ledsRef.current;
      const total = leds.length;
      const [mwRaw, mhRaw] = monitorSizeRef.current;
      const mw = mwRaw > 0 ? mwRaw : 2560;
      const mh = mhRaw > 0 ? mhRaw : 1440;
      const aspect = mw / mh;

      const fitW = w * 0.68;
      const fitH = h * 0.54;
      const baseW = Math.min(fitW, fitH * aspect);
      const baseH = baseW / aspect;

      const zoom = Math.min(3, Math.max(0.4, zoomRef.current));
      const sw = baseW * zoom;
      const sh = baseH * zoom;

      const cx = w / 2 + panRef.current.x;
      const cy = h / 2 + panRef.current.y;
      const left = cx - sw / 2;
      const top = cy - sh / 2;

      // 1. 墙面/桌面背景
      // 1. 虚拟墙面背景（支持深/浅/纯黑/纯白/自定义壁纸）
      const wallMode = uiset.wall_mode || "dark";
      const wallDim = uiset.wall_dim ?? 0.25;
      const wallImg = wallpaperImgRef.current;
      const hasWallImg = !!(wallImg && wallImg.complete && wallImg.naturalWidth > 0);
      const isLightWall = wallMode === "light" || wallMode === "white";

      if (hasWallImg && (wallMode === "custom" || wallMode === "light" || wallMode === "white")) {
        const imgAspect = wallImg.naturalWidth / wallImg.naturalHeight;
        let dw = w;
        let dh = h;
        let dx = 0;
        let dy = 0;
        if (w / h > imgAspect) {
          dh = w / imgAspect;
          dy = (h - dh) / 2;
        } else {
          dw = h * imgAspect;
          dx = (w - dw) / 2;
        }
        ctx.drawImage(wallImg, dx, dy, dw, dh);
        if (wallDim > 0) {
          ctx.fillStyle = isLightWall
            ? `rgba(255,255,255,${wallDim * 0.5})`
            : `rgba(0,0,0,${wallDim})`;
          ctx.fillRect(0, 0, w, h);
        }
      } else if (wallMode === "white") {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, "#ffffff");
        g.addColorStop(0.65, "#f1f5f9");
        g.addColorStop(1, "#e2e8f0");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      } else if (wallMode === "light") {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, "#e9eff6");
        g.addColorStop(0.65, "#d8e2ed");
        g.addColorStop(1, "#c5d2e0");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      } else if (wallMode === "black") {
        ctx.fillStyle = "#000000";
        ctx.fillRect(0, 0, w, h);
      } else {
        const wallGrad = ctx.createRadialGradient(cx, cy * 0.85, sw * 0.1, cx, cy, Math.max(w, h) * 0.75);
        wallGrad.addColorStop(0, "#1c2434");
        wallGrad.addColorStop(0.55, "#10151f");
        wallGrad.addColorStop(1, "#070a0f");
        ctx.fillStyle = wallGrad;
        ctx.fillRect(0, 0, w, h);
      }

      // 桌面分界线
      const deskY = Math.min(h - 20, top + sh + sh * 0.34);
      const deskGrad = ctx.createLinearGradient(0, deskY, 0, h);
      if (isLightWall && !hasWallImg) {
        deskGrad.addColorStop(0, "rgba(203, 213, 225, 0.72)");
        deskGrad.addColorStop(1, "rgba(148, 163, 184, 0.55)");
      } else {
        deskGrad.addColorStop(0, "rgba(30, 38, 52, 0.75)");
        deskGrad.addColorStop(1, "rgba(7, 10, 15, 0.90)");
      }
      ctx.fillStyle = deskGrad;
      ctx.fillRect(0, deskY, w, h - deskY);

      // 计算物理灯珠位置（固定外沿，不随内缩动）
      const edgeUV = (edge: Edge, tVal: number): [number, number] => {
        switch (edge) {
          case "left": return [0, 1 - tVal];
          case "top": return [tVal, 0];
          case "right": return [1, tVal];
          case "bottom": return [1 - tVal, 1];
        }
      };

      const topCount = Math.max(
        1,
        s.segments.filter((x) => x.edge === "top").reduce((a, b) => a + b.count, 0)
      );
      const sideCount = Math.max(
        1,
        s.segments
          .filter((x) => x.edge === "left" || x.edge === "right")
          .reduce((a, b) => a + b.count, 0)
      );

      const spacing = Math.min(sw / topCount, sh / sideCount);
      const ledRadius = Math.max(2.2, spacing * 0.32);
      const offset = ledRadius * 2.6;

type PhysicalLed = {
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
  idx: number;
};
      const physicalLeds: PhysicalLed[] = [];

      let ledIndex = 0;
      for (const seg of s.segments) {
        if (seg.count <= 0) continue;
        const span = seg.end - seg.start;
        if (Math.abs(span) < 1e-4) continue;

        for (let i = 0; i < seg.count; i++) {
          const frac = (i + 0.5) / seg.count;
          const tVal = seg.reverse ? seg.end - frac * span : seg.start + frac * span;

          let [u, v] = edgeUV(seg.edge, Math.max(0, Math.min(1, tVal)));
          if (s.mirror_h) u = 1 - u;
          if (s.mirror_v) v = 1 - v;

          let effEdge = seg.edge;
          if (s.mirror_h) {
            if (effEdge === "left") effEdge = "right";
            else if (effEdge === "right") effEdge = "left";
          }
          if (s.mirror_v) {
            if (effEdge === "top") effEdge = "bottom";
            else if (effEdge === "bottom") effEdge = "top";
          }

          let px = left + u * sw;
          let py = top + v * sh;
          if (effEdge === "left") px -= offset;
          else if (effEdge === "right") px += offset;
          else if (effEdge === "top") py -= offset;
          else py += offset;

          const colorIdx = s.reverse_all && total > 0 ? total - 1 - ledIndex : ledIndex;
          const led = leds[colorIdx] || { r: 0, g: 0, b: 0 };
          physicalLeds.push({ x: px, y: py, r: led.r, g: led.g, b: led.b, idx: ledIndex });
          
          ledIndex++;
        }
        
      }

      // 2. 墙面漫反射光晕（非线性感知 + 过曝上限）
      if (uiset.halo_enabled !== false) {
        const haloStrength = uiset.halo_strength ?? 0.55;
        const haloRadiusFactor = uiset.halo_radius ?? 0.26;
        const haloGamma = uiset.halo_gamma ?? 1.8;
        const haloMaxAlpha = uiset.halo_max_alpha ?? 0.26;

        ctx.save();
        ctx.globalCompositeOperation = isLightWall ? "source-over" : "lighter";
        for (const pl of physicalLeds) {
          // 人眼感知亮度：先线性权重，再 gamma 压缩，防止高光炸白
          const rawLum = (0.2126 * pl.r + 0.7152 * pl.g + 0.0722 * pl.b) / 255;
          const lum = Math.pow(rawLum, haloGamma);
          if (lum < 0.015) continue;

          const glowRadius = Math.max(sw, sh) * (haloRadiusFactor + lum * haloRadiusFactor * 0.55);
          const g = ctx.createRadialGradient(pl.x, pl.y, 0, pl.x, pl.y, glowRadius);

          // 限制最大不透明度，避免叠加过曝
          const a0 = Math.min(haloMaxAlpha, haloStrength * 0.45 * lum + 0.02);
          const a1 = a0 * 0.34;

          g.addColorStop(0, `rgba(${pl.r}, ${pl.g}, ${pl.b}, ${a0})`);
          g.addColorStop(0.45, `rgba(${pl.r}, ${pl.g}, ${pl.b}, ${a1})`);
          g.addColorStop(1, `rgba(${pl.r}, ${pl.g}, ${pl.b}, 0)`);

          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(pl.x, pl.y, glowRadius, 0, Math.PI * 2);
          ctx.fill();
                    if (uiset.show_led_indices) {
            ctx.fillStyle = "rgba(255,255,255,0.85)";
            ctx.font = `${Math.max(8, Math.floor(ledRadius * 1.4))}px system-ui, sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(pl.idx), pl.x, pl.y);
          }
        }
        ctx.restore();
        
      }

      // 3. 支架与底座
      const standW = sw * 0.16;
      const standH = sh * 0.16;
      const standX = cx - standW / 2;
      const standTop = top + sh + ledRadius * 1.5;
      ctx.fillStyle = "#0b0f16";
      ctx.strokeStyle = "rgba(148,163,184,0.25)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(standX, standTop, standW, standH, 6);
      ctx.fill();
      ctx.stroke();

      const baseW2 = sw * 0.36;
      const baseH2 = Math.max(8, sh * 0.035);
      ctx.fillStyle = "#0d121b";
      ctx.beginPath();
      ctx.roundRect(cx - baseW2 / 2, standTop + standH - baseH2 * 0.4, baseW2, baseH2, baseH2 / 2);
      ctx.fill();
      ctx.stroke();

      // 4. 显示器外壳与屏幕
      const bezel = Math.max(8, sw * 0.012);
      const shell = new Path2D();
      shell.roundRect(left - bezel, top - bezel, sw + bezel * 2, sh + bezel * 2, 12);
      const shellGrad = ctx.createLinearGradient(left, top, left + sw, top + sh);
      shellGrad.addColorStop(0, "#1a212e");
      shellGrad.addColorStop(0.5, "#111722");
      shellGrad.addColorStop(1, "#0a0e16");
      ctx.fillStyle = shellGrad;
      ctx.fill(shell);
      ctx.strokeStyle = "rgba(148,163,184,0.3)";
      ctx.lineWidth = 1.5;
      ctx.stroke(shell);

      // 屏幕内部：裁剪后绘制壁纸背景，避免纯黑一块
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(left, top, sw, sh, 6);
      ctx.clip();

      const wallImgForScreen = wallpaperImgRef.current;
      const hasScreenImg =
        !!wallImgForScreen &&
        wallImgForScreen.complete &&
        wallImgForScreen.naturalWidth > 0;

      if (hasScreenImg) {
        const imgAspect = wallImgForScreen.naturalWidth / wallImgForScreen.naturalHeight;
        let dw = sw;
        let dh = sh;
        let dx = left;
        let dy = top;
        if (sw / sh > imgAspect) {
          dh = sw / imgAspect;
          dy = top - (dh - sh) / 2;
        } else {
          dw = sh * imgAspect;
          dx = left - (dw - sw) / 2;
        }
        ctx.drawImage(wallImgForScreen, dx, dy, dw, dh);
        // 轻微压暗，保持边框与灯珠可见
        ctx.fillStyle = "rgba(6, 10, 18, 0.38)";
        ctx.fillRect(left, top, sw, sh);
      } else {
        const screenGrad = ctx.createLinearGradient(left, top, left + sw, top + sh);
        screenGrad.addColorStop(0, "#182235");
        screenGrad.addColorStop(0.5, "#0f1624");
        screenGrad.addColorStop(1, "#0a0f18");
        ctx.fillStyle = screenGrad;
        ctx.fillRect(left, top, sw, sh);
      }

      // 屏幕反光高光
      const glare = ctx.createLinearGradient(left, top, left + sw, top + sh);
      glare.addColorStop(0, "rgba(255,255,255,0.06)");
      glare.addColorStop(0.35, "rgba(255,255,255,0.01)");
      glare.addColorStop(1, "rgba(0,0,0,0.0)");
      ctx.fillStyle = glare;
      ctx.fillRect(left, top, sw, sh);

      ctx.restore();

      ctx.strokeStyle = "rgba(148,163,184,0.35)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(left, top, sw, sh, 6);
      ctx.stroke();

      // 4.5 多显示器缩略预览（除当前主屏外的其他检测到的显示器）
      if (uiset.show_monitors !== false) {
        const allMons = monitorsRef.current || [];
        const currentIdx = settingsRef.current.monitor_index;
        const others = allMons.filter(
          (m) => m.index !== currentIdx && !(uiset.hidden_monitors || []).includes(m.index)
        );

        if (others.length > 0) {
          const thumbH = Math.max(28, sh * 0.16);
          const gap = 14;
          let totalW = 0;
          const dims = others.map((m) => {
            const aspectM = m.width && m.height ? m.width / m.height : 16 / 9;
            const wM = thumbH * aspectM;
            totalW += wM + gap;
            return { m, wM };
          });
          totalW -= gap;

          let tx = cx - totalW / 2;
          const ty = top + sh + ledRadius * 4.5 + Math.max(20, sh * 0.08);

          for (const { m, wM } of dims) {
            ctx.fillStyle = "rgba(15, 22, 34, 0.72)";
            ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.roundRect(tx, ty, wM, thumbH, 5);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = "rgba(226, 232, 240, 0.75)";
            ctx.font = `${Math.max(9, Math.floor(thumbH * 0.28))}px system-ui, sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(
              `#${m.index + 1} ${m.width}×${m.height}`,
              tx + wM / 2,
              ty + thumbH / 2
            );
            tx += wM + gap;
          }
        }
      }



      // 5. 内缩采样虚线框（只动框）
      const il = s.inset_enabled ? s.inset_left : 0;
      const ir = s.inset_enabled ? s.inset_right : 0;
      const it = s.inset_enabled ? s.inset_top : 0;
      const ib = s.inset_enabled ? s.inset_bottom : 0;

      if (uiset.preview_overlay) {
        const rx = left + (il / mw) * sw;
        const ry = top + (it / mh) * sh;
        const rw = sw * (1 - (il + ir) / mw);
        const rh = sh * (1 - (it + ib) / mh);
        ctx.save();
        ctx.setLineDash([6, 5]);
        ctx.strokeStyle = "rgba(59,130,246,0.75)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(rx, ry, Math.max(1, rw), Math.max(1, rh));
        ctx.restore();
      }

      // 6. 物理 LED 灯珠（可由设置隐藏）
      if (uiset.show_leds !== false) {
        for (const pl of physicalLeds) {
          const halo = ctx.createRadialGradient(pl.x, pl.y, 0, pl.x, pl.y, ledRadius * 2.6);
          halo.addColorStop(0, `rgba(${pl.r},${pl.g},${pl.b},0.42)`);
          halo.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(pl.x, pl.y, ledRadius * 2.6, 0, Math.PI * 2);
          ctx.fill();

          ctx.beginPath();
          ctx.arc(pl.x, pl.y, ledRadius, 0, Math.PI * 2);
          ctx.fillStyle = `rgb(${pl.r},${pl.g},${pl.b})`;
          ctx.fill();
          ctx.strokeStyle = "rgba(255,255,255,0.35)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  const patch = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };
         {/*     //底部装来了增加 变量    */}
    const formatCount = (n: number) =>
    n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` :
    n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : `${n}`;

  const patchInset = (
    key: "inset_left" | "inset_right" | "inset_top" | "inset_bottom",
    value: number
  ) => {
    setSettings((prev) => {
      if (syncInset) {
        return {
          ...prev,
          inset_left: value,
          inset_right: value,
          inset_top: value,
          inset_bottom: value,
        };
      }
      return { ...prev, [key]: value };
    });
  };
  const handleSidebarResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeStartRef.current = {
      x: e.clientX,
      width: ui.sidebar_width ?? 340,
    };
    setResizingSidebar(true);
  };

  const handleSidebarResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizingSidebar) return;
    const dx = e.clientX - resizeStartRef.current.x;
    const maxW = Math.max(320, Math.min(640, window.innerWidth * 0.55));
    const next = Math.max(240, Math.min(maxW, resizeStartRef.current.width + dx));
    patchUi("sidebar_width", Math.round(next));
  };

  const handleSidebarResizeEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setResizingSidebar(false);
  };
  const patchUi = <K extends keyof UiSettings>(key: K, value: UiSettings[K]) => {
    setConfig((prev) => ({
      ...prev,
      ui: { ...prev.ui, [key]: value },
    }));
  };

  const applyPreset = (preset: "u" | "rect" | "bottomGap" | "sides") => {
    let segments: Segment[] = [];
    if (preset === "u") {
      segments = [
        { edge: "left", count: 16, start: 0, end: 1, reverse: false },
        { edge: "top", count: 26, start: 0, end: 1, reverse: false },
        { edge: "right", count: 16, start: 0, end: 1, reverse: false },
      ];
    } else if (preset === "rect") {
      segments = [
        { edge: "left", count: 16, start: 0, end: 1, reverse: false },
        { edge: "top", count: 26, start: 0, end: 1, reverse: false },
        { edge: "right", count: 16, start: 0, end: 1, reverse: false },
        { edge: "bottom", count: 26, start: 0, end: 1, reverse: false },
      ];
    } else if (preset === "bottomGap") {
      segments = [
        { edge: "left", count: 16, start: 0, end: 1, reverse: false },
        { edge: "top", count: 26, start: 0, end: 1, reverse: false },
        { edge: "right", count: 16, start: 0, end: 1, reverse: false },
        { edge: "bottom", count: 8, start: 0, end: 0.35, reverse: false },
        { edge: "bottom", count: 8, start: 0.65, end: 1, reverse: false },
      ];
    } else {
      segments = [
        { edge: "left", count: 20, start: 0, end: 1, reverse: false },
        { edge: "right", count: 20, start: 0, end: 1, reverse: false },
      ];
    }
    patch("segments", segments);
  };

  const updateSegment = (idx: number, next: Partial<Segment>) => {
    setSettings((prev) => {
      const segments = prev.segments.map((seg, i) =>
        i === idx ? { ...seg, ...next } : seg
      );
      return { ...prev, segments };
    });
  };

  const removeSegment = (idx: number) => {
    setSettings((prev) => ({
      ...prev,
      segments: prev.segments.filter((_, i) => i !== idx),
    }));
  };

  const addSegment = () => {
    setSettings((prev) => ({
      ...prev,
      segments: [
        ...prev.segments,
        { edge: "bottom", count: 8, start: 0, end: 1, reverse: false },
      ],
    }));
  };

  const handleSwitchProfile = async (name: string) => {
    try {
      const payload = await invoke<StatePayload>("switch_profile", { name });
      setConfig(payload.config);
      const active = payload.config.profiles[payload.config.active_profile] || defaultSettings;
      setSettings(active);
      setStats(payload.stats);
      setMonitors(payload.monitors);
    } catch (e) {
      console.error(e);
    }
  };

  const handleSaveProfileAs = async () => {
    const name = profileInput.trim();
    if (!name) return;
    try {
      const payload = await invoke<StatePayload>("save_profile_as", {
        name,
        settings,
      });
      setConfig(payload.config);
      setProfileInput("");
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteProfile = async () => {
    try {
      const payload = await invoke<StatePayload>("delete_profile", {
        name: config.active_profile,
      });
      setConfig(payload.config);
    } catch (e) {
      console.error(e);
    }
  };

  const handleReset = async () => {
    const s = await invoke<Settings>("reset_settings");
    setSettings(s);
  };

  const handleRefreshMonitors = async () => {
    const list = await invoke<MonitorInfo[]>("refresh_monitors");
    setMonitors(list);
  };

  const handleDiscover = async () => {
    setDiscovering(true);
    try {
      const list = await invoke<DeviceInfo[]>("discover_devices", {
        port: settings.udp_port,
        timeoutMs: 1500,
      });
      setDevices(list);
    } catch (e) {
      console.error(e);
    } finally {
      setDiscovering(false);
    }
  };

  const handleTestPulse = async () => {
    await invoke("send_test_pulse", {
      ip: settings.esp_ip,
      port: settings.udp_port,
      ledCount: settings.segments.reduce((a, b) => a + b.count, 0),
    }).catch((e) => console.error(e));
  };

  const handleAutostart = async (enabled: boolean) => {
    try {
      const result = await invoke<boolean>("set_autostart", { enabled });
      setConfig((prev) => ({ ...prev, autostart: result }));
    } catch (e) {
      console.error(e);
    }
  };

  const totalLeds = settings.segments.reduce((sum, s) => sum + s.count, 0);

  return (
    <>
      {booting && (
        <div className="splash">
          <div className="splash-logo">Ambilight Controller</div>
          <div className="splash-sub">Initializing display pipeline…</div>
          <div className="splash-bar"><div className="splash-bar-fill" /></div>
        </div>
      )}

      <div className="app">
            <div className="topbar">
        <span className="title">{t("appTitle")}</span>
        </div>

      <div className="main">
        <div className="sidebar">
          {/* 纵向导航，类似 Clash Verge */}
          <div className="side-nav">
            <button
              className={`nav-item ${activeTab === "layout" ? "active" : ""}`}
              onClick={() => switchTab("layout")}
            >
              <span className="nav-icon">▦</span>
              <span>{lang === "zh" ? "布局/映射" : "Layout"}</span>
            </button>
            <button
              className={`nav-item ${activeTab === "capture" ? "active" : ""}`}
              onClick={() => switchTab("capture")}
            >
              <span className="nav-icon">◎</span>
              <span>{lang === "zh" ? "抓取/显示" : "Capture"}</span>
            </button>
            <button
              className={`nav-item ${activeTab === "color" ? "active" : ""}`}
              onClick={() => switchTab("color")}
            >
              <span className="nav-icon">◐</span>
              <span>{lang === "zh" ? "色彩处理" : "Color"}</span>
            </button>
            <button
              className={`nav-item ${activeTab === "audio" ? "active" : ""}`}
              onClick={() => switchTab("audio")}
            >
              <span className="nav-icon">♫</span>
              <span>{lang === "zh" ? "音频/游戏" : "Audio"}</span>
            </button>
            <button
              className={`nav-item ${activeTab === "device" ? "active" : ""}`}
              onClick={() => switchTab("device")}
            >
              <span className="nav-icon">⇄</span>
              <span>{lang === "zh" ? "设备/日志" : "Device"}</span>
            </button>
            <button
              className={`nav-item ${activeTab === "theme" ? "active" : ""}`}
              onClick={() => switchTab("theme")}
            >
              <span className="nav-icon">⚙</span>
              <span>{lang === "zh" ? "主题/设置" : "Theme & Settings"}</span>
            </button>
            <button
              className={`nav-item ${activeTab === "advanced" ? "active" : ""}`}
              onClick={() => switchTab("advanced")}
            >
              <span className="nav-icon">⚡</span>
              <span>{lang === "zh" ? "高级模式" : "Advanced"}</span>
            </button>


{/* //上面是主选项卡 */}
            
          </div>

          <div key={activeTab} className={`tab-content ${slideDir === "left" ? "slide-left" : ""}`}>
            {activeTab === "layout" && (
              <>
                <div className="card">
                  <h3>{t("presets")}</h3>
                  <div className="preset-row">
                    <button onClick={() => applyPreset("u")}>{t("presetU")}</button>
                    <button onClick={() => applyPreset("rect")}>{t("presetRect")}</button>
                    <button onClick={() => applyPreset("bottomGap")}>{t("presetBottomGap")}</button>
                    <button onClick={() => applyPreset("sides")}>{t("presetSides")}</button>
                  </div>
                  <h3>{t("segments")} · {t("totalLeds")}: {totalLeds}</h3>
                  <div className="seg-row" style={{ color: "var(--muted)", marginBottom: 4 }}>
                    <span>Edge</span>
                    <span>Count</span>
                    <span>Start</span>
                    <span>End</span>
                    <span>Rev</span>
                    <span />
                  </div>
                  {settings.segments.map((seg, idx) => (
                    <div className="seg-row" key={idx}>
                      <select
                        value={seg.edge}
                        onChange={(e) => updateSegment(idx, { edge: e.target.value as Edge })}
                      >
                        <option value="left">Left</option>
                        <option value="top">Top</option>
                        <option value="right">Right</option>
                        <option value="bottom">Bottom</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        max={300}
                        value={seg.count}
                        onChange={(e) => updateSegment(idx, { count: Math.max(0, Number(e.target.value) || 0) })}
                      />
                      <input
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        value={seg.start}
                        onChange={(e) => updateSegment(idx, { start: Math.max(0, Math.min(1, Number(e.target.value) || 0)) })}
                      />
                      <input
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        value={seg.end}
                        onChange={(e) => updateSegment(idx, { end: Math.max(0, Math.min(1, Number(e.target.value) || 0)) })}
                      />
                      <input
                        type="checkbox"
                        checked={seg.reverse}
                        onChange={(e) => updateSegment(idx, { reverse: e.target.checked })}
                      />
                      <button className="seg-del" onClick={() => removeSegment(idx)}>×</button>
                    </div>
                  ))}
                  <button className="seg-add" onClick={addSegment}>+ {t("addSegment")}</button>

                  <div className="grid2" style={{ marginTop: 10 }}>
                    <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={settings.reverse_all}
                        onChange={(e) => patch("reverse_all", e.target.checked)}
                      />
                      {t("reverseAll")}
                    </label>
                    <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={settings.mirror_h}
                        onChange={(e) => patch("mirror_h", e.target.checked)}
                      />
                      {t("mirrorH")}
                    </label>
                    <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={settings.mirror_v}
                        onChange={(e) => patch("mirror_v", e.target.checked)}
                      />
                      {t("mirrorV")}
                    </label>
                  </div>
                </div>

                <div className="card">
                  <div className="row" style={{ marginBottom: 8 }}>
                    <h3 style={{ margin: 0 }}>{t("insets")}</h3>
                    <div className="row-inline">
                      <button
                        className="btn"
                        style={{ flex: "none", padding: "3px 8px" }}
                        onClick={() => {
                          const v = settings.inset_left;
                          patch("inset_right", v);
                          patch("inset_top", v);
                          patch("inset_bottom", v);
                        }}
                      >
                        {lang === "zh" ? "同步四边" : "Sync All"}
                      </button>
                      <label className="row-inline" style={{ cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={settings.inset_enabled}
                          onChange={(e) => patch("inset_enabled", e.target.checked)}
                        />
                        {lang === "zh" ? "启用" : "Enable"}
                      </label>
                      <label className="row-inline" style={{ cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={syncInset}
                          onChange={(e) => setSyncInset(e.target.checked)}
                        />
                        {lang === "zh" ? "联动" : "Link"}
                      </label>
                    </div>
                  </div>

                  {(
                    [
                      ["inset_left", "left"],
                      ["inset_right", "right"],
                      ["inset_top", "top"],
                      ["inset_bottom", "bottom"],
                    ] as const
                  ).map(([key, label]) => (
                    <div className="field" key={key}>
                      <div className="row">
                        <span>{t(label)}</span>
                        <span className="val">{settings[key]} px</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={64}
                        step={1}
                        disabled={!settings.inset_enabled}
                        value={settings[key]}
                        onChange={(e) => patchInset(key, Number(e.target.value))}
                      />
                    </div>
                  ))}
                </div>

              <div className="card">
                <h3>{t("sampling")}</h3>

                <div className="field">
                  <div className="row">
                    <span>{t("multiplier")}</span>
                    <span className="val">{settings.sample_multiplier}×</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={8}
                    step={1}
                    value={settings.sample_multiplier}
                    onChange={(e) =>
                      patch("sample_multiplier", Number(e.target.value))
                    }
                  />
                </div>

                <div className="field">
                  <div className="row">
                    <span>{t("spatial")}</span>
                    <span className="val">
                      {settings.spatial_smooth === 0
                        ? t("spatial0")
                        : settings.spatial_smooth === 1
                        ? t("spatial1")
                        : t("spatial2")}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={1}
                    value={settings.spatial_smooth}
                    onChange={(e) =>
                      patch("spatial_smooth", Number(e.target.value))
                    }
                  />
                </div>

                <div className="field">
                  <div className="row">
                    <span>{t("ema")}</span>
                    <span className="val">{settings.ema_alpha.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={settings.ema_alpha}
                    onChange={(e) =>
                      patch("ema_alpha", Number(e.target.value))
                    }
                  />
                </div>
              </div>
              </>
            )}

            {activeTab === "capture" && (
              <>
                <div className="card">
                  <h3>{t("display")}</h3>
                  <div className="field">
                    <div className="row">
                      <span>{t("monitor")}</span>
                      <button className="btn" style={{ flex: "none", padding: "3px 8px" }} onClick={handleRefreshMonitors}>
                        {t("refresh")}
                      </button>
                    </div>
                    <select
                      value={settings.monitor_index}
                      onChange={(e) => patch("monitor_index", Number(e.target.value))}
                    >
                      {monitors.map((m) => (
                        <option key={m.index} value={m.index}>
                          #{m.index + 1} {m.name} ({m.width}×{m.height}) {m.is_primary ? "[Primary]" : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field">
                    <div className="row">
                      <span>{t("capFps")}</span>
                      <span className="val">{settings.capture_fps}</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={60}
                      step={1}
                      value={settings.capture_fps}
                      onChange={(e) => patch("capture_fps", Number(e.target.value))}
                    />
                  </div>

                  <div className="field">
                    <div className="row">
                      <span>{t("sendFps")}</span>
                      <span className="val">{settings.send_fps}</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={60}
                      step={1}
                      value={settings.send_fps}
                      onChange={(e) => patch("send_fps", Number(e.target.value))}
                    />
                  </div>

                  <label className="row-inline" style={{ cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={settings.adaptive_idle}
                      onChange={(e) => patch("adaptive_idle", e.target.checked)}
                    />
                    {t("adaptive")}
                  </label>

                  <div className="field" style={{ marginTop: 8 }}>
                    <div className="row">
                      <span>{t("idleFps")}</span>
                      <span className="val">{settings.idle_fps}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={15}
                      step={1}
                      value={settings.idle_fps}
                      onChange={(e) => patch("idle_fps", Number(e.target.value))}
                    />
                  </div>

                  <div className="field">
                    <div className="row">
                      <span>{t("idleThresh")}</span>
                      <span className="val">{settings.idle_diff_threshold.toFixed(3)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.1}
                      step={0.002}
                      value={settings.idle_diff_threshold}
                      onChange={(e) => patch("idle_diff_threshold", Number(e.target.value))}
                    />
                  </div>

                  <div className="field">
                    <div className="row">
                      <span>{t("idleFrames")}</span>
                      <span className="val">{settings.idle_frames}</span>
                    </div>
                    <input
                      type="range"
                      min={3}
                      max={60}
                      step={1}
                      value={settings.idle_frames}
                      onChange={(e) => patch("idle_frames", Number(e.target.value))}
                    />
                  </div>

                  <label className="row-inline" style={{ cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={ui.preview_overlay}
                      onChange={(e) => patchUi("preview_overlay", e.target.checked)}
                    />
                    {t("roiOverlay")}
                  </label>
                </div>

                <div className="actions">
                  <button className="btn primary" onClick={() => invoke("start_capture")}>
                    {t("start")}
                  </button>
                  <button className="btn danger" onClick={() => invoke("stop_capture")}>
                    {t("stop")}
                  </button>
                </div>
                <button className="btn" onClick={handleReset}>
                  {t("reset")}
                </button>
              </>
            )}

            {activeTab === "color" && (
              <>
                  <div className="card">
                  <h3>{t("color")}</h3>
                  <div className="field">
                    <div className="row">
                      <span>{t("brightness")}</span>
                      <span className="val">{settings.brightness.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.01}
                      value={settings.brightness}
                      onChange={(e) => patch("brightness", Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <div className="row">
                      <span>{t("maxBrightness")}</span>
                      <span className="val">{settings.max_brightness.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1.5}
                      step={0.01}
                      value={settings.max_brightness}
                      onChange={(e) => patch("max_brightness", Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <span>{t("gammaMode")}</span>
                    <select
                      value={settings.gamma_mode}
                      onChange={(e) => patch("gamma_mode", e.target.value)}
                    >
                      <option value="gamma">{t("gammaGamma")}</option>
                      <option value="perceptual">{t("gammaPerceptual")}</option>
                      <option value="linear">{t("gammaLinear")}</option>
                    </select>
                  </div>
                  <div className="field">
                    <div className="row">
                      <span>{t("gamma")}</span>
                      <span className="val">{settings.gamma.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={3}
                      step={0.05}
                      value={settings.gamma}
                      onChange={(e) => patch("gamma", Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <div className="row">
                      <span>{t("contrast")}</span>
                      <span className="val">{settings.contrast.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1.5}
                      step={0.01}
                      value={settings.contrast}
                      onChange={(e) => patch("contrast", Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <div className="row">
                      <span>{t("saturation")}</span>
                      <span className="val">{settings.saturation.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.01}
                      value={settings.saturation}
                      onChange={(e) => patch("saturation", Number(e.target.value))}
                    />
                  </div>

                  <h3 style={{ marginTop: 10 }}>{t("gains")}</h3>
                  {(["gain_r", "gain_g", "gain_b"] as const).map((k) => (
                    <div className="field" key={k}>
                      <div className="row">
                        <span>{k.slice(-1).toUpperCase()}</span>
                        <span className="val">{settings[k].toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={1.5}
                        step={0.01}
                        value={settings[k]}
                        onChange={(e) => patch(k, Number(e.target.value))}
                      />
                    </div>
                  ))}

                  <div className="field">
                    <div className="row">
                      <span>{t("deadZone")}</span>
                      <span className="val">{settings.dead_zone.toFixed(3)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.15}
                      step={0.002}
                      value={settings.dead_zone}
                      onChange={(e) => patch("dead_zone", Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <div className="row">
                      <span>{t("minBrightness")}</span>
                      <span className="val">{settings.min_brightness.toFixed(3)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.2}
                      step={0.002}
                      value={settings.min_brightness}
                      onChange={(e) => patch("min_brightness", Number(e.target.value))}
                    />
                  </div>
                </div>
              </>
            )}

            {activeTab === "audio" && (
              <>
                <div className="card">
                  <h3>{lang === "zh" ? "运行模式" : "Mode"}</h3>
                  <div className="segmented">
                    <button
                      className={`seg-btn ${settings.mode === "screen" ? "active" : ""}`}
                      onClick={() => patch("mode", "screen")}
                    >
                      {lang === "zh" ? "屏幕映射" : "Screen"}
                    </button>
                    <button
                      className={`seg-btn ${settings.mode === "audio" ? "active" : ""}`}
                      onClick={() => patch("mode", "audio")}
                    >
                      {lang === "zh" ? "音频律动" : "Audio"}
                    </button>
                    <button
                      className={`seg-btn ${settings.mode === "game" ? "active" : ""}`}
                      onClick={() => patch("mode", "game")}
                    >
                      {lang === "zh" ? "游戏提示" : "Game"}
                    </button>
                  </div>
                </div>

                <div className="card">
                  <h3>{lang === "zh" ? "音效模式" : "Audio Effect"}</h3>
                  <div className="field">
                    <select
                      value={settings.mode === "game" ? "game_cue" : settings.audio_effect}
                      disabled={settings.mode === "game"}
                      onChange={(e) => patch("audio_effect", e.target.value)}
                    >
                      {AUDIO_EFFECTS.map((ef) => (
                        <option key={ef.value} value={ef.value}>
                          {lang === "zh" ? ef.zh : ef.en}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="row-inline" style={{ cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={settings.audio_enabled}
                      onChange={(e) => patch("audio_enabled", e.target.checked)}
                    />
                    {lang === "zh" ? "启用音频捕获" : "Enable Audio Capture"}
                  </label>
                </div>

                <div className="card">
                  <h3>{lang === "zh" ? "音频参数" : "Audio Parameters"}</h3>
                  <div className="field">
                    <div className="row">
                      <span>{lang === "zh" ? "灵敏度" : "Sensitivity"}</span>
                      <span className="val">{settings.audio_sensitivity.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={5}
                      step={0.05}
                      value={settings.audio_sensitivity}
                      onChange={(e) => patch("audio_sensitivity", Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <div className="row">
                      <span>{lang === "zh" ? "噪声门限" : "Noise Floor"}</span>
                      <span className="val">{settings.audio_noise_floor.toFixed(3)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.12}
                      step={0.002}
                      value={settings.audio_noise_floor}
                      onChange={(e) => patch("audio_noise_floor", Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <div className="row">
                      <span>{lang === "zh" ? "动画速度" : "Animation Speed"}</span>
                      <span className="val">{settings.audio_speed.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={3}
                      step={0.05}
                      value={settings.audio_speed}
                      onChange={(e) => patch("audio_speed", Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <div className="row">
                      <span>{lang === "zh" ? "包络衰减" : "Envelope Decay"}</span>
                      <span className="val">{settings.audio_decay.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.6}
                      max={0.97}
                      step={0.01}
                      value={settings.audio_decay}
                      onChange={(e) => patch("audio_decay", Number(e.target.value))}
                    />
                  </div>

                  <div className="grid2" style={{ marginTop: 8 }}>
                    <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={settings.audio_stereo_split}
                        onChange={(e) => patch("audio_stereo_split", e.target.checked)}
                      />
                      {lang === "zh" ? "左右声道分离" : "Stereo Split"}
                    </label>
                    <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={settings.audio_peak_hold}
                        onChange={(e) => patch("audio_peak_hold", e.target.checked)}
                      />
                      {lang === "zh" ? "峰值保持" : "Peak Hold"}
                    </label>
                    <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={settings.audio_mirror}
                        onChange={(e) => patch("audio_mirror", e.target.checked)}
                      />
                      {lang === "zh" ? "镜像频谱/电平" : "Mirror Layout"}
                    </label>
                  </div>
                </div>

                <div className="card">
                  <h3>{lang === "zh" ? "频段颜色" : "Band Colors"}</h3>
                  <div className="grid2">
                    <div className="field">
                      <span>{lang === "zh" ? "低频/枪声" : "Low / Gunshot"}</span>
                      <input
                        type="color"
                        value={rgbToHex(settings.audio_low_color)}
                        onChange={(e) => patch("audio_low_color", hexToRgb(e.target.value))}
                      />
                    </div>
                    <div className="field">
                      <span>{lang === "zh" ? "中频/人声" : "Mid / Voice"}</span>
                      <input
                        type="color"
                        value={rgbToHex(settings.audio_mid_color)}
                        onChange={(e) => patch("audio_mid_color", hexToRgb(e.target.value))}
                      />
                    </div>
                    <div className="field">
                      <span>{lang === "zh" ? "高频/脚步" : "High / Steps"}</span>
                      <input
                        type="color"
                        value={rgbToHex(settings.audio_high_color)}
                        onChange={(e) => patch("audio_high_color", hexToRgb(e.target.value))}
                      />
                    </div>
                  </div>
                </div>
              </>
            )}

            {activeTab === "device" && (
              <>
                {/* 硬件数字孪生*/}
                <div className="card twin-card">
                  <div className="row" style={{ marginBottom: 10, alignItems: "center" }}>
                    <h3 style={{ margin: 0 }}>
                      {lang === "zh" ? "硬件遥测" : "Hardware Telemetry"}
                    </h3>
                    <button
                      className="btn"
                      style={{ flex: "none", padding: "3px 10px" }}
                      onClick={() => setTwinVisible((v) => !v)}
                    >
                      {twinVisible
                        ? lang === "zh" ? "隐藏" : "Hide"
                        : lang === "zh" ? "显示" : "Show"}
                    </button>
                  </div>

                  {twinVisible && (
                    <>
                      <div className="metric-row">
                        <div className="metric-head">
                          <span>Heap {lang === "zh" ? "空闲" : "Free"}</span>
                          <span className="val">
                            {(telemetry.heap_free / 1024).toFixed(1)} /{" "}
                            {(telemetry.heap_total / 1024).toFixed(1)} KB ·{" "}
                            {lang === "zh" ? "已用" : "Used"}{" "}
                            {(
                              (1 -
                                telemetry.heap_free /
                                  Math.max(1, telemetry.heap_total)) *
                              100
                            ).toFixed(0)}
                            %
                          </span>
                        </div>
                        <div className="metric-bar">
                          <div
                            className={`metric-fill ${
                              telemetry.heap_free / Math.max(1, telemetry.heap_total) < 0.25
                                ? "danger"
                                : telemetry.heap_free / Math.max(1, telemetry.heap_total) < 0.45
                                ? "warn"
                                : "ok"
                            }`}
                            style={{
                              width: `${clampPct(
                                telemetry.heap_free,
                                0,
                                Math.max(1, telemetry.heap_total)
                              )}%`,
                            }}
                          />
                        </div>
                      </div>

                      <div className="metric-row">
                        <div className="metric-head">
                          <span>{lang === "zh" ? "最低水位" : "Min Heap"}</span>
                          <span className="val">
                            {(telemetry.heap_min_free / 1024).toFixed(1)} KB
                          </span>
                        </div>
                        <div className="metric-bar thin">
                          <div
                            className="metric-fill ok"
                            style={{
                              width: `${clampPct(
                                telemetry.heap_min_free,
                                0,
                                Math.max(1, telemetry.heap_total)
                              )}%`,
                            }}
                          />
                        </div>
                      </div>

                      <div className="metric-row">
                        <div className="metric-head">
                          <span>{lang === "zh" ? "最大连续块" : "Max Alloc"}</span>
                          <span className="val">
                            {(telemetry.heap_max_alloc / 1024).toFixed(1)} KB
                          </span>
                        </div>
                        <div className="metric-bar thin">
                          <div
                            className="metric-fill info"
                            style={{
                              width: `${clampPct(
                                telemetry.heap_max_alloc,
                                0,
                                Math.max(1, telemetry.heap_total)
                              )}%`,
                            }}
                          />
                        </div>
                      </div>

                      {telemetry.psram_total > 0 && (
                        <div className="metric-row">
                          <div className="metric-head">
                            <span>PSRAM {lang === "zh" ? "空闲" : "Free"}</span>
                            <span className="val">
                              {(telemetry.psram_free / 1048576).toFixed(2)} /{" "}
                              {(telemetry.psram_total / 1048576).toFixed(2)} MB
                            </span>
                          </div>
                          <div className="metric-bar">
                            <div
                              className="metric-fill ok"
                              style={{
                                width: `${clampPct(
                                  telemetry.psram_free,
                                  0,
                                  Math.max(1, telemetry.psram_total)
                                )}%`,
                              }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="metric-row">
                        <div className="metric-head">
                          <span>CPU {lang === "zh" ? "估算" : "Est."}</span>
                          <span className="val">{telemetry.cpu_load.toFixed(1)}%</span>
                        </div>
                        <div className="metric-bar">
                          <div
                            className={`metric-fill ${
                              telemetry.cpu_load > 85
                                ? "danger"
                                : telemetry.cpu_load > 65
                                ? "warn"
                                : "ok"
                            }`}
                            style={{ width: `${clampPct(telemetry.cpu_load, 0, 100)}%` }}
                          />
                        </div>
                      </div>

                      <div className="metric-row">
                        <div className="metric-head">
                          <span>Dev FPS</span>
                          <span className="val">{telemetry.dev_fps.toFixed(1)} / 60</span>
                        </div>
                        <div className="metric-bar">
                          <div
                            className="metric-fill info"
                            style={{ width: `${clampPct(telemetry.dev_fps, 0, 60)}%` }}
                          />
                        </div>
                      </div>

                      <div className="metric-row">
                        <div className="metric-head">
                          <span>WiFi RSSI</span>
                          <span className="val">
                            {telemetry.rssi} dBm · CH {telemetry.wifi_channel}
                          </span>
                        </div>
                        <div className="metric-bar">
                          <div
                            className={`metric-fill ${
                              telemetry.rssi > -55
                                ? "ok"
                                : telemetry.rssi > -70
                                ? "warn"
                                : "danger"
                            }`}
                            style={{
                              width: `${clampPct(telemetry.rssi, -90, -10)}%`,
                            }}
                          />
                        </div>
                      </div>

                      <div className="metric-row">
                        <div className="metric-head">
                          <span>WiFi TX {lang === "zh" ? "功率" : "Power"}</span>
                          <span className="val">{telemetry.tx_power_dbm.toFixed(1)} dBm</span>
                        </div>
                        <div className="metric-bar">
                          <div
                            className="metric-fill info"
                            style={{
                              width: `${clampPct(telemetry.tx_power_dbm, 0, 20)}%`,
                            }}
                          />
                        </div>
                      </div>

                      <div className="metric-row">
                        <div className="metric-head">
                          <span>LED</span>
                          <span className="val">
                            {telemetry.leds} · {telemetry.dev_fps.toFixed(1)} fps
                          </span>
                        </div>
                        <div className="metric-bar thin">
                          <div
                            className="metric-fill info"
                            style={{ width: `${clampPct(telemetry.leds, 0, 300)}%` }}
                          />
                        </div>
                      </div>

                      <div className="metric-row">
                        <div className="metric-head">
                          <span>{lang === "zh" ? "估算功耗" : "Est. Power"}</span>
                          <span className="val">{telemetry.power_w.toFixed(1)} W</span>
                        </div>
                        <div className="metric-bar thin">
                          <div
                            className={`metric-fill ${
                              telemetry.power_w > 35
                                ? "danger"
                                : telemetry.power_w > 25
                                ? "warn"
                                : "ok"
                            }`}
                            style={{ width: `${clampPct(telemetry.power_w, 0, 45)}%` }}
                          />
                        </div>
                      </div>
                    </>
                  )}
                </div>
                {/* 设备与连接 */}
                <div className="card">
                  <h3>{lang === "zh" ? "设备与连接" : "Device & Connection"}</h3>

                  <div className="grid2">
                    <div className="field">
                      <span>{lang === "zh" ? "ESP IP" : "ESP IP"}</span>
                      <input
                        type="text"
                        value={settings.esp_ip}
                        onChange={(e) => patch("esp_ip", e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <span>{lang === "zh" ? "UDP 端口" : "UDP Port"}</span>
                      <input
                        type="number"
                        min={1}
                        max={65535}
                        value={settings.udp_port}
                        onChange={(e) =>
                          patch(
                            "udp_port",
                            Math.max(1, Math.min(65535, Number(e.target.value) || 21324))
                          )
                        }
                      />
                    </div>
                  </div>

                  <div className="field">
                    <div className="row">
                      <span>{lang === "zh" ? "心跳超时 (秒)" : "Heartbeat Timeout (s)"}</span>
                      <span className="val">{settings.heartbeat_timeout_sec}</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={30}
                      step={1}
                      value={settings.heartbeat_timeout_sec}
                      onChange={(e) => patch("heartbeat_timeout_sec", Number(e.target.value))}
                    />
                  </div>
                                    <div className="field">
                    <span>{lang === "zh" ? "WiFi 发射功率" : "WiFi TX Power"}</span>
                    <select
                      value={settings.wifi_tx_power}
                      onChange={(e) => patch("wifi_tx_power", Number(e.target.value))}
                    >
                      <option value={2}>
                        {lang === "zh" ? "2 dBm（最低发热）" : "2 dBm (Lowest Heat)"}
                      </option>
                      <option value={5}>
                        {lang === "zh" ? "5 dBm" : "5 dBm"}
                      </option>
                      <option value={8}>
                        {lang === "zh" ? "8.5 dBm（近距离推荐）" : "8.5 dBm (Near Field)"}
                      </option>
                      <option value={11}>
                        {lang === "zh" ? "11 dBm" : "11 dBm"}
                      </option>
                      <option value={15}>
                        {lang === "zh" ? "15 dBm" : "15 dBm"}
                      </option>
                      <option value={19}>
                        {lang === "zh" ? "19.5 dBm（最大）" : "19.5 dBm (Max)"}
                      </option>
                    </select>
                  </div>

                  <div className="actions">
                    <button className="btn" onClick={handleTestPulse}>
                      {lang === "zh" ? "测试脉冲(红绿蓝白)" : "Test Pulse (RGBW)"}
                    </button>
                    <button className="btn" onClick={handleDiscover} disabled={discovering}>
                      {discovering
                        ? lang === "zh"
                          ? "发现中..."
                          : "Discovering..."
                        : lang === "zh"
                        ? "自动发现设备"
                        : "Discover Devices"}
                    </button>
                  </div>

                  {devices.length > 0 && (
                    <div style={{ marginTop: 8 }}>
                      <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>
                        {lang === "zh" ? "发现设备 (点击应用)" : "Found devices (click to apply)"}
                      </div>
                      {devices.map((d) => (
                        <div
                          key={`${d.ip}:${d.port}`}
                          className="device-item"
                          onClick={() => {
                            patch("esp_ip", d.ip);
                            patch("udp_port", d.port);
                          }}
                        >
                          {d.ip}:{d.port} · {d.rtt_ms}ms
                          <div style={{ color: "var(--muted)" }}>{d.info}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {!discovering && devices.length === 0 && (
                    <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 6 }}>
                      {lang === "zh"
                        ? "未发现设备：自定义固件会回复发现包；WLED 请手动填写 IP"
                        : "No device found. Custom firmware replies; for WLED enter IP manually."}
                    </div>
                  )}
                </div>

                {/* 运行日志 */}
                <div className="card">
                  <div className="row" style={{ marginBottom: 8 }}>
                    <h3 style={{ margin: 0 }}>
                      {lang === "zh" ? "运行日志" : "Logs"}
                    </h3>
<button
  className="btn"
  style={{ flex: "none", padding: "3px 10px" }}
  onClick={async () => {
    try {
      await invoke("clear_logs");
      setStats((prev) => ({ ...prev, logs: [] }));
    } catch (e) {
      console.error("clear_logs failed", e);
    }
  }}
>
  {lang === "zh" ? "清空日志" : "Clear Logs"}
</button>
                  </div>

                  <div
                    className="logs"
                    style={{
                      background: "var(--panel2)",
                      border: "1px solid var(--border)",
                      borderRadius: 8,
                      padding: 10,
                      height: 180,
                      overflowY: "auto",
                      fontFamily: "ui-monospace, Consolas, monospace",
                      fontSize: 11,
                      lineHeight: 1.45,
                      color: "var(--muted)",
                      whiteSpace: "pre-wrap",
                      wordBreak: "break-all",
                      userSelect: "text",
                      WebkitUserSelect: "text",
                    }}
                  >
                    {Array.isArray(stats?.logs) && stats.logs.length > 0
                      ? stats.logs.slice(-200).join("\n")
                      : lang === "zh"
                      ? "暂无日志（启动抓屏或刷新显示器后会出现）"
                      : "No logs yet"}
                  </div>
                </div>
              </>
            )}
             {activeTab === "theme" && (
              <> 
                              <div className="card">
                  <h3>{lang === "zh" ? "配置方案" : "Profiles"}</h3>

                  <div className="field">
                    <span>{t("profile")}</span>
                    <select
                      value={config.active_profile}
                      onChange={(e) => handleSwitchProfile(e.target.value)}
                    >
                      {Object.keys(config.profiles).map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field">
                    <span>{t("profilePlaceholder")}</span>
                    <input
                      type="text"
                      placeholder={t("profilePlaceholder")}
                      value={profileInput}
                      onChange={(e) => setProfileInput(e.target.value)}
                    />
                  </div>

                  <div className="actions">
                    <button className="btn" onClick={handleSaveProfileAs}>
                      {t("saveAs")}
                    </button>
                    <button className="btn neutral-danger" onClick={handleDeleteProfile}>
                      {t("delete")}
                    </button>
                  </div>
                </div>            
               <div className="card">
                  <h3>{lang === "zh" ? "界面与主题" : "Theme & UI"}</h3>

                  {/* 语言 + 主题 */}
                  <div className="grid2">
                    <div className="field">
                      <span>{lang === "zh" ? "语言" : "Language"}</span>
                      <select
                        value={ui.language}
                        onChange={(e) => patchUi("language", e.target.value)}
                      >
                        <option value="zh">中文</option>
                        <option value="en">English</option>
                      </select>
                    </div>
                    <div className="field">
                      <span>{lang === "zh" ? "主题" : "Theme"}</span>
                      <select
                        value={ui.theme}
                        onChange={(e) => patchUi("theme", e.target.value)}
                      >
                        <option value="dark">{t("dark")}</option>
                        <option value="light">{t("light")}</option>
                        <option value="system">{t("system")}</option>
                      </select>
                    </div>
                  </div>

                  {/* 强调色：这里只放颜色圆点和自定义取色器，必须在 </div> 前结束 */}
                  <div className="field" style={{ marginTop: 8 }}>
                    <span>{lang === "zh" ? "强调色" : "Accent"}</span>
                    <div className="accent-dots">
                      {["blue", "green", "purple", "orange"].map((c) => (
                        <button
                          key={c}
                          className={`accent-dot ${ui.accent === c ? "active" : ""}`}
                          style={{
                            background:
                              c === "blue"
                                ? "#3b82f6"
                                : c === "green"
                                ? "#22c55e"
                                : c === "purple"
                                ? "#a855f7"
                                : "#f97316",
                          }}
                          onClick={() => patchUi("accent", c)}
                        />
                      ))}
                      <label
                        className={`accent-dot custom-accent ${
                          (ui.accent || "").startsWith("#") ? "active" : ""
                        }`}
                        style={{
                          background: (ui.accent || "").startsWith("#")
                            ? ui.accent
                            : "conic-gradient(red, yellow, green, cyan, blue, magenta, red)",
                        }}
                        title={lang === "zh" ? "自定义强调色" : "Custom Accent"}
                      >
                        <input
                          type="color"
                          value={(ui.accent || "").startsWith("#") ? ui.accent : "#8b5cf6"}
                          onChange={(e) => patchUi("accent", e.target.value)}
                        />
                      </label>
                    </div>
                  </div>

                  {/* 开关组：独立 grid2，不要放进 accent-dots */}
                  <div className="grid2" style={{ marginTop: 10 }}>
                    <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={ui.glass}
                        onChange={(e) => patchUi("glass", e.target.checked)}
                      />
                      {t("glass")}
                    </label>
                    <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={ui.compact}
                        onChange={(e) => patchUi("compact", e.target.checked)}
                      />
                      {t("compact")}
                    </label>
                    <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={ui.show_status_bar}
                        onChange={(e) => patchUi("show_status_bar", e.target.checked)}
                      />
                      {lang === "zh" ? "底部状态栏" : "Bottom Status Bar"}
                    </label>
                    <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={config.autostart}
                        onChange={(e) => handleAutostart(e.target.checked)}
                      />
                      {t("autostart")}
                    </label>
                      <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={ui.simple_mode}
                        onChange={(e) => patchUi("simple_mode", e.target.checked)}
                      />
                      {lang === "zh" ? "简洁/低配预览" : "Simple / Low-Spec Preview"}
                    </label>

                  </div>

                  {/* 侧栏宽度 */}
                  <div className="field" style={{ marginTop: 10 }}>
                    <div className="row">
                      <span>{lang === "zh" ? "侧栏宽度" : "Sidebar Width"}</span>
                      <span className="val">{Math.round(ui.sidebar_width ?? 340)} px</span>
                    </div>
                    <input
                      type="range"
                      min={260}
                      max={480}
                      step={10}
                      value={ui.sidebar_width ?? 340}
                      onChange={(e) => patchUi("sidebar_width", Number(e.target.value))}
                    />
                  </div>
                </div>


                
                <div className="card">
                  <h3>{lang === "zh" ? "预览光晕与显示" : "Preview Halo & Visibility"}</h3>

                  <div className="field" style={{ marginTop: 10 }}>
                    <div className="row">
                      <span>{lang === "zh" ? "光晕强度" : "Halo Strength"}</span>
                      <span className="val">{(ui.halo_strength ?? 0.55).toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={ui.halo_strength ?? 0.55}
                      onChange={(e) => patchUi("halo_strength", Number(e.target.value))}
                    />
                  </div>

                  <div className="field">
                    <div className="row">
                      <span>{lang === "zh" ? "最大亮度上限(防过曝)" : "Halo Max Alpha"}</span>
                      <span className="val">{(ui.halo_max_alpha ?? 0.26).toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.04}
                      max={0.6}
                      step={0.01}
                      value={ui.halo_max_alpha ?? 0.26}
                      onChange={(e) => patchUi("halo_max_alpha", Number(e.target.value))}
                    />
                  </div>

                  <div className="field">
                    <div className="row">
                      <span>{lang === "zh" ? "感知 Gamma (非线性)" : "Perceptual Gamma"}</span>
                      <span className="val">{(ui.halo_gamma ?? 1.8).toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.8}
                      max={3.0}
                      step={0.05}
                      value={ui.halo_gamma ?? 1.8}
                      onChange={(e) => patchUi("halo_gamma", Number(e.target.value))}
                    />
                  </div>

                  <div className="field">
                    <div className="row">
                      <span>{lang === "zh" ? "光晕半径" : "Halo Radius"}</span>
                      <span className="val">{(ui.halo_radius ?? 0.26).toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.12}
                      max={0.55}
                      step={0.01}
                      value={ui.halo_radius ?? 0.26}
                      onChange={(e) => patchUi("halo_radius", Number(e.target.value))}
                    />
                  </div>

                  <div className="grid2">
                    <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={ui.show_leds !== false}
                        onChange={(e) => patchUi("show_leds", e.target.checked)}
                      />
                      {lang === "zh" ? "显示 LED 灯珠" : "Show LEDs"}
                    </label>
                    <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={ui.halo_enabled !== false}
                        onChange={(e) => patchUi("halo_enabled", e.target.checked)}
                      />
                      {lang === "zh" ? "启用墙面光晕" : "Enable Halo"}
                    </label>
                    <label className="row-inline" style={{ cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={ui.show_monitors !== false}
                        onChange={(e) => patchUi("show_monitors", e.target.checked)}
                      />
                      {lang === "zh" ? "显示多显示器预览" : "Show Other Monitors"}
                    </label>
                  </div>

                  {monitors.length > 1 && (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 4 }}>
                        {lang === "zh"
                          ? "多显示器预览（勾选 = 在预览中显示）"
                          : "Monitor Preview (checked = visible)"}
                      </div>
                      {monitors.map((m) => {
                        const hidden = (ui.hidden_monitors || []).includes(m.index);
                        return (
                          <label
                            key={m.index}
                            className="row-inline"
                            style={{ cursor: "pointer", marginBottom: 4 }}
                          >
                            <input
                              type="checkbox"
                              checked={!hidden}
                              onChange={(e) => {
                                const prev = ui.hidden_monitors || [];
                                const next = e.target.checked
                                  ? prev.filter((x) => x !== m.index)
                                  : [...prev, m.index];
                                patchUi("hidden_monitors", next);
                              }}
                            />
                            #{m.index + 1} {m.name} ({m.width}×{m.height})
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="card">
                  <h3>{lang === "zh" ? "虚拟桌面墙面 / 壁纸" : "Virtual Wall / Wallpaper"}</h3>
                  <div className="field">
                    <span>{lang === "zh" ? "墙面模式" : "Wall Mode"}</span>
                    <select
                      value={ui.wall_mode || "dark"}
                      onChange={(e) => patchUi("wall_mode", e.target.value)}
                    >
                      <option value="dark">{lang === "zh" ? "深色（默认）" : "Dark"}</option>
                      <option value="light">{lang === "zh" ? "浅色" : "Light"}</option>
                      <option value="black">{lang === "zh" ? "纯黑" : "Pure Black"}</option>
                      <option value="white">{lang === "zh" ? "纯白" : "Pure White"}</option>
                      <option value="custom">{lang === "zh" ? "自定义壁纸" : "Custom Wallpaper"}</option>
                    </select>
                  </div>

                  {ui.wall_mode === "custom" && (
                    <div className="field">
                      <span>{lang === "zh" ? "选择壁纸图片" : "Choose Wallpaper"}</span>
                      <div className="row-inline">
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const reader = new FileReader();
                            reader.onload = () => {
                              if (typeof reader.result === "string") {
                                patchUi("wall_wallpaper", reader.result);
                              }
                            };
                            reader.readAsDataURL(file);
                          }}
                        />
                        {ui.wall_wallpaper && (
                          <button
                            className="btn"
                            style={{ flex: "none", padding: "3px 8px" }}
                            onClick={() => patchUi("wall_wallpaper", "")}
                          >
                            {lang === "zh" ? "清除" : "Clear"}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="field">
                    <div className="row">
                      <span>{lang === "zh" ? "背景压暗" : "Wall Dim"}</span>
                      <span className="val">{(ui.wall_dim ?? 0.25).toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.8}
                      step={0.02}
                      value={ui.wall_dim ?? 0.25}
                      onChange={(e) => patchUi("wall_dim", Number(e.target.value))}
                    />
                  </div>
                </div>

                <div className="card">
                  <h3>{lang === "zh" ? "应用界面背景" : "App UI Background"}</h3>
                  <div className="field">
                    <span>{lang === "zh" ? "背景模式" : "Background Mode"}</span>
                    <select
                      value={ui.bg_mode}
                      onChange={(e) => patchUi("bg_mode", e.target.value)}
                    >
                      <option value="default">{lang === "zh" ? "默认渐变" : "Default Gradient"}</option>
                      <option value="mica">{lang === "zh" ? "云母 (Mica)" : "Mica"}</option>
                      <option value="frosted">{lang === "zh" ? "磨砂玻璃" : "Frosted"}</option>
                     </select>
                  </div>



                                  <div className="field">
                    <div className="row">
                      <span>{lang === "zh" ? "模糊度" : "Blur"}</span>
                      <span className="val">{Math.round(ui.bg_blur ?? 18)} px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      step={1}
                      value={ui.bg_blur ?? 18}
                      onChange={(e) => patchUi("bg_blur", Number(e.target.value))}
                    />
                  </div>

                  <div className="field">
                    <div className="row">
                      <span>{lang === "zh" ? "面板不透明度" : "Panel Opacity"}</span>
                      <span className="val">{(ui.bg_opacity ?? 0.72).toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.25}
                      max={0.95}
                      step={0.01}
                      value={ui.bg_opacity ?? 0.72}
                      onChange={(e) => patchUi("bg_opacity", Number(e.target.value))}
                    />
                  </div>

                  <div className="field">
                    <div className="row">
                      <span>{lang === "zh" ? "饱和度" : "Saturation"}</span>
                      <span className="val">{Math.round(ui.bg_saturation ?? 160)}%</span>
                    </div>
                    <input
                      type="range"
                      min={80}
                      max={220}
                      step={5}
                      value={ui.bg_saturation ?? 160}
                      onChange={(e) => patchUi("bg_saturation", Number(e.target.value))}
                    />
                  </div>
                  <div className="grid2">
                    <div className="field">
                      <span>{lang === "zh" ? "渐变起色" : "Gradient A"}</span>
                      <input
                        type="color"
                        value={ui.bg_color_a || "#1b2433"}
                        onChange={(e) => patchUi("bg_color_a", e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <span>{lang === "zh" ? "渐变止色" : "Gradient B"}</span>
                      <input
                        type="color"
                        value={ui.bg_color_b || "#0d1117"}
                        onChange={(e) => patchUi("bg_color_b", e.target.value)}
                      />
                    </div>   
                  </div>
                </div>
                {/*  ///////////////下面是高级模式  */}

               </>
            )}
          </div>
            {activeTab === "advanced" && (
              <>
                {/* 1. LED 索引与坐标映射 */}
                <div className="card">
                  <h3>{lang === "zh" ? "LED 索引与坐标映射" : "LED Index & Coordinate Mapping"}</h3>

                  <label className="row-inline" style={{ cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={ui.show_led_indices}
                      onChange={(e) => patchUi("show_led_indices", e.target.checked)}
                    />
                    {lang === "zh" ? "在预览中显示每颗 LED 编号" : "Show LED indices on preview"}
                  </label>

                  <div className="twin-row" style={{ marginTop: 8 }}>
                    总灯数：{totalLeds} · 边数：{settings.segments.length}
                  </div>

                  {settings.segments.map((seg, idx) => {
                    const before = settings.segments
                      .slice(0, idx)
                      .reduce((a, b) => a + b.count, 0);
                    return (
                      <div className="twin-row" key={idx}>
                        #{idx + 1} {seg.edge.toUpperCase()} · 数量 {seg.count} · 索引{" "}
                        {before}~{before + seg.count - 1} · 起止 {seg.start}~{seg.end} ·{" "}
                        {seg.reverse ? "反向" : "正向"}
                      </div>
                    );
                  })}

                  <div className="twin-row">
                    {lang === "zh"
                      ? "需要增删/反转/修改区间请回“布局/映射”；打开编号后可在预览里核对物理灯序。"
                      : "Edit segments in Layout tab; enable indices to verify physical order."}
                  </div>
                </div>

                {/* 2. FFT 频段编辑器 */}
                <div className="card">
                  <h3>{lang === "zh" ? "FFT 频段编辑器" : "FFT Band Editor"}</h3>

                  {(
                    [
                      ["audio_low_hz", "低频下限 Hz", 10, 200],
                      ["audio_low_mid_hz", "低/中分界 Hz", 60, 1000],
                      ["audio_high_hz", "中/高分界 Hz", 500, 6000],
                      ["audio_max_hz", "高频上限 Hz", 2000, 16000],
                      ["audio_gain_low", "低频增益", 0.1, 3],
                      ["audio_gain_mid", "中频增益", 0.1, 3],
                      ["audio_gain_high", "高频增益", 0.1, 3],
                    ] as const
                  ).map(([key, label, min, max]) => (
                    <div className="field" key={key}>
                      <div className="row">
                        <span>{label}</span>
                        <span className="val">
                          {key.includes("gain")
                            ? settings[key].toFixed(2)
                            : Math.round(settings[key])}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={key.includes("gain") ? 0.05 : 10}
                        value={settings[key]}
                        onChange={(e) => patch(key, Number(e.target.value))}
                      />
                    </div>
                  ))}
                </div>

                {/* 3. 色彩科学高级 */}
                <div className="card">
                  <h3>{lang === "zh" ? "色彩科学高级" : "Color Science Advanced"}</h3>

                  <div className="field">
                    <div className="row">
                      <span>{lang === "zh" ? "色温 (K)" : "Color Temperature"}</span>
                      <span className="val">{Math.round(settings.color_temperature)} K</span>
                    </div>
                    <input
                      type="range"
                      min={2500}
                      max={10000}
                      step={100}
                      value={settings.color_temperature}
                      onChange={(e) =>
                        patch("color_temperature", Number(e.target.value))
                      }
                    />
                  </div>

                  <div className="preset-row">
                    <button onClick={() => patch("color_temperature", 4300)}>4300K 暖</button>
                    <button onClick={() => patch("color_temperature", 6500)}>6500K 中性</button>
                    <button onClick={() => patch("color_temperature", 8000)}>8000K 冷</button>
                  </div>

                  <label className="row-inline" style={{ cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={settings.dithering}
                      onChange={(e) => patch("dithering", e.target.checked)}
                    />
                    {lang === "zh" ? "抖动 Dithering（减少低亮色带）" : "Dithering"}
                  </label>

                  <div className="twin-row" style={{ marginTop: 8 }}>
                    {lang === "zh"
                      ? "曲线/亮度/Gamma/RGB 白平衡仍可在“色彩处理”中调，这里只做色温与抖动。"
                      : "Use Color tab for curve/brightness/gains; here only temperature & dithering."}
                  </div>
                </div>

                {/* 4. 抓屏性能剖析 */}
                <div className="card">
                  {settings.mode !== "screen" && (
  <div className="twin-row" style={{ marginBottom: 8, color: "#eab308" }}>
    {lang === "zh"
      ? "当前为音频/游戏模式，屏幕抓取已暂停，抓取耗时显示 0 属正常。切回“屏幕映射”后恢复。"
      : "Audio/Game mode: screen capture paused. Capture metrics 0 is expected."}
  </div>
)}
                  <h3>{lang === "zh" ? "抓屏后端与性能剖析" : "Capture Backend & Profiling"}</h3>

                  <div className="metric-head">
                    <span>{lang === "zh" ? "抓屏后端" : "Backend"}</span>
                    <span className="val">{stats.capture_backend || "xcap"}</span>
                  </div>

                  <div className="metric-row">
                    <div className="metric-head">
                      <span>{lang === "zh" ? "抓取耗时" : "Capture ms"}</span>
                      <span className="val">{stats.capture_ms.toFixed(1)} ms</span>
                    </div>
                    <div className="metric-bar thin">
                      <div
                        className="metric-fill info"
                        style={{ width: `${clampPct(stats.capture_ms, 0, 50)}%` }}
                      />
                    </div>
                  </div>

                  <div className="metric-row">
                    <div className="metric-head">
                      <span>{lang === "zh" ? "采样/平滑耗时" : "Process ms"}</span>
                      <span className="val">{stats.process_ms.toFixed(2)} ms</span>
                    </div>
                    <div className="metric-bar thin">
                      <div
                        className="metric-fill ok"
                        style={{ width: `${clampPct(stats.process_ms, 0, 10)}%` }}
                      />
                    </div>
                  </div>

                  <div className="metric-row">
                    <div className="metric-head">
                      <span>{lang === "zh" ? "帧周期" : "Frame ms"}</span>
                      <span className="val">{stats.frame_ms.toFixed(1)} ms</span>
                    </div>
                    <div className="metric-bar thin">
                      <div
                        className="metric-fill info"
                        style={{ width: `${clampPct(stats.frame_ms, 0, 100)}%` }}
                      />
                    </div>
                  </div>

                  <div className="twin-row" style={{ marginTop: 8 }}>
                    抓取 {stats.capture_fps.toFixed(1)} / {settings.capture_fps} FPS · 发送{" "}
                    {stats.send_fps.toFixed(1)} / {settings.send_fps} FPS
                  </div>
                  <div className="twin-row">
                    {lang === "zh"
                      ? "3K/4K 屏若 capture_ms 偏高，可先在“抓取/显示”降 FPS；后续替换 DXGI/WGC 局部 ROI 回读可再降一个量级。"
                      : "On 3K/4K screens lower capture FPS first; later DXGI/WGC ROI readback can reduce cost further."}
                  </div>
                </div>
              </>
            )}


        </div>
        
        <div
          className={`sidebar-resizer ${resizingSidebar ? "dragging" : ""}`}
          onPointerDown={handleSidebarResizeStart}
          onPointerMove={handleSidebarResizeMove}
          onPointerUp={handleSidebarResizeEnd}
          onPointerCancel={handleSidebarResizeEnd}
          title={lang === "zh" ? "拖动调整侧栏宽度" : "Drag to resize sidebar"}
        />


        <div className="preview-wrap">
        <div
          className="preview-wrap"
         
        >


        </div>



          <canvas
            ref={canvasRef}
            onPointerDown={(e) => {
              dragRef.current = { active: true, x: e.clientX, y: e.clientY };
              (e.target as HTMLElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!dragRef.current.active) return;
              const dx = e.clientX - dragRef.current.x;
              const dy = e.clientY - dragRef.current.y;
              dragRef.current.x = e.clientX;
              dragRef.current.y = e.clientY;
              panRef.current.x += dx;
              panRef.current.y += dy;
            }}
            onPointerUp={() => {
              dragRef.current.active = false;
            }}
            onWheel={(e) => {
              const factor = e.deltaY > 0 ? 0.92 : 1.08;
              zoomRef.current = Math.min(3, Math.max(0.4, zoomRef.current * factor));
            }}
                        onDoubleClick={() => {
              panRef.current = { x: 0, y: 0 };
              zoomRef.current = 1;
            }}
          />
          <div className="preview-stats">
            <span>LEDs: {totalLeds}</span>
            <span>Sample: {settings.sample_multiplier}×</span>
            <span>Spatial: {settings.spatial_smooth}</span>
            <span>EMA: {settings.ema_alpha.toFixed(2)}</span>
          </div>
          <div className="preview-hint">
            {t("previewHint")} {stats.last_error ? `· Error: ${stats.last_error}` : ""}
          </div>
          {/* // Bottom bar with stats底部加状态栏 */}

         <div className="bottom-bar">
        <span className="pill status-pill">
  <span
    className={`dot ${stats.running ? (stats.adaptive_sleeping ? "sleep" : "running") : ""}`}
  />
  <span className="status-text">
    {stats.running
      ? stats.adaptive_sleeping
        ? t("sleeping")
        : t("running")
      : t("stopped")}
  </span>
</span>
        <span className="pill">
          {t("mon")} {stats.monitor_size[0]}×{stats.monitor_size[1]}
        </span>
        <span className="pill">
          {t("cap")} {stats.capture_fps.toFixed(1)}/{settings.capture_fps} · {t("snd")} {stats.send_fps.toFixed(1)}/{settings.send_fps} FPS
        </span>
        <span className="pill" title={`packets: ${stats.packets_sent}`}>
          {t("pkt")} {formatCount(stats.packets_sent)} · {t("fail")} {formatCount(stats.packets_failed)}
        </span>
        <span className="pill">LEDs {totalLeds}</span>
        {stats.last_error && <span className="pill" style={{ color: "#fca5a5" }}>{stats.last_error}</span>}
      </div>


        </div>
      </div>
            {ui.show_status_bar && (
        <div className="bottom-bar">
          <span className="pill">
            <span className={`dot ${stats.running ? (stats.adaptive_sleeping ? "sleep" : "running") : ""}`} />
            {stats.running
              ? stats.adaptive_sleeping ? t("sleeping") : t("running")
              : t("stopped")}
          </span>
          <span className="pill">{t("mon")} {stats.monitor_size[0]}×{stats.monitor_size[1]}</span>
          <span className="pill">
            {t("cap")} {stats.capture_fps.toFixed(1)}/{settings.capture_fps} ·{" "}
            {t("snd")} {stats.send_fps.toFixed(1)}/{settings.send_fps} FPS
          </span>
          <span className="pill">
            {t("pkt")} {formatCount(stats.packets_sent)} · {t("fail")} {formatCount(stats.packets_failed)}
          </span>
          <span className="pill">LEDs {totalLeds}</span>
          <span className="pill">
            ESP: {telemetry.online ? `${telemetry.rssi}dBm · Heap ${(telemetry.heap_free / 1024).toFixed(0)}KB` : (lang === "zh" ? "离线" : "Offline")}
          </span>
          {stats.last_error && (
            <span className="pill" style={{ color: "#fca5a5" }}>{stats.last_error}</span>
          )}
        </div>
      )}
      </div>
    </>
  );
}