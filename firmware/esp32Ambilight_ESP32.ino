/*
 * Ambilight Controller - ESP32-S3 Firmware
 * 3.3V -> SN74AHCT125 -> 5V WS2812B data
 * Default channel: GPIO4
 */
#include <WiFi.h>
#include <WiFiUdp.h>
#include <FastLED.h>

#define DATA_PIN 4          // Channel 1
#define MAX_LEDS 300
#define UDP_PORT 21324

// 0 = only channel 1 active, channels 2-4 held low
// 1 = mirror same frame to GPIO4/5/6/7
#define MIRROR_ALL_CHANNELS 0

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

void fillAll(CRGB c) {
  fill_solid(leds, MAX_LEDS, c);
  FastLED.show();
}

void handleUDP() {
  int len = udp.parsePacket();
  if (!len) return;

  if (len == 12) {
    uint8_t probe[12];
    int n = udp.read(probe, 12);
    if (n == 12 && memcmp(probe, "AMB_DISCOVER", 12) == 0) {
      String reply = "AMB_ESP32:" + WiFi.localIP().toString();
      udp.beginPacket(udp.remoteIP(), udp.remotePort());
      udp.print(reply);
      udp.endPacket();
      return;
    }
  }

  uint8_t buf[3 + MAX_LEDS * 3];
  if (len > (int)sizeof(buf)) len = sizeof(buf);
  int n = udp.read(buf, len);

  if (n >= 4 && buf[0] == 2) {
    int count = (n - 3) / 3;
    if (count > MAX_LEDS) count = MAX_LEDS;
    if (count <= 0) return;

    for (int i = 0; i < count; i++) {
      leds[i].r = buf[3 + i * 3];
      leds[i].g = buf[3 + i * 3 + 1];
      leds[i].b = buf[3 + i * 3 + 2];
    }
    for (int i = count; i < MAX_LEDS; i++) {
      leds[i] = CRGB::Black;
    }

    activeLeds = count;
    FastLED.show();
    state = UDP_LIVE;
    lastUdpMs = millis();
  }
}

void setup() {
  Serial.begin(115200);

  // Hold unused outputs low (74AHCT125 inputs)
  pinMode(5, OUTPUT); digitalWrite(5, LOW);
  pinMode(6, OUTPUT); digitalWrite(6, LOW);
  pinMode(7, OUTPUT); digitalWrite(7, LOW);

  FastLED.addLeds<NEOPIXEL, DATA_PIN>(leds, MAX_LEDS);
  FastLED.setBrightness(128);
  fillAll(CRGB::Black);

  WiFi.mode(WIFI_STA);
  WiFi.begin(ssid, pass);
  state = WIFI_CONNECTING;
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