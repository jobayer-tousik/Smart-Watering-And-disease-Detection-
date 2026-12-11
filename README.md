# PlantRail: smart plant watering and monitoring

An ESP32 rail carriage that waters three pots by itself, plus an ESP32-CAM that watches the plants and an AI that diagnoses leaf disease. Everything is visible on a website.

* **Soil sensors decide.** Three capacitive sensors measure each pot; a pot below its threshold gets watered.
* **The carriage finds the pots.** A stepper moves a rack carriage between two IR sensors (Home / End). An ultrasonic sensor on the carriage scans the rail once, finds the three pots, and later confirms a pot is really under the nozzle before the pump starts.
* **The camera looks, AI diagnoses.** The ESP32-CAM takes a photo, a vision AI (free Google Gemini, or Claude) identifies the plant, spots disease / pests / nutrient problems and returns treatment steps and care tips.
* **A website shows it all**, styled after the "Scan Plants Fast" poster: live camera, moisture rings, rail diagram, diagnosis, history charts. In English or Bangla, light or dark, and installable as an app on a phone.

| Home | Disease diagnosis |
|---|---|
| ![Home page with the plant health overview](docs/screenshots/home.png) | ![AI diagnosis of a tomato leaf](docs/screenshots/diagnosis.png) |
| **Rail & watering** | **History and trends** |
| ![Rail diagram with carriage, ultrasonic sensor and three pots](docs/screenshots/care.png) | ![Water used per day and plant health timeline](docs/screenshots/history.png) |

<p align="center"><img src="docs/screenshots/home-dark-bangla.png" alt="The home page in dark mode and Bangla" width="70%"></p>

```
ESP32 DevKit ─┐                                   ┌─► website (browser)
 (rail, pots, │ REST   ┌───────────────┐  HTTP    │
  pump)       ├───────►│ Python server ├──────────┤
ESP32-CAM ────┘ /capture│  (this repo)  │          └─► Claude vision API
                        └───────────────┘
```

Watering logic runs **on the ESP32**, so plants keep getting watered even when the PC is off. The server only displays, logs history and runs the AI.

## Repository layout

| Path | What |
|---|---|
| `firmware/main_controller/` | ESP32 DevKit sketch: rail, pots, soil, pump, REST API |
| `firmware/esp32_cam/` | ESP32-CAM sketch: snapshot + MJPEG stream |
| `server/` | Python (FastAPI) server: website host, device proxy, AI diagnosis, history DB, simulator |
| `web/` | the website (plain HTML / CSS / JS, no build step); `i18n.js` = Bangla interface, `sw.js` + `manifest.webmanifest` = installable app |
| `tests/` | server tests (pytest) and browser tests (`tests/e2e`) |
| `docs/HARDWARE.md` | **pin map, wiring, power, mechanics** |
| `docs/WIRING.md` | **every wire connection as tables (Bangla + English)**: pins, power, ULN2003, IR, ultrasonic, soil, relay + pump, ESP32-CAM, check-list |
| `docs/PROJECT_SUMMARY_BN.md` | **full project summary in Bangla**: how it works, AI, website, setup steps, troubleshooting, what is tested |
| `.env.example` | server settings template |

## 1. Try the website without hardware

```bash
start_server.bat --mock        # Windows
./start_server.sh --mock       # macOS / Linux
```

Open <http://localhost:8000>. A simulated rail, soil sensors and camera let you click through everything. AI answers are canned demo results until you add an API key. The simulator keeps its own history (`data/demo.db`), so demo data never mixes with real readings.

(Manual way: `python -m venv .venv`, `.venv\Scripts\pip install -r server\requirements.txt`, `.venv\Scripts\python -m server --mock`; on macOS / Linux use `python3` and `.venv/bin/`.)

## Website features

| Feature | Where | Notes |
|---|---|---|
| **Plant health overview** | Home | pots needing water, latest diagnosis, waterings in 24 h, last watering; one card per pot with a *Water now* and *Scan pot* button |
| **Bangla / English** | `বাং` / `EN` button in the header | the whole interface, dates included; the AI answer language follows it (can still be changed on Diagnosis) |
| **Dark mode** | moon / sun button | follows the computer's setting until you choose; the switch animates as a circle growing from the button |
| **Alerts** | bell in the header | a pot that stays dry, a failed watering, a disease found by the AI, the controller going offline. Browser notifications after you allow them; optionally Telegram and e-mail (see below) |
| **Trends** | History | water used per pot per day (pump seconds, or ml with `PUMP_ML_PER_SEC`), a plant health timeline (click a dot to open that diagnosis), watering rings on the moisture chart; 7 / 14 / 30 days |
| **CSV export** | History | moisture readings, activity and scans, opens in Excel (UTF-8, Bangla included) |
| **Printable report** | Diagnosis, *Print / save PDF* | a one-page diagnosis report with photo, issues, treatment and prevention |
| **Install as an app** | browser menu, or *Install* in the footer | own icon and window on Android, iPhone (Share > Add to Home Screen) and desktop Chrome / Edge. Needs `https` or `localhost` |
| **Connection banner** | top of every page | shows when the server or this device is offline and reconnects by itself |

### Alerts on Telegram or e-mail

Alerts always appear under the bell. To also get them on your phone, fill in `.env` and restart the server:

* **Telegram:** talk to `@BotFather`, `/newbot`, copy the token to `TELEGRAM_BOT_TOKEN`. Send your bot any message, open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `chat.id` to `TELEGRAM_CHAT_ID`.
* **E-mail:** `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_USER`, `SMTP_PASSWORD`, `ALERT_EMAIL_TO`. For Gmail use `smtp.gmail.com` and an App Password, never your normal password.

Then press **Send test alert** in the bell panel. The same alert is not repeated within 30 minutes; with Auto watering on, a dry pot is only reported if it is still dry after `ALERT_DRY_MINUTES` (30).

## Tests

```bash
.venv/bin/pip install -r requirements-dev.txt     # Windows: .venv\Scripts\pip ...
.venv/bin/python -m pytest                        # 21 server tests, simulator, ~6 s

cd tests/e2e && npm install && npm test           # 11 browser tests in Chrome / Edge, ~25 s
```

The server tests use FastAPI's test client with the simulator, the demo AI and a temporary data folder, so they never touch your history or send alerts. They cover the status API, device commands, watering events, the history summary, photo upload and diagnosis, the alert rules (dry, offline, failed watering, disease, no repeats) and the website files. The browser tests start their own server on port 8765 and click through every page: navigation, dark mode, watering, photo diagnosis, history charts, alerts, Bangla and back, the app manifest and service worker, and the offline banner. Set `CHROME_PATH` if Chrome is not found.

## 2. Set up the real thing

### a) Wiring
Follow [docs/HARDWARE.md](docs/HARDWARE.md). The new pins are:

| Part | GPIO |
|---|---|
| HC-SR04 TRIG / ECHO (ECHO through a 1 kΩ / 2 kΩ divider) | 25 / 35 |
| IR 1 (Home) / IR 2 (End) | 4 / 23 |
| Pump relay / MOSFET input | 26 |

### b) Flash the main controller
1. Arduino IDE, install the **esp32** board package (tested with 3.3.7). No extra libraries are needed.
2. In `firmware/main_controller/` copy `secrets.example.h` to `secrets.h` and enter your Wi-Fi name / password and an API key.
3. Check `config.h` (`PUMP_MODE`, `IR_ACTIVE_LOW`, `INVERT_RAIL_DIR`).
4. Board **ESP32 Dev Module**, upload. The Serial Monitor (115200) prints the IP address.

### c) Flash the camera
Same steps in `firmware/esp32_cam/` (board **AI Thinker ESP32-CAM**). Open `http://plantcam.local/capture` to check it.

### d) Start the server
```bash
start_server.bat
```
The first run creates `.env`. Fill in:

| Variable | Meaning |
|---|---|
| `ESP32_URL`, `CAM_URL` | `http://plantrail.local` / `http://plantcam.local`, or the IPs from the Serial Monitor if `.local` does not resolve |
| `ESP32_API_KEY` | same value as `API_KEY` in `secrets.h` |
| `GEMINI_API_KEY` | **free** key from <https://aistudio.google.com/apikey>: enables real AI diagnosis (see below) |
| `ANTHROPIC_API_KEY` | optional paid alternative (Claude) |
| `AUTO_SCAN_HOURS` | automatic camera scan every N hours (0 = off) |

Open <http://localhost:8000> (from a phone: `http://<PC-IP>:8000`).

### e) Bring-up checklist (first time, in this order)
1. **Care → Direction test.** Press `200 ▶`: the carriage must move towards the End sensor. If not, flip `INVERT_RAIL_DIR` in `config.h` (it is `true` by default in this repo because the author's carriage ran backwards with `false`).
2. **IR sensors.** Move the flag by hand: the *IR sensors* tile on Home must switch to "At Home" / "At End".
3. **Pump test**, with the pump in a cup. It must be off when idle. Wire the pump through **COM and NO**. Relay type (3 modes) is on the Care page (Behaviour); the default is *active-LOW* (pin LOW = pump on). If the relay stays on while idle: switch the type, and/or power the relay board's VCC from the ESP32 3V3 pin instead of 5V (see *Water pump* in [docs/HARDWARE.md](docs/HARDWARE.md)). If the pump never starts, switch the type; if the relay LED is on while idle, see *Water pump* in [docs/HARDWARE.md](docs/HARDWARE.md).
4. **Calibrate rail.** The carriage homes, travels to the End sensor while the ultrasonic sensor samples, and detects the three pots. The chart shows the scan; if the pot count is not 3, tune **Pot detection** / **Pots are closer / lower than the base** and run it again. Positions are saved in flash.
   **No working ultrasonic sensor or End sensor yet?** Use **Care → Manual setup** instead: jog the carriage to Home and press *Set Home here*, jog to each pot and press *Save pot N*, then *Finish*. No scan is needed; the "check for the pot with ultrasonic" option is then off until you switch it on.
5. **Soil sensors.** For each pot hold the sensor in air → **Set dry**, in water → **Set wet**.
6. **Nozzle offset.** Press **Go to pot** and **Water now**; if water misses the pot, adjust the offset.
7. Turn **Auto watering** on and set each pot's threshold and pump seconds.

## How a watering job works

1. Every *check interval* (default 30 min) the ESP32 reads the three soil sensors. A pot is queued if it is enabled, below its threshold, its sensor reads sanely, it has not been watered for *wait before re-watering* minutes and has not hit the daily limit.
2. The carriage homes (IR 1 resets the position to zero) and drives to the pot's saved position.
3. The ultrasonic sensor re-measures. If no pot is detected the job **aborts without pumping** and reports an error.
4. The pump runs for the configured seconds, then the carriage returns Home.

Safety limits in firmware: pump max 30 s per run, 6 waterings per pot per day, stop on unexpected limit sensors, homing fails with a message if the carriage goes the wrong way.

## Position guard: the carriage was moved by hand

A 28BYJ-48 has no encoder, so the position is only a step counter. After an **automatic** *Calibrate rail* (IR sensors + ultrasonic scan) the firmware watches for a wrong counter and fixes it by itself:

| What happens | What the controller does |
|---|---|
| Carriage is parked at Home and somebody pushes it off the IR 1 sensor (for 3 s) | goes back Home by itself |
| IR 1 / IR 2 sees the carriage where the counter says it is not | goes Home |
| Parked at a pot / on the empty base and the ultrasonic sensor sees something else than the calibration scan did there (10 readings in a row, not near a pot edge) | goes Home |
| A limit sensor is met too early while driving to a pot, or no pot is under the nozzle | goes Home and tries the same move once more, then reports the error |
| Every watering job | starts with a fresh Home (IR 1 re-zeroes the counter), and after the job it parks Home |
| Power cut / reboot | homes at power-up |

The pot positions are stored as steps from Home, so after the carriage is back Home they are right again. The website shows the *Carriage moved - going Home* / *Position recovered* events. Limits: a push of only a few centimetres inside the same pot or the same empty stretch cannot be seen by the sensors; the next watering job's fresh Home removes that error. After 3 guard re-homes without a job in between (for example a missing flag) the guard pauses and any command on the website re-arms it. It is **off after Manual setup** (hand-taught positions), and the tunables are in `config.h` (`POS_TOL_STEPS`, `GUARD_*`). Not tested on the real rig yet; the decision logic was checked with a simulation.

## Wi-Fi without re-flashing (firmware 1.2)

Flash both boards once with the 1.2 sketches. After that the Wi-Fi is changed on the website: **Care > Wi-Fi of the boards** shows each board's network, **Scan** lists the networks it can hear, type the password, **Connect**. The board restarts and joins the new network; if the name or password is wrong it goes back to the old one. A board that cannot join any network opens its own Wi-Fi **PlantRail-Setup** (password `plantrail1`): connect a phone to it and open `http://192.168.4.1`. `WIFI_SSID` / `WIFI_PASS` in `secrets.h` are only the first-boot default. Use a network the PC is on too, or the website cannot reach the board any more. API: `GET /api/wifi`, `GET /api/wifi/scan`, `POST /api/wifi` (`ssid`, `pass`) on each board.

## History, speed and the carriage

* **Delete history:** every scan has a × button (and *Delete this scan*), History has *Delete all scans*, *Clear activity* and *Clear chart data*. Photos are removed from the PC as well.
* **Speed:** the website is served on IPv4 and IPv6 (on Windows `localhost` lost about 0.2 s on every new connection before), pages are compressed, history photos are small thumbnails (Pillow) and the camera frame is cached in the server. The camera preview is 480x320 on RGB-only sensors.
* **The carriage goes Home** wherever it is when Auto watering is switched on, when a 360 deg scan starts, after every job and at power-up. Homing runs at 600 steps/s; the IR sensors are sampled every 250 us so a narrow flag is never missed.

## Turntable sweep (lower motor)

**Care → Turntable → 360° sweep** (or `POST /api/sweep`) does a full look around without ever winding the cable more than half a turn:

`+180°` → back to centre → `-180°` → back to centre

The centre is wherever the turntable stands when the sweep starts, and it holds for `SWEEP_PAUSE_MS` at every stop. Tune `SWEEP_DEG`, `SWEEP_PAUSE_MS`, `TURN_SPEED` and `INVERT_TURN_DIR` (which way is "+") in `config.h`. The **Stop** button halts it.

## AI diagnosis

* **360° plant scan** (Diagnosis page): the turntable under the middle pot turns +180° and back, then -180° and back, and the ESP32-CAM takes photos from four sides (0°, +90°, +180°, -90°). All four go to the AI in one request, together with the pot's soil-moisture reading and anything you typed or said.
* **Bangla and voice:** describe the problem in Bangla or English. Type it, or tap the microphone, speak, tap again: with the Gemini key **the AI listens to the recording** (`POST /api/transcribe`, Bangla written in Bengali script) and puts the words in the box. Without a key the browser's own speech recognition (Chrome / Edge) is used. The microphone works on `http://localhost:8000` on the PC, not on a phone over Wi-Fi (browsers only allow it on secure pages). Pick the answer language with the switch (default Bangla, `AI_LANGUAGE=bn|en` in `.env`). **Read aloud** speaks the result with the browser's Bangla voice if the computer has one (Microsoft Edge usually does).
* **Ask a follow-up** under the result ("how do I spray?", "কতদিন পর আবার দেব?"), by typing or speaking.
* The answer is structured JSON: plant, health, urgency, each disease with symptoms / cause / treatment steps, prevention, care tips, watering advice.
* Server calls: `POST /api/scan/sweep`, `POST /api/diagnose` (one photo or upload, with `note` and `lang`), `GET /api/scan/progress`, `POST /api/ask`, `POST /api/transcribe` (voice recording to text).
* **Free AI: Google Gemini.** Put a key from Google AI Studio into `.env` as `GEMINI_API_KEY` and restart the server; nothing else to set (`AI_PROVIDER=auto`). The server tries `gemini-flash-latest` first, then the newest numbered "flash" models your key can use, and skips a model that is busy (503), out of free quota (429) or retired (404) - so one overloaded model does not break the site (fix one with `GEMINI_MODEL`). Keys from Google AI Studio may start with `AIza` or `AQ.`; both work. The free tier has request limits (the site says so when they are used up) and Google may use free-tier prompts and photos to improve its products, so do not send private photos. Tested against the live Gemini API with a real key (model list, text and image requests).
* **Claude** (paid) is used instead when only `ANTHROPIC_API_KEY` is set, or when `AI_PROVIDER=claude` (`CLAUDE_MODEL`, default `claude-opus-5-5`, with server-side fallback enabled).
* Photos you scan or upload are sent to the chosen provider and saved in `data/scans/` on the PC.
* **Free budget counter:** the Diagnosis page shows *AI requests left today* (a scan, a question and a voice clip each use 1; a 360 deg scan sends 4 photos in 1 request) and blocks new requests when it is 0. Set your project's numbers in `.env` (`AI_DAILY_LIMIT`, `AI_MINUTE_LIMIT`, see aistudio.google.com/rate-limit); when Google reports a limit the server remembers it. Requests made outside this site (AI Studio) are not counted.
* Without any key the site runs in demo mode with canned answers.
* It is decision support for a hobby grower, not a lab test.

## Controller REST API

All on the ESP32 (port 80). `POST` calls need the header `X-Api-Key`.

| Call | Purpose |
|---|---|
| `GET /api/status` | everything the website shows |
| `GET /api/scan`, `GET /api/events?since=N` | last calibration scan, event log |
| `GET /api/ultrasonic` | ultrasonic wiring diagnostic (open in a browser while idle) |
| `POST /api/home`, `/api/calibrate`, `/api/stop` | carriage control |
| `POST /api/goto?pot=N`, `/api/water?pot=N&secs=S`, `/api/check` | move / water / check all pots |
| `POST /api/sweep`, `/api/turntable?deg=D` | turntable (lower motor): 360° sweep / manual rotate |
| `POST /api/pump?secs=S`, `/api/jog?steps=N` | bench tools |
| `POST /api/teach?what=home\|pot\|end\|done&pot=N` | manual set-up: jog, then save positions (switches the position guard off) |
| `POST /api/auto?on=1`, `/api/settings?…`, `/api/soilcal?pot=N&point=dry\|wet` | configuration |

## Troubleshooting

| Symptom | Check |
|---|---|
| "Controller offline" | Serial Monitor for the IP; put it in `ESP32_URL`; PC and ESP32 on the same Wi-Fi |
| Carriage runs the wrong way | `INVERT_RAIL_DIR` |
| "Hit the End sensor while homing" | same as above |
| "Found N pots, expected 3" | open the scan chart; tune Pot detection and polarity |
| Ultrasonic always shows `-` / "No ultrasonic echo" | open `http://<ip>/api/ultrasonic`: `echo_idle` must be 0 and `hits` above 0 with an object 10-20 cm in front (`pulses_us` about 58 per cm); `echo_idle` 1 = ECHO wire / divider wrong, all zero = no power, TRIG not on GPIO25 or ECHO not on GPIO35 |
| "No pot detected under the nozzle" | adjust Nozzle offset; check the ultrasonic wiring and the divider |
| Homing runs on and ends with "Home sensor not found" | the IR 1 flag is only a few steps wide and was missed while moving fast. Since firmware 1.1 the step timer latches the IR sensors every 250 µs, homing speed is 300 steps/s and the search stops 3000 steps beyond the counted distance. Still failing: widen / raise the white flag and check the IR 1 sensitivity trimpot |
| Board will not boot / flash | unplug the lower motor IN2 wire (GPIO 12) while flashing |
| Random resets | stronger 5 V supply, common ground, capacitor across the pump supply |
| Camera image upside down | `set_vflip` in `esp32_cam.ino` |
| Website slow / camera picture lags | the server now keeps the newest camera frame in memory, so the page never waits for the camera. RGB-only sensors (GC2145) use a small 640x480 preview and the big 1024x768 size only for AI photos |
| `JPEG format is not supported on this sensor` (0x106) | the board carries a sensor without JPEG output (GC2145, OV7670, GC0308 ...). The sketch falls back to RGB565 and converts the frames itself (1024x768, `RGB_SIZE`). Serial Monitor prints the sensor id (`0x2145` = GC2145, 2 MP) |

## Status

Both sketches compile for the ESP32 and ESP32-CAM, and the website, server and simulator are covered by the automated tests above. **Not yet verified on real hardware**: motor direction, IR polarity, pump polarity and the live Claude call (needs your API key). Use the bring-up checklist above.

## License

Released under the [MIT License](LICENSE).
