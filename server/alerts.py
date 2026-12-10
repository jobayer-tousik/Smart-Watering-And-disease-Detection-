"""Alerts: a pot that stays dry, a failed watering, a disease found by the AI, the controller going offline.

Every alert is stored in the database: the website shows them under the bell and raises a browser notification.
When TELEGRAM_* or SMTP_* / ALERT_EMAIL_TO are set in .env, the alert is also sent there (in a background thread,
so a slow mail server never holds up the poller)."""
import logging
import smtplib
import threading
import time
from email.message import EmailMessage
from typing import Any, Optional

import requests

from . import config

log = logging.getLogger("plantrail.alerts")


def channels() -> dict[str, bool]:
    return {
        "telegram": bool(config.TELEGRAM_BOT_TOKEN and config.TELEGRAM_CHAT_ID),
        "email": bool(config.SMTP_HOST and config.ALERT_EMAIL_TO),
    }


def _send_telegram(text: str) -> None:
    r = requests.post(f"https://api.telegram.org/bot{config.TELEGRAM_BOT_TOKEN}/sendMessage",
                      json={"chat_id": config.TELEGRAM_CHAT_ID, "text": text}, timeout=10)
    if not r.ok:
        raise RuntimeError(f"Telegram answered {r.status_code}: {r.text[:200]}")


def _send_email(subject: str, text: str) -> None:
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = config.ALERT_EMAIL_FROM or config.ALERT_EMAIL_TO
    msg["To"] = config.ALERT_EMAIL_TO
    msg.set_content(text)
    with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=15) as s:
        s.starttls()
        if config.SMTP_USER:
            s.login(config.SMTP_USER, config.SMTP_PASSWORD)
        s.send_message(msg)


def deliver(alert: dict[str, Any]) -> dict[str, str]:
    """Send one alert to every configured channel. Returns {channel: "sent" | error text}."""
    text = f"PlantRail: {alert['title']}\n{alert['body']}".strip()
    out: dict[str, str] = {}
    ch = channels()
    if ch["telegram"]:
        try:
            _send_telegram(text)
            out["telegram"] = "sent"
        except Exception as e:  # noqa: BLE001 - a failed message must never break the server
            out["telegram"] = str(e)
            log.warning("Telegram alert failed: %s", e)
    if ch["email"]:
        try:
            _send_email("PlantRail: " + alert["title"], text)
            out["email"] = "sent"
        except Exception as e:  # noqa: BLE001
            out["email"] = str(e)
            log.warning("E-mail alert failed: %s", e)
    return out


class Alerts:
    """Turns status snapshots, controller events and scan results into alerts, without repeating itself."""

    REPEAT_S = 30 * 60   # the same alert (same key) is not raised again within this time

    def __init__(self, db: Any) -> None:
        self.db = db
        self.dry_since: dict[int, float] = {}    # pot -> when it went below its threshold
        self.dry_alerted: set[int] = set()
        self.recent: dict[str, float] = {}       # key -> last time raised
        self.was_online: Optional[bool] = None

    def raise_alert(self, kind: str, title: str, body: str, pot: int = 0, key: str = "",
                    send: bool = True) -> Optional[dict[str, Any]]:
        now = time.time()
        key = key or f"{kind}:{pot}:{title}"
        if now - self.recent.get(key, 0) < self.REPEAT_S:
            return None
        self.recent[key] = now
        alert = self.db.add_alert(kind, pot, title, body)
        log.info("alert: %s - %s", title, body)
        if send and any(channels().values()):
            threading.Thread(target=deliver, args=(alert,), daemon=True, name="alert-send").start()
        return alert

    # ---- called by the poller with every status reading ----
    def check_status(self, st: Optional[dict[str, Any]], online: bool) -> None:
        if self.was_online and not online:
            self.raise_alert("offline", "Controller offline",
                             "The website cannot reach the ESP32 controller. Check its power and Wi-Fi.", key="offline")
        if online and self.was_online is False:
            self.recent.pop("offline", None)     # a new outage may alert again
        self.was_online = online
        if not online or not st:
            return
        now = time.time()
        auto = bool(st.get("auto")) and bool(st.get("calibrated"))
        grace = config.ALERT_DRY_MINUTES * 60 if auto else 0
        for p in st.get("pots", []):
            pid = int(p.get("id", 0))
            dry = p.get("enabled") and p.get("sensor_ok") and p.get("moisture", 100) <= p.get("threshold", 0)
            if dry:
                self.dry_since.setdefault(pid, now)
                if pid not in self.dry_alerted and now - self.dry_since[pid] >= grace:
                    self.dry_alerted.add(pid)
                    still = " and Auto watering has not fixed it" if auto else ""
                    self.raise_alert("dry", f"Pot {pid} is dry",
                                     f"Soil moisture is {p.get('moisture')}% (waters below {p.get('threshold')}%){still}.",
                                     pid, key=f"dry:{pid}")
            elif p.get("moisture", 0) > p.get("threshold", 0) + 5:   # a little margin so it does not flap
                self.dry_since.pop(pid, None)
                if pid in self.dry_alerted:
                    self.dry_alerted.discard(pid)
                    self.recent.pop(f"dry:{pid}", None)

    # ---- called for each new controller event ----
    def on_event(self, e: dict[str, Any]) -> None:
        if e.get("type") == "error":
            msg = e.get("msg") or "The controller reported an error."
            self.raise_alert("error", "Watering or movement failed", msg, int(e.get("pot") or 0), key="error:" + msg)

    # ---- called after every diagnosis ----
    def on_scan(self, scan: dict[str, Any]) -> None:
        r = scan.get("result") or {}
        if r.get("health_status") != "diseased":
            return
        pot = int(scan.get("pot") or 0)
        names = ", ".join(i.get("name", "") for i in r.get("issues") or [] if i.get("name")) or "a disease"
        where = f"Pot {pot}" if pot else "The scanned plant"
        plant = r.get("plant_common_name") or "plant"
        self.raise_alert("disease", f"Disease found: {names}", f"{where} ({plant}): {r.get('summary', '')}".strip(),
                         pot, key=f"disease:{scan.get('id')}")
