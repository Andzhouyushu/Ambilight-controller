
# Ambilight Controller


Tauri 2 + React + Rust 桌面端，配合 ESP8266 / ESP32-S3 + WS2812B 灯带，实现屏幕映射、音频律动和游戏左右声道提示。

## Features

- **屏幕映射**：多显示器选择、边缘采样、独立内缩、1×~8× 采样、空间平滑（0/3/5 抽头）、时间 EMA、色温/抖动/完整色彩管线
- **音频律动**：Windows WASAPI 回环、左右声道 FFT、频谱 / 镜像 / VU / 峰值 / 低音脉冲 / 极光 / 彩虹 / 流星 / 能量波 / 波形 / 火焰
- **游戏提示**：左/右声道低频枪声、高频脚步分色提示
- **硬件遥测**：ESP32-S3 Heap / 最低水位 / 最大块 / PSRAM / RSSI / 信道 / TX 功率 / 重启原因 / Dev FPS
- **高级模式**：LED 索引与坐标映射、FFT 频段与增益编辑、色彩科学高级（色温/抖动）、抓屏性能剖析
- **虚拟桌面预览**：墙面光晕（支持过曝校正）、多显示器缩略、自定义壁纸、可隐藏 LED、可显示 LED 编号
- **桌面集成**：Profile 配置、系统托盘、关闭到托盘、开机自启、便携模式
- **主题**：中英文、明暗/跟随系统、预设/自定义强调色、毛玻璃/云母/磨砂/自定义背景、模糊度/不透明度/饱和度/渐变色可调、可拖拽侧栏宽度
- **设备**：自定义 UDP 设备发现、测试脉冲、发送统计、运行日志

## Architecture

```text
Screen Capture / WASAPI Audio
        │
        ▼
Rust (sampling + FFT + color pipeline + EMA)
        │  UDP DRGB
        ▼
ESP8266 / ESP32-S3
        │  5V data (via SN74AHCT125)
        ▼
WS2812B LED Strip
```

## UDP Protocol

* Port: `21324`
* DRGB frame: `[2, timeout_sec, 0, R, G, B, ...]`
  * byte 0 = `2` (DRGB)
  * byte 1 = timeout seconds (default `5`)
  * byte 2 = padding (`0`)
  * from byte 3: RGB triples
* Discovery:
  * host broadcasts 12-byte `AMB_DISCOVER` to port `21324`
  * firmware replies `AMB_ESP8266:<ip>` or `AMB_ESP32:<ip>`
* Telemetry:
  * host sends `AMB_STATUS`
  * firmware replies `AMB_STATUS:heap=...,heapsize=...,minheap=...,maxalloc=...,psram=...,psramsize=...,rssi=...,chan=...,txraw=...,uptime=...,leds=...,fps=...,reset=...`
* TX Power:
  * host sends `AMB_TXPWR:<dBm>`
  * firmware calls `WiFi.setTxPower(...)`

## Repository Layout

text

```
src/                         React + TypeScript frontend
src-tauri/                   Rust/Tauri backend
firmware/esp8266/            ESP8266 Arduino firmware
firmware/esp32/              ESP32-S3 Arduino firmware
```

## Build / Dev

Requirements: Node.js LTS、Rust stable、Visual Studio Build Tools (C++ Desktop)。

powershell

```
npm install
npm run tauri dev
```

## Portable Build

powershell

```
npm run build
npx tauri build --no-bundle
```

产物：`src-tauri/target/release/ambilight-tauri.exe`

便携目录结构：

text

```
Ambilight-Controller-Portable/
  Ambilight-Controller.exe
  portable.txt
  README.md
  firmware/
    esp8266/Ambilight_ESP8266.ino
    esp32/Ambilight_ESP32.ino
```

说明：

* 同目录存在 `portable.txt` 时，配置写入同目录 `config.json`；否则写入 `%APPDATA%`
* 只复制 exe 不带 `portable.txt` 时不会启用便携配置

## Firmware

### ESP8266

* Arduino IDE 板型：NodeMCU 1.0 / ESP8266
* 库：FastLED、ESP8266WiFi、WiFiUdp
* 数据脚：`GPIO4 (D2)`
* 烧录前修改 `ssid` / `pass`
* 文件：`firmware/esp8266/Ambilight_ESP8266/Ambilight_ESP8266.ino`


### ESP32-S3

* Arduino IDE 板型：ESP32S3 Dev Module
* Flash Size：16MB
* Flash Mode：QIO 80MHz
* PSRAM：OPI PSRAM（N16R8 必须）
* 库：FastLED
* 默认输出：`GPIO4` → SN74AHCT125 → `LED1_DIN`
* `GPIO5/6/7` 默认拉低，保留扩展
* 烧录前修改 `ssid` / `pass`
* 文件：`firmware/esp32/Ambilight_ESP32/Ambilight_ESP32.ino`

ESP32 也可以用 WLED：

* 打开 UDP Realtime（DRGB，端口 `21324`）
* 上位机手动填写 ESP32 IP
* WLED 不响应 `AMB_DISCOVER` / `AMB_STATUS`，自动发现和遥测不可用

### 状态灯

* 蓝色呼吸：正在连接 WiFi
* 绿色：WiFi 已连接，进入等待
* 黄色慢闪：等待上位机 UDP
* 实时：收到 DRGB 后进入，5 秒无数据自动回退黄色慢闪

## Hardware Notes

* ESP32-S3 GPIO 为 3.3V，驱动 5V WS2812B 建议经 **SN74AHCT125** 电平转换
* 每路数据串 **330Ω**，灯带入口并 **1000µF + 0.1µF**
* 大电流灯带需首/中/尾多点供电，电源与地线加粗
* 电源入口建议保险丝 + 防反接，注意二极管压降
* ESP8266、ESP32、灯带、电平转换芯片必须共地
* 近距离使用可通过 `AMB_TXPWR` 降低 WiFi 发射功率，减少发热

## Pinout (ESP32-S3 board)

| Pin          | Use                                   |
| ------------ | ------------------------------------- |
| GPIO4        | LED channel 1 (main)                  |
| GPIO5/6/7    | LED channel 2-4 (reserved / held low) |
| GPIO8/9      | I2C SDA/SCL (reserved)                |
| GPIO19/20    | USB D-/D+                             |
| GPIO43/44    | UART0 TX/RX                           |
| GPIO35/36/37 | Avoid (N16R8 PSRAM)                   |

## License

MIT
