"""Server settings, read from environment variables / the .env file in the repo root."""
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")


def env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


ESP32_URL = env("ESP32_URL", "http://plantrail.local").rstrip("/")
ESP32_API_KEY = env("ESP32_API_KEY")
CAM_URL = env("CAM_URL", "http://plantcam.local").rstrip("/")
CAM_STREAM_URL = env("CAM_STREAM_URL", "http://plantcam.local:81/stream")

# AI provider: auto = Gemini (free tier) if GEMINI_API_KEY is set, else Claude if ANTHROPIC_API_KEY is set, else demo
AI_PROVIDER = env("AI_PROVIDER", "auto").lower()
GEMINI_API_KEY = env("GEMINI_API_KEY") or env("GOOGLE_API_KEY")
GEMINI_MODEL = env("GEMINI_MODEL")  # empty = pick the newest "flash" model the key can use
ANTHROPIC_API_KEY = env("ANTHROPIC_API_KEY")
CLAUDE_MODEL = env("CLAUDE_MODEL", "claude-opus-5-5")
# Free-tier budget shown on the website. Google no longer publishes fixed numbers: see https://aistudio.google.com/rate-limit
# for your project. The server also learns the real limit from the error Google sends when it is reached.
AI_DAILY_LIMIT = int(env("AI_DAILY_LIMIT", "20") or 20)      # AI requests per day (a scan, a question or a voice clip = 1)
AI_MINUTE_LIMIT = int(env("AI_MINUTE_LIMIT", "5") or 5)      # AI requests per minute
AI_LANG = "en" if env("AI_LANGUAGE", "bn").lower() in ("en", "english") else "bn"  # default answer language
AUTO_SCAN_HOURS = float(env("AUTO_SCAN_HOURS", "0") or 0)

HOST = env("HOST", "0.0.0.0")
PORT = int(env("PORT", "8000") or 8000)
MOCK = env("MOCK_DEVICE", "0") == "1"

WEB_DIR = ROOT / "web"
DATA_DIR = Path(env("DATA_DIR")) if env("DATA_DIR") else ROOT / "data"   # the tests point this at a temp folder
# the simulator keeps its own history, so demo data never mixes with real readings
SCANS_DIR = DATA_DIR / ("scans_demo" if MOCK else "scans")
DB_PATH = DATA_DIR / ("demo.db" if MOCK else "plantrail.db")

# Water use: pump flow in millilitres per second (measure it: run "Pump 5 s" into a measuring cup, divide by 5).
# 0 = unknown, the website then shows pump seconds only.
PUMP_ML_PER_SEC = float(env("PUMP_ML_PER_SEC", "0") or 0)

# Alerts (dry pot, failed watering, disease found, controller offline). Always shown on the website;
# also sent to Telegram and/or e-mail when these are filled in.
ALERT_DRY_MINUTES = float(env("ALERT_DRY_MINUTES", "30") or 30)  # with Auto watering on: alert if still dry after this
TELEGRAM_BOT_TOKEN = env("TELEGRAM_BOT_TOKEN")
TELEGRAM_CHAT_ID = env("TELEGRAM_CHAT_ID")
SMTP_HOST = env("SMTP_HOST")
SMTP_PORT = int(env("SMTP_PORT", "587") or 587)
SMTP_USER = env("SMTP_USER")
SMTP_PASSWORD = env("SMTP_PASSWORD")
ALERT_EMAIL_FROM = env("ALERT_EMAIL_FROM") or SMTP_USER
ALERT_EMAIL_TO = env("ALERT_EMAIL_TO")

MAX_IMAGE_BYTES = 5 * 1024 * 1024  # Claude's per-image limit
