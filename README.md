# Ambilight Controller

Tauri 2 + React + Rust 桌面端，配合 ESP8266 / ESP32-S3 + WS2812B，实现屏幕映射、音频律动、游戏声道提示。

## Features

- 屏幕映射：多显示器、内缩采样、空间/时间平滑、完整颜色管线
- 音频律动：WASAPI 回环、左右声道 FFT、多种音效（频谱/VU/火焰/流星等）
- 游戏提示：左右声道低频枪声 / 高频脚步分色
- 虚拟桌面预览：墙面光晕、多显示器、自定义壁纸
- 配置 Profile、托盘、开机自启、主题/强调色/毛玻璃
- 兼容 ESP8266 自定义固件与 ESP32 / WLED（DRGB UDP 21324）

## Build

npm install
npm run tauri dev
npm run tauri build

## Portable

npx tauri build --no-bundle

# 把 ambilight-tauri.exe 放到目录，旁边放 portable.txt 即便携模式

## Protocol

- DRGB: `[2, 5, 0] + RGB...`，UDP 21324
- Discovery: 广播 `AMB_DISCOVER`
