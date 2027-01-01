/*
 * Ambilight Controller - ESP8266 Firmware
 * UDP DRGB + AMB_DISCOVER + AMB_STATUS + AMB_TXPWR
 * Data pin: GPIO4 (D2)
 */
#include <ESP8266WiFi.h>
#include <WiFiUdp.h>
#include <FastLED.h>

#define DATA_PIN 4
#define MAX_LEDS 150
#define UDP_PORT 21324

const char* ssid = "YOUR_WIFI_SSID";
const char* pass = "YOUR_WIFI_PASSWORD";

CRGB leds[MAX_LEDS];
WiFiUDP udp;

enum State { WIFI_CONNECTING, WIFI_CONNECTED, UDP_WAIT, UDP_LIVE };
State state = WIFI_CONNECTING;

unsigned long lastUdpMs = 0;
uint32_t lastAnimMs = 0;
uint8_t animStep = 0;
int activeLeds = 0;

static uint32_t frameCount = 0;
static uint32_t fpsTimer = 0;
float deviceFps = 0;

void fillAll(CRGB c) {
  fill_solid(leds, MAX_LEDS, c);
  FastLED.show();
}

void handleUDP() {
  bool needShow = false;

  while (true) {
    int len = udp.parsePacket();
    if (!len) break;

    uint8_t buf[3 + MAX_LEDS * 3];
    int cap = (int)sizeof(buf);
    if (len > cap) len = cap;
    int n = udp.read(buf, len);
    if (n <= 0) continue;

    // 自动发现：AMB_DISCOVER
    if (n == 12 && memcmp(buf, "AMB_DISCOVER", 12) == 0) {
      String reply = "AMB_ESP8266:" + WiFi.localIP().toString();
      udp.beginPacket(udp.remoteIP(), udp.remotePort());
      udp.print(reply);
      udp.endPacket();
      continue;
    }

    // 状态遥测：AMB_STATUS
    if (n == 10 && memcmp(buf, "AMB_STATUS", 10) == 0) {
      int txraw = (int)roundf(WiFi.getOutputPower() * 4.0f);
      String reply = "AMB_STATUS:heap=" + String(ESP.getFreeHeap())
        + ",heapsize=" + String(ESP.getFreeHeap() + ESP.getMaxFreeBlockSize())
        + ",minheap=" + String(ESP.getFreeHeap())
        + ",maxalloc=" + String(ESP.getMaxFreeBlockSize())
        + ",psram=0,psramsize=0"
        + ",rssi=" + String(WiFi.RSSI())
        + ",chan=" + String(WiFi.channel())
        + ",txraw=" + String(txraw)
        + ",uptime=" + String(millis() / 1000)
        + ",leds=" + String(activeLeds)
        + ",fps=" + String(deviceFps, 1)
        + ",reset=0";
      udp.beginPacket(udp.remoteIP(), udp.remotePort());
      udp.print(reply);
      udp.endPacket();
      continue;
    }

    // 发射功率：AMB_TXPWR:<dBm>
    if (n >= 11 && n <= 14 && memcmp(buf, "AMB_TXPWR:", 10) == 0) {
      char cmd[16] = {0};
      int copyLen = n < 15 ? n : 15;
      memcpy(cmd, buf, copyLen);
      int dbm = atoi(cmd + 10);
      if (dbm < 0) dbm = 0;
      if (dbm > 20) dbm = 20;
      WiFi.setOutputPower((float)dbm);
      continue;
    }

    // DRGB: [2, timeout_sec, 0, R, G, B, ...]
    if (n >= 4 && buf[0] == 2) {
      int count = (n - 3) / 3;
      if (count > MAX_LEDS) count = MAX_LEDS;
      if (count <= 0) continue;

      for (int i = 0; i < count; i++) {
        leds[i].r = buf[3 + i * 3];
        leds[i].g = buf[3 + i * 3 + 1];
        leds[i].b = buf[3 + i * 3 + 2];
      }
      for (int i = count; i < MAX_LEDS; i++) {
        leds[i] = CRGB::Black;
      }

      activeLeds = count;
      state = UDP_LIVE;
      lastUdpMs = millis();
      needShow = true;

      frameCount++;
      if (millis() - fpsTimer >= 1000) {
        deviceFps = frameCount * 1000.0f / (millis() - fpsTimer);
        frameCount = 0;
        fpsTimer = millis();
      }
    }
  }

  if (needShow) {
    FastLED.show();
  }
}

void setup() {
  Serial.begin(115200);

  FastLED.addLeds<NEOPIXEL, DATA_PIN>(leds, MAX_LEDS);
  FastLED.setBrightness(128);
  fillAll(CRGB::Black);

  WiFi.mode(WIFI_STA);
  WiFi.setOutputPower(8.5f); // 近距离默认降温，可用 AMB_TXPWR 调整
  WiFi.begin(ssid, pass);
  state = WIFI_CONNECTING;
  fpsTimer = millis();
}

void loop() {
  handleUDP();

  if (state == UDP_LIVE && millis() - lastUdpMs > 5000) {
    state = UDP_WAIT;
    activeLeds = 0;
  }

  if (millis() - lastAnimMs < 100) return;
  lastAnimMs = millis();
  animStep++;

  switch (state) {
    case WIFI_CONNECTING: {
      uint8_t b = (sin(animStep * 0.15f) * 0.5f + 0.5f) * 180 + 20;
      fillAll(CRGB(0, 0, b));
      if (WiFi.status() == WL_CONNECTED) {
        Serial.print("IP: ");
        Serial.println(WiFi.localIP());
        udp.begin(UDP_PORT);
        state = WIFI_CONNECTED;
      }
      break;
    }
    case WIFI_CONNECTED: {
      fillAll(CRGB(0, 120, 0));
      state = UDP_WAIT;
      break;
    }
    case UDP_WAIT: {
      bool on = (animStep / 5) % 2 == 0;
      fillAll(on ? CRGB(120, 90, 0) : CRGB::Black);
      break;
    }
    case UDP_LIVE:
      break;
  }
}