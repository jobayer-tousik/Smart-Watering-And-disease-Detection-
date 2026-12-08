"""Counts AI requests against the free-tier budget, so the website can show how many are left.

Google measures the free tier per project and per model, per minute and per day; the daily count resets at midnight
US Pacific time. Fixed numbers are no longer published (see https://aistudio.google.com/rate-limit for yours), so the
limits come from AI_DAILY_LIMIT / AI_MINUTE_LIMIT in .env, and the server learns the real values from the error Google
sends when a limit is hit.
"""
import datetime as dt
import re
import time
from typing import Any, Optional

from . import config
from .db import DB


def pacific_offset_hours(utc: dt.datetime) -> int:
    """US Pacific time is UTC-7 during daylight saving (2nd Sunday of March to 1st Sunday of November), else UTC-8."""
    y = utc.year

    def nth_sunday(month: int, n: int) -> dt.datetime:
        first = dt.datetime(y, month, 1)
        first_sunday = first + dt.timedelta(days=(6 - first.weekday()) % 7)
        return first_sunday + dt.timedelta(weeks=n - 1)

    start = nth_sunday(3, 2).replace(hour=10)   # 2:00 PST
    end = nth_sunday(11, 1).replace(hour=9)     # 2:00 PDT
    return -7 if start <= utc.replace(tzinfo=None) < end else -8


def day_window(now: float) -> tuple[float, float]:
    """(start, end) of the current free-tier day as unix times: midnight to midnight US Pacific."""
    utc = dt.datetime.fromtimestamp(now, dt.timezone.utc).replace(tzinfo=None)
    off = pacific_offset_hours(utc)
    local = utc + dt.timedelta(hours=off)
    midnight = local.replace(hour=0, minute=0, second=0, microsecond=0)
    start = (midnight - dt.timedelta(hours=off)).replace(tzinfo=dt.timezone.utc).timestamp()
    return start, start + 86400


_LIMIT_RE = re.compile(r"limit:\s*(\d+),\s*model:\s*([\w.\-/]+),\s*description:\s*Generate content requests per (minute|day)", re.I)


class AIUsage:
    def __init__(self, db: DB) -> None:
        self.db = db

    def _learned(self, model: str, which: str) -> Optional[int]:
        v = self.db.kv_get(f"limit_{which}:{model}")
        return int(v) if v and v.isdigit() else None

    def status(self, model: str) -> dict[str, Any]:
        now = time.time()
        start, end = day_window(now)
        used, photos = self.db.usage_count(model, start)
        used_min, _ = self.db.usage_count(model, now - 60)
        day_limit = self._learned(model, "day")
        min_limit = self._learned(model, "minute")
        learned = day_limit is not None or min_limit is not None
        day_limit = day_limit if day_limit is not None else config.AI_DAILY_LIMIT
        min_limit = min_limit if min_limit is not None else config.AI_MINUTE_LIMIT
        return {
            "model": model,
            "day_limit": day_limit, "day_used": used, "day_left": max(0, day_limit - used),
            "photos_today": photos,
            "minute_limit": min_limit, "minute_used": used_min, "minute_left": max(0, min_limit - used_min),
            "resets_in_s": int(end - now), "resets_at": int(end),
            "learned": learned,
        }

    def blocked(self, model: str) -> Optional[str]:
        """A message when the budget of `model` is used up (so no request is wasted), else None."""
        s = self.status(model)
        if s["day_left"] <= 0:
            h, m = divmod(s["resets_in_s"] // 60, 60)
            return (f"The free AI budget for today is used up ({s['day_used']} of {s['day_limit']} requests). "
                    f"It resets in {h} h {m} min. You can raise AI_DAILY_LIMIT in .env if your Google project allows more.")
        if s["minute_left"] <= 0:
            return f"Too many AI requests in the last minute ({s['minute_used']} of {s['minute_limit']}) - wait a minute."
        return None

    def record(self, kind: str, model: str, images: int = 0) -> None:
        self.db.usage_add(kind, model, images)

    def learn(self, model: str, error_text: str) -> None:
        """Reads 'limit: 20, model: X, description: ... requests per day' out of a 429 answer and remembers the number."""
        for limit, mdl, per in _LIMIT_RE.findall(error_text or ""):
            key = f"limit_{'day' if per.lower() == 'day' else 'minute'}:{mdl}"
            self.db.kv_set(key, limit)
