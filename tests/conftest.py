"""Test setup: the server runs with the simulated hardware, demo AI and a throw-away data folder.

The environment is set before the server package is imported: config reads it once, and values already set here
win over a developer's .env file (python-dotenv never overrides), so the tests never touch real data or send alerts."""
import os
import tempfile

_TMP = tempfile.mkdtemp(prefix="plantrail-test-")
os.environ.update({
    "MOCK_DEVICE": "1",
    "DATA_DIR": _TMP,
    "AI_PROVIDER": "demo",
    "GEMINI_API_KEY": "", "GOOGLE_API_KEY": "", "ANTHROPIC_API_KEY": "",
    "AUTO_SCAN_HOURS": "0",
    "TELEGRAM_BOT_TOKEN": "", "TELEGRAM_CHAT_ID": "",
    "SMTP_HOST": "", "ALERT_EMAIL_TO": "",
    "PUMP_ML_PER_SEC": "2",
})

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from server.app import app  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:   # "with" runs the startup code (the poller thread)
        yield c
