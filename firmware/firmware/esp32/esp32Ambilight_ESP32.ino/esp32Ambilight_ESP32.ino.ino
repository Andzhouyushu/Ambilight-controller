/*
 * Ambilight Controller - ESP32-S3 Firmware
 * 3.3V -> SN74AHCT125 -> 5V WS2812B data
 */
#include <WiFi.h>
#include <WiFiUdp.h>
#include <FastLED.h>

#include "esp_system.h"


#define DATA_PIN 4
#define MAX_LEDS 300
#define UDP_PORT 21324

const char* ssid = "YOUR_WIFI_SSID";
const char* pass = "YOUR_WIFI_PASSWORD";

CRGB leds[MAX_LEDS];
WiFiUDP udp;



enum State
{
  WIFI_CONNECTING,
  WIFI_CONNECTED,
  UDP_WAIT,
  UDP_LIVE
};
State state = WIFI_CONNECTING;

unsigned long lastUdpMs = 0;
uint32_t lastAnimMs = 0;
uint8_t animStep = 0;
int activeLeds = 0;

static uint32_t frameCount = 0;
static uint32_t fpsTimer = 0;
float deviceFps = 0;

void fillAll(CRGB c)
{
  fill_solid(leds, MAX_LEDS, c);
  FastLED.show();
}

const char* resetReasonStr(esp_reset_reason_t r) {
  switch (r) {
    case ESP_RST_POWERON: return "POWERON";
    case ESP_RST_SW: return "SW";
    case ESP_RST_PANIC: return "PANIC";
    case ESP_RST_INT_WDT: return "INT_WDT";
    case ESP_RST_TASK_WDT: return "TASK_WDT";
    case ESP_RST_WDT: return "WDT";
    case ESP_RST_DEEPSLEEP: return "DEEPSLEEP";
    case ESP_RST_BROWNOUT: return "BROWNOUT";
    default: return "OTHER";
  }
}

void printHardwareTelemetry() {
  float tx_dbm = WiFi.getTxPower() * 0.25f; // ESP32 getTxPower 单位是 0.25dBm
  Serial.println("===== HW TELEMETRY =====");
  Serial.printf("uptime_s=%lu\n", millis() / 1000UL);
  Serial.printf("chip=%s rev=%d cores=%d cpu_mhz=%u\n",
                ESP.getChipModel(), ESP.getChipRevision(),
                ESP.getChipCores(), ESP.getCpuFreqMHz());
  Serial.printf("flash_bytes=%lu\n", (unsigned long)ESP.getFlashChipSize());
  Serial.printf("heap_size=%lu\n", (unsigned long)ESP.getHeapSize());
  Serial.printf("heap_free=%lu\n", (unsigned long)ESP.getFreeHeap());
  Serial.printf("heap_min_free=%lu\n", (unsigned long)ESP.getMinFreeHeap());
  Serial.printf("heap_max_alloc=%lu\n", (unsigned long)ESP.getMaxAllocHeap());
  Serial.printf("psram_size=%lu\n", (unsigned long)ESP.getPsramSize());
  Serial.printf("psram_free=%lu\n", (unsigned long)ESP.getFreePsram());
  Serial.printf("rssi_dbm=%d\n", WiFi.RSSI());
  Serial.printf("wifi_channel=%d\n", WiFi.channel());
  Serial.printf("tx_power_raw=%d (x0.25dBm) => %.2f dBm\n",
                (int)WiFi.getTxPower(), tx_dbm);
  Serial.printf("mac=%s\n", WiFi.macAddress().c_str());
  Serial.printf("reset_reason=%s (%d)\n",
                resetReasonStr(esp_reset_reason()), (int)esp_reset_reason());
  Serial.printf("active_leds=%d device_fps=%.1f\n", activeLeds, deviceFps);
  // 如果编译报 temperatureRead 未定义，把下面这行注释掉；ESP32-S3 部分核心版本不支持
  // Serial.printf("temp_c=%.1f\n", temperatureRead());
  Serial.println("========================");
}



void handleUDP()
{
  bool needShow = false;

  while (true)
  {
    int len = udp.parsePacket();
    if (!len)
      break;

    uint8_t buf[3 + MAX_LEDS * 3];
    int cap = (int)sizeof(buf);
    if (len > cap)
      len = cap;
    int n = udp.read(buf, len);
    if (n <= 0)
      continue;

    // 1. 自动发现：AMB_DISCOVER (12 bytes)
    if (n == 12 && memcmp(buf, "AMB_DISCOVER", 12) == 0)
    {
      String reply = "AMB_ESP32:" + WiFi.localIP().toString();
      udp.beginPacket(udp.remoteIP(), udp.remotePort());
      udp.print(reply);
      udp.endPacket();
      continue;
    }

    // 2. 状态遥测：AMB_STATUS (10 bytes)
      // 状态遥测：AMB_STATUS (10 字节)
    // 状态遥测：AMB_STATUS（10 字节）
    if (n == 10 && memcmp(buf, "AMB_STATUS", 10) == 0) {
      int txraw = WiFi.getTxPower(); // 单位 0.25 dBm
      String reply = "AMB_STATUS:heap=" + String(ESP.getFreeHeap())
        + ",heapsize=" + String(ESP.getHeapSize())
        + ",minheap=" + String(ESP.getMinFreeHeap())
        + ",maxalloc=" + String(ESP.getMaxAllocHeap())
        + ",psram=" + String(ESP.getFreePsram())
        + ",psramsize=" + String(ESP.getPsramSize())
        + ",rssi=" + String(WiFi.RSSI())
        + ",chan=" + String(WiFi.channel())
        + ",txraw=" + String(txraw)
        + ",uptime=" + String(millis() / 1000)
        + ",leds=" + String(activeLeds)
        + ",fps=" + String(deviceFps, 1)
        + ",reset=" + String((int)esp_reset_reason());
      udp.beginPacket(udp.remoteIP(), udp.remotePort());
      udp.print(reply);
      udp.endPacket();
      continue;
    }

    // 3. 发射功率调节：AMB_TXPWR:8
    if (n >= 11 && n <= 14 && memcmp(buf, "AMB_TXPWR:", 10) == 0)
    {
      char cmd[16] = {0};
      int copyLen = n < 15 ? n : 15;
      memcpy(cmd, buf, copyLen);
      int dbm = atoi(cmd + 10);
      if (dbm <= 2)
        WiFi.setTxPower(WIFI_POWER_2dBm);
      else if (dbm <= 5)
        WiFi.setTxPower(WIFI_POWER_5dBm);
      else if (dbm <= 8)
        WiFi.setTxPower(WIFI_POWER_8_5dBm);
      else if (dbm <= 11)
        WiFi.setTxPower(WIFI_POWER_11dBm);
      else if (dbm <= 15)
        WiFi.setTxPower(WIFI_POWER_15dBm);
      else
        WiFi.setTxPower(WIFI_POWER_19_5dBm);
      continue;
    }

    // 4. DRGB 实时帧
    if (n >= 4 && buf[0] == 2)
    {
      int count = (n - 3) / 3;
      if (count > MAX_LEDS)
        count = MAX_LEDS;
      if (count <= 0)
        continue;

      for (int i = 0; i < count; i++)
      {
        leds[i].r = buf[3 + i * 3];
        leds[i].g = buf[3 + i * 3 + 1];
        leds[i].b = buf[3 + i * 3 + 2];
      }
      for (int i = count; i < MAX_LEDS; i++)
      {
        leds[i] = CRGB::Black;
      }

      activeLeds = count;
      state = UDP_LIVE;
      lastUdpMs = millis();
      needShow = true;

      frameCount++;
      if (millis() - fpsTimer >= 1000)
      {
        deviceFps = frameCount * 1000.0f / (millis() - fpsTimer);
        frameCount = 0;
        fpsTimer = millis();
      }
    }
  }

  if (needShow)
  {
    FastLED.show();
  }
}

void setup()
{
  Serial.begin(115200);

  pinMode(5, OUTPUT);
  digitalWrite(5, LOW);
  pinMode(6, OUTPUT);
  digitalWrite(6, LOW);
  pinMode(7, OUTPUT);
  digitalWrite(7, LOW);

  FastLED.addLeds<NEOPIXEL, DATA_PIN>(leds, MAX_LEDS);
  FastLED.setBrightness(128);
  fillAll(CRGB::Black);

  WiFi.mode(WIFI_STA);
  // 近距离固定 8.5dBm，减少发热；后面可用 AMB_TXPWR 调整
  WiFi.setTxPower(WIFI_POWER_8_5dBm);
  WiFi.begin(ssid, pass);
  state = WIFI_CONNECTING;
  fpsTimer = millis();
    printHardwareTelemetry();

}

void loop()
{
  handleUDP();

  if (state == UDP_LIVE && millis() - lastUdpMs > 5000)
  {
    state = UDP_WAIT;
    activeLeds = 0;
  }

  if (millis() - lastAnimMs < 100)
    return;
  lastAnimMs = millis();
  animStep++;

  switch (state)
  {
  case WIFI_CONNECTING:
  {
    uint8_t b = (sin(animStep * 0.15f) * 0.5f + 0.5f) * 180 + 20;
    fillAll(CRGB(0, 0, b));
    if (WiFi.status() == WL_CONNECTED)
    {
      Serial.print("IP: ");
      Serial.println(WiFi.localIP());
      udp.begin(UDP_PORT);
      state = WIFI_CONNECTED;
    }
    break;
  }
  case WIFI_CONNECTED:
  {
    fillAll(CRGB(0, 120, 0));
    state = UDP_WAIT;
    break;
  }
  case UDP_WAIT:
  {
    bool on = (animStep / 5) % 2 == 0;
    fillAll(on ? CRGB(120, 90, 0) : CRGB::Black);
    break;
  }
  case UDP_LIVE:
    break;
  }
    static uint32_t lastPrint = 0;
  if (millis() - lastPrint >= 2000) {
    lastPrint = millis();
    printHardwareTelemetry();
  }
}