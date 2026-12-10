"""Plant Rail server: serves the website, talks to the ESP32 controller / ESP32-CAM and runs the AI diagnosis.

Run from the repo root:   python -m server
"""
import datetime
import json
import logging
import mimetypes
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import ai, config, usage
from . import alerts as alerts_mod
from .db import DB
from .devices import Camera, CameraFeed, Device, DeviceError, MockCamera, MockDevice

log = logging.getLogger("plantrail")

db = DB()
ALERTS = alerts_mod.Alerts(db)
mimetypes.add_type("application/manifest+json", ".webmanifest")   # installable web app
ai.tracker = usage.AIUsage(db)   # counts AI requests against the free-tier budget
THUMB_DIR = config.DATA_DIR / ("thumbs_demo" if config.MOCK else "thumbs")
device: Any = MockDevice() if config.MOCK else Device(config.ESP32_URL, config.ESP32_API_KEY)
camera: Any = MockCamera() if config.MOCK else Camera(config.CAM_URL)
feed = CameraFeed(camera)
if config.MOCK:
    feed.MIN_GAP_S = 1.0  # the simulator picture never changes

ACTIONS = {"home", "calibrate", "goto", "water", "check", "stop", "pump", "jog", "auto", "turntable",
           "sweep", "teach", "soilcal", "settings"}
ALLOWED_IMAGES = {"image/jpeg", "image/png", "image/webp", "image/gif"}

STATE: dict[str, Any] = {"device": None, "online": False, "fails": 0, "ts": 0.0, "cam_online": None,
                         "last_event": None}
scan_lock = threading.Lock()
POLL_WAKE = threading.Event()   # set after a command so the poller switches to the fast rate at once
POLL_IDLE_S, POLL_BUSY_S = 2.0, 0.5


def device_busy(st: dict[str, Any] | None) -> bool:
    """True while something moves: the website then needs fresh positions for a smooth animation."""
    if not st:
        return False
    tt = st.get("turntable") or {}
    return st.get("state") in ("homing", "moving", "calibrating", "watering") or bool(st.get("pump")) or bool(tt.get("busy"))


# ---------------------------------------------------------------------------
#  Background poller: keeps the latest controller status, logs moisture and events
# ---------------------------------------------------------------------------
def ingest_events(st: dict[str, Any]) -> None:
    last_id = st.get("last_event_id", 0)
    if STATE["last_event"] is None or last_id < STATE["last_event"]:  # first contact, or the controller rebooted
        STATE["last_event"] = last_id
        return
    if last_id == STATE["last_event"]:
        return
    data = device.events(STATE["last_event"])
    uptime = st.get("uptime_s", 0)
    now = time.time()
    for e in data.get("events", []):
        ts = int(now - max(0, uptime - e["t"]))
        db.add_event(ts, e["type"], e["pot"], e["secs"], e["moisture"], e.get("msg", ""))
        ALERTS.on_event(e)
    STATE["last_event"] = data.get("last_id", last_id)


PROGRESS: dict[str, Any] = {"running": False, "step": 0, "total": 0, "text": "", "error": ""}


def run_diagnosis(photos: list[tuple[bytes, str, str]], source: str, pot: Optional[int], note: str = "",
                  lang: str = config.AI_LANG) -> dict[str, Any]:
    """photos = [(bytes, mime, label), ...]. Asks the AI, saves the photos and the result, returns the scan."""
    context: dict[str, Any] = {"pot": pot}
    dev = STATE["device"]
    if pot and dev:
        context["moisture"] = next((p["moisture"] for p in dev.get("pots", []) if p["id"] == pot), None)
    try:
        # the simulator's cartoon leaf is not a photo - never spend API credits on it
        result, demo = ai.diagnose(photos, context, note, lang,
                                   force_demo=any(m == "image/svg+xml" for _, m, _ in photos))
    except ai.AIError as e:
        raise ai_http_error(e) from e
    stamp = int(time.time() * 1000)
    names = []
    for i, (img, mime, _) in enumerate(photos):
        name = f"{stamp}_{i}{mimetypes.guess_extension(mime) or '.jpg'}"
        (config.SCANS_DIR / name).write_bytes(img)
        names.append(name)
    meta = {"images": names, "mimes": [m for _, m, _ in photos], "labels": [lb for _, _, lb in photos],
            "note": note.strip(), "lang": lang}
    scan_id = db.add_scan(source, pot, names[0], photos[0][1], result, demo, meta)
    scan = db.scan_dict(scan_id) or {}
    try:
        ALERTS.on_scan(scan)
    except Exception as e:  # noqa: BLE001 - an alert problem must never lose the diagnosis
        log.warning("disease alert failed: %s", e)
    return scan


# The plant on the turntable is looked at from four sides while the turntable does
# +180 deg, back to centre, -180 deg, back to centre (the cable never twists more than half a turn).
# (label, degrees to rotate first, take a photo afterwards?)
SWEEP_PLAN = [
    ("front (0°)", 0, True),
    ("turned +90°", 90, True),
    ("turned +180° (back)", 90, True),
    ("back to centre", -180, False),
    ("turned -90°", -90, True),
    ("turned -180°", -90, False),
    ("back to centre", 180, False),
]


def wait_turntable(timeout: float = 40.0) -> None:
    time.sleep(0.4)
    deadline = time.time() + timeout
    while time.time() < deadline:
        tt = (device.status() or {}).get("turntable") or {}
        if not tt.get("busy"):
            return
        time.sleep(0.4)
    raise DeviceError("The turntable did not stop moving in time", 504)


def ensure_home(timeout: float = 150.0) -> None:
    """Wherever the carriage is, it goes Home first (out of the camera's way, and with a known position)."""
    st = device.status() or {}
    if st.get("homed") and abs(st.get("pos", 1)) <= 40 and st.get("state") == "idle":
        return
    device.command("home", {})
    time.sleep(0.8)
    deadline = time.time() + timeout
    while time.time() < deadline:
        st = device.status() or {}
        if st.get("state") == "error":
            raise DeviceError(st.get("error") or "The carriage could not go Home", 409)
        if st.get("state") == "idle" and not st.get("queue") and st.get("homed"):
            return
        time.sleep(0.6)
    raise DeviceError("The carriage did not reach Home in time", 504)


def sweep_scan(pot: Optional[int], note: str, lang: str) -> dict[str, Any]:
    photos: list[tuple[bytes, str, str]] = []
    turned = 0
    total = len(SWEEP_PLAN)
    PROGRESS.update(running=True, step=0, total=total, text="Starting", error="")
    try:
        PROGRESS.update(text="Carriage going Home")
        ensure_home()
        for i, (label, deg, shoot) in enumerate(SWEEP_PLAN, 1):
            PROGRESS.update(step=i, text=f"{i}/{total}: {label}")
            if deg:
                device.command("turntable", {"deg": deg})
                turned += deg
                wait_turntable()
            if shoot:
                time.sleep(0.8)  # let the plant and the camera exposure settle
                img, mime = camera.snapshot(hq=True)
                photos.append((img, mime.split(";")[0], label))
        STATE["cam_online"] = True
        PROGRESS.update(step=total, text="Asking the AI…")
        return run_diagnosis(photos, "sweep", pot, note, lang)
    except Exception as e:  # noqa: BLE001
        PROGRESS["error"] = str(getattr(e, "detail", e))
        if turned:  # best effort: bring the turntable back to where it started
            try:
                device.command("turntable", {"deg": -turned})
                wait_turntable()
            except Exception:  # noqa: BLE001
                pass
        raise
    finally:
        PROGRESS["running"] = False


def poll_loop() -> None:
    last_log = 0.0
    last_auto = time.time()
    while True:
        try:
            st = device.status()
            STATE.update(device=st, online=True, fails=0, ts=time.time())
            ingest_events(st)
            ALERTS.check_status(st, True)
            if time.time() - last_log >= 60:
                db.log_moisture([p["moisture"] for p in st.get("pots", [])])
                last_log = time.time()
        except Exception as e:  # noqa: BLE001 - the poller must never die
            STATE["fails"] += 1
            if STATE["fails"] >= 3:
                STATE["online"] = False
                ALERTS.check_status(None, False)
            log.debug("poll failed: %s", e)

        if config.AUTO_SCAN_HOURS > 0 and time.time() - last_auto >= config.AUTO_SCAN_HOURS * 3600:
            last_auto = time.time()
            try:
                img, mime = camera.snapshot(hq=True)
                with scan_lock:
                    run_diagnosis([(img, mime.split(";")[0], "automatic photo")], "auto", None)
            except Exception as e:  # noqa: BLE001
                log.warning("automatic scan failed: %s", e)
        POLL_WAKE.wait(POLL_BUSY_S if device_busy(STATE["device"]) else POLL_IDLE_S)
        POLL_WAKE.clear()


@asynccontextmanager
async def lifespan(_: FastAPI):
    threading.Thread(target=poll_loop, daemon=True, name="poller").start()
    mode = "SIMULATED hardware" if config.MOCK else f"controller {config.ESP32_URL}"
    log.warning("Plant Rail ready - %s | AI: %s", mode, f"{ai.provider()} / {ai.model_name()}" if ai.has_key() else "demo mode (no API key)")
    yield


app = FastAPI(title="Plant Rail", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=800)   # the page, scripts and JSON travel compressed


def ai_http_error(e: Exception) -> HTTPException:
    """429 when the free AI budget is used up, 502 for any other AI problem."""
    return HTTPException(429 if isinstance(e, ai.AILimitError) else 502, str(e))


# ---------------------------------------------------------------------------
#  API
# ---------------------------------------------------------------------------
@app.exception_handler(DeviceError)
async def device_error_handler(_, exc: DeviceError):
    return JSONResponse({"detail": str(exc)}, status_code=exc.status)


@app.middleware("http")
async def always_fresh_site(request, call_next):
    """Make the browser re-check the website files on every load, so a new version is never mixed with an old one."""
    response = await call_next(request)
    if not request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-cache"
    return response


@app.get("/api/status")
def api_status():
    return {
        "online": STATE["online"],
        "age_s": round(time.time() - STATE["ts"], 1) if STATE["ts"] else None,
        "sample_ts": STATE["ts"] or None,   # when the device reading was taken (lets the page animate between readings)
        "device": STATE["device"],
        "cam": {"online": STATE["cam_online"], "stream_url": None if config.MOCK else config.CAM_STREAM_URL},
        "ai": {"enabled": ai.has_key(), "provider": ai.provider(), "model": ai.model_name(), "demo": not ai.has_key(),
               "usage": ai.usage_status()},
        "mock": config.MOCK,
        "auto_scan_hours": config.AUTO_SCAN_HOURS,
        "server_time": int(time.time()),
        "alerts": dict(zip(("unread", "last_id"), db.alert_counts())),
    }


@app.post("/api/device/{action}")
def api_device(action: str, params: dict[str, Any] | None = None):
    if action not in ACTIONS:
        raise HTTPException(404, f"Unknown action '{action}'")
    reply = device.command(action, params or {})
    try:  # refresh immediately so the website reacts without waiting for the next poll
        STATE.update(device=device.status(), online=True, fails=0, ts=time.time())
    except DeviceError:
        pass
    POLL_WAKE.set()
    return reply


@app.get("/api/device/scan")
def api_scan():
    return device.scan()


@app.get("/api/camera/snapshot")
def api_snapshot(hq: int = 0, flash: int = 0, after: int = 0):
    """Preview frame. Normally the cached newest frame (fast); `after=N` waits for a frame newer than id N.
    hq / flash take a fresh full-quality picture straight from the camera."""
    try:
        if hq or flash:
            img, mime = camera.snapshot(hq=bool(hq), flash=bool(flash))
            frame_id = 0
        else:
            img, mime, frame_id = feed.get(after)
    except DeviceError:
        STATE["cam_online"] = False
        raise
    STATE["cam_online"] = True
    return Response(img, media_type=mime.split(";")[0],
                    headers={"Cache-Control": "no-store", "X-Frame-Id": str(frame_id)})


def pick_lang(lang: Optional[str]) -> str:
    return "en" if (lang or config.AI_LANG) == "en" else "bn"


@app.post("/api/diagnose")
def api_diagnose(pot: Optional[int] = Form(None), note: str = Form(""), lang: Optional[str] = Form(None),
                 file: Optional[UploadFile] = File(None)):
    """One photo (from the camera, or uploaded) + the grower's note, in Bangla or English."""
    if pot is not None and pot not in (1, 2, 3):
        raise HTTPException(400, "pot must be 1, 2 or 3")
    if not scan_lock.acquire(blocking=False):
        raise HTTPException(409, "A scan is already running")
    try:
        if file is not None and file.filename:
            mime = (file.content_type or "").split(";")[0]
            if mime not in ALLOWED_IMAGES:
                raise HTTPException(415, "Please upload a JPEG, PNG, WebP or GIF image")
            img = file.file.read(config.MAX_IMAGE_BYTES + 1)
            source, label = "upload", "photo uploaded by the grower"
        else:
            img, mime = camera.snapshot(hq=True)
            mime = mime.split(";")[0]
            source, label = "camera", "camera photo"
            STATE["cam_online"] = True
        if len(img) > config.MAX_IMAGE_BYTES:
            raise HTTPException(413, "Image is larger than 5 MB - please use a smaller photo")
        return run_diagnosis([(img, mime, label)], source, pot, note, pick_lang(lang))
    finally:
        scan_lock.release()


@app.post("/api/scan/sweep")
def api_sweep(pot: Optional[int] = Form(2), note: str = Form(""), lang: Optional[str] = Form(None)):
    """Turn the plant through +180 / -180 deg, photograph it from four sides and diagnose it."""
    if pot is not None and pot not in (1, 2, 3):
        raise HTTPException(400, "pot must be 1, 2 or 3")
    if not scan_lock.acquire(blocking=False):
        raise HTTPException(409, "A scan is already running")
    try:
        return sweep_scan(pot, note, pick_lang(lang))
    finally:
        scan_lock.release()


@app.get("/api/scan/progress")
def api_progress():
    return dict(PROGRESS)


@app.post("/api/transcribe")
def api_transcribe(lang: Optional[str] = Form(None), file: UploadFile = File(...)):
    """Speech to text: Gemini listens to a short recording (Bangla or English). The website sends a 16 kHz WAV."""
    mime = (file.content_type or "").split(";")[0].lower()
    if mime not in ai.AUDIO_TYPES:
        raise HTTPException(415, "Please send a WAV, MP3, OGG, FLAC, AAC or WebM recording")
    audio = file.file.read(8 * 1024 * 1024 + 1)
    if len(audio) > 8 * 1024 * 1024:
        raise HTTPException(413, "The recording is too long - keep it under about 2 minutes")
    if len(audio) < 800:
        raise HTTPException(400, "Nothing was recorded - hold the microphone closer and try again")
    if config.MOCK:  # the simulator never calls the AI
        return {"text": "পাতায় বাদামি দাগ দেখা যাচ্ছে, নিচের পাতাগুলো হলুদ হয়ে যাচ্ছে (ডেমো)", "demo": True}
    try:
        text = ai.transcribe(audio, mime, pick_lang(lang))
    except ai.AIError as e:
        raise ai_http_error(e) from e
    if not text:
        raise HTTPException(422, "No speech was heard - speak a bit louder and try again")
    return {"text": text, "demo": False}


class AskBody(BaseModel):
    question: str
    scan_id: Optional[int] = None
    lang: Optional[str] = None


@app.post("/api/ask")
def api_ask(body: AskBody):
    """Follow-up question about a diagnosis (typed or dictated, Bangla or English)."""
    if not body.question.strip():
        raise HTTPException(400, "Please write or say a question")
    if body.scan_id:
        row = db.get_scan(body.scan_id)
    else:
        latest = db.list_scans(1)
        row = db.get_scan(latest[0]["id"]) if latest else None
    if not row:
        raise HTTPException(404, "Scan a plant first, then ask about the result")
    try:
        answer, demo = ai.ask(body.question, json.loads(row["result"]), pick_lang(body.lang), force_demo=config.MOCK)
    except ai.AIError as e:
        raise ai_http_error(e) from e
    return {"answer": answer, "demo": demo}


@app.get("/api/scans")
def api_scans(limit: int = 24):
    return {"scans": db.list_scans(max(1, min(limit, 100)))}


def _thumb(path: Path, width: int) -> Path:
    """A small JPEG copy of a photo (kept in data/thumbs) so the history loads fast. Falls back to the original."""
    try:
        from PIL import Image  # noqa: PLC0415
    except ImportError:
        return path
    THUMB_DIR.mkdir(parents=True, exist_ok=True)
    out = THUMB_DIR / f"{path.stem}_{width}.jpg"
    try:
        if not out.is_file() or out.stat().st_mtime < path.stat().st_mtime:
            with Image.open(path) as im:
                im = im.convert("RGB")
                im.thumbnail((width, width))
                im.save(out, "JPEG", quality=72, optimize=True)
        return out
    except Exception:  # noqa: BLE001 - not a raster image (the simulator's SVG) or a damaged file
        return path


@app.get("/api/scans/{scan_id}")
def api_scan_one(scan_id: int):
    scan = db.scan_dict(scan_id)
    if not scan:
        raise HTTPException(404, "Scan not found")
    return scan


@app.get("/api/scans/{scan_id}/image")
def api_scan_image(scan_id: int, i: int = 0, w: int = 0):
    row = db.get_scan(scan_id)
    if not row:
        raise HTTPException(404, "No such scan")
    meta = db.scan_meta(row)
    names = meta.get("images") or [row["image"]]
    mimes = meta.get("mimes") or [row["mime"]]
    if i < 0 or i >= len(names):
        raise HTTPException(404, "No such photo")
    path = config.SCANS_DIR / names[i]
    if not path.is_file():
        raise HTTPException(404, "Image file is missing")
    media = mimes[i]
    if w:
        small = _thumb(path, max(80, min(w, 1200)))
        if small != path:
            path, media = small, "image/jpeg"
    return FileResponse(path, media_type=media, headers={"Cache-Control": "public, max-age=86400"})


def _remove_photo_files(names: list[str]) -> None:
    for name in names:
        stem = Path(name).stem
        for folder in (config.SCANS_DIR, THUMB_DIR):
            if folder.is_dir():
                for f in folder.glob(stem + "*"):
                    try:
                        f.unlink()
                    except OSError:
                        pass


@app.delete("/api/scans/{scan_id}")
def api_delete_scan(scan_id: int):
    if not db.get_scan(scan_id):
        raise HTTPException(404, "No such scan")
    _remove_photo_files(db.delete_scan(scan_id))
    return {"ok": True}


@app.delete("/api/scans")
def api_clear_scans():
    names = db.clear_scans()
    _remove_photo_files(names)
    return {"ok": True, "photos_deleted": len(names)}


@app.delete("/api/history/events")
def api_clear_events():
    return {"ok": True, "deleted": db.clear_events()}


@app.delete("/api/history/moisture")
def api_clear_moisture():
    return {"ok": True, "deleted": db.clear_moisture()}


@app.get("/api/ai/usage")
def api_ai_usage():
    u = ai.usage_status()
    if u is None:
        raise HTTPException(404, "No Gemini key: nothing to count")
    return u


# ---- Wi-Fi of the boards, set from the website (no re-flashing) ----
def _wifi_board(name: str) -> Any:
    if name == "controller":
        return device
    if name == "camera":
        return camera
    raise HTTPException(400, "target must be controller or camera")


@app.get("/api/wifi")
def api_wifi():
    out: dict[str, Any] = {}
    for name in ("controller", "camera"):
        try:
            out[name] = _wifi_board(name).wifi_info()
        except DeviceError as e:
            out[name] = {"ok": False, "error": str(e)}
    return out


@app.get("/api/wifi/scan")
def api_wifi_scan(target: str = "controller"):
    return _wifi_board(target).wifi_scan()


class WifiBody(BaseModel):
    target: str
    ssid: str
    password: str = ""


@app.post("/api/wifi")
def api_wifi_set(body: WifiBody):
    ssid = body.ssid.strip()
    if not ssid or len(ssid) > 32 or len(body.password) > 63:
        raise HTTPException(400, "Wi-Fi name must be 1-32 characters and the password at most 63")
    return _wifi_board(body.target).wifi_set(ssid, body.password)


@app.get("/api/history/moisture")
def api_moisture(hours: float = 24):
    return {"points": db.moisture_series(max(0.1, min(hours, 24 * 30)))}


@app.get("/api/history/events")
def api_events(limit: int = 60, hours: float = 0):
    since = int(time.time() - min(hours, 24 * 30) * 3600) if hours > 0 else 0
    return {"events": db.list_events(max(1, min(limit, 500)), since)}


@app.get("/api/history/summary")
def api_history_summary(days: int = 7):
    """Water used per pot per day, and the health of every scan (for the plant health timeline)."""
    days = max(1, min(days, 60))
    today = datetime.date.today()
    first = today - datetime.timedelta(days=days - 1)
    since = int(time.mktime(first.timetuple()))
    per_day = {first + datetime.timedelta(days=i): [[0, 0] for _ in range(3)] for i in range(days)}
    for e in db.water_events(since):
        day = datetime.date.fromtimestamp(e["ts"])
        if day in per_day and 1 <= (e["pot"] or 0) <= 3:
            cell = per_day[day][e["pot"] - 1]
            cell[0] += int(e["secs"] or 0)
            cell[1] += 1
    ml = config.PUMP_ML_PER_SEC
    return {
        "ml_per_sec": ml,
        "days": [{"date": d.isoformat(),
                  "pots": [{"secs": s, "count": n, "ml": round(s * ml) if ml else None} for s, n in cells]}
                 for d, cells in per_day.items()],
        "timeline": db.scan_timeline(since),
    }


# ---- alerts (bell on the website, browser notifications, optional Telegram / e-mail) ----
@app.get("/api/alerts")
def api_alerts(limit: int = 30, after: int = 0):
    unread, last = db.alert_counts()
    return {"alerts": db.list_alerts(max(1, min(limit, 100)), max(0, after)), "unread": unread, "last_id": last,
            "channels": alerts_mod.channels()}


class ReadBody(BaseModel):
    upto: Optional[int] = None


@app.post("/api/alerts/read")
def api_alerts_read(body: ReadBody):
    db.mark_alerts_read(body.upto)
    return {"ok": True}


@app.delete("/api/alerts")
def api_alerts_clear():
    return {"ok": True, "deleted": db.clear_alerts()}


@app.post("/api/alerts/test")
def api_alerts_test():
    """A test alert: shows up on the website and goes to Telegram / e-mail if they are set up."""
    alert = db.add_alert("test", 0, "Test alert", "If you can read this, PlantRail alerts reach you.")
    return {"ok": True, "alert": alert, "sent": alerts_mod.deliver(alert), "channels": alerts_mod.channels()}


# website (must be mounted last so it does not shadow /api)
app.mount("/", StaticFiles(directory=config.WEB_DIR, html=True), name="web")
