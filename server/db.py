"""Tiny SQLite store for moisture history, device events and diagnosis scans."""
import json
import sqlite3
import threading
import time
from typing import Any, Optional

from . import config


class DB:
    def __init__(self) -> None:
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        config.SCANS_DIR.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(config.DB_PATH, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.lock = threading.Lock()
        with self.lock:
            self.conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS moisture (ts INTEGER NOT NULL, p1 INTEGER, p2 INTEGER, p3 INTEGER);
                CREATE INDEX IF NOT EXISTS moisture_ts ON moisture(ts);
                CREATE TABLE IF NOT EXISTS events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, type TEXT, pot INTEGER,
                    secs INTEGER, moisture INTEGER, msg TEXT);
                CREATE TABLE IF NOT EXISTS scans (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, source TEXT, pot INTEGER,
                    image TEXT, mime TEXT, result TEXT, health TEXT, plant TEXT, demo INTEGER);
                CREATE TABLE IF NOT EXISTS ai_usage (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT, model TEXT, images INTEGER);
                CREATE INDEX IF NOT EXISTS ai_usage_ts ON ai_usage(ts);
                CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
                CREATE TABLE IF NOT EXISTS alerts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT, pot INTEGER,
                    title TEXT, body TEXT, read INTEGER NOT NULL DEFAULT 0);
                CREATE INDEX IF NOT EXISTS events_ts ON events(ts);
                """
            )
            cols = [r["name"] for r in self.conn.execute("PRAGMA table_info(scans)")]
            if "meta" not in cols:  # photos of a sweep scan, the grower's note, language
                self.conn.execute("ALTER TABLE scans ADD COLUMN meta TEXT")
            self.conn.commit()

    # ---- moisture ----
    def log_moisture(self, values: list[int]) -> None:
        v = (list(values) + [None, None, None])[:3]
        with self.lock, self.conn:
            self.conn.execute("INSERT INTO moisture VALUES (?,?,?,?)", (int(time.time()), *v))

    def moisture_series(self, hours: float, max_points: int = 400) -> list[dict[str, Any]]:
        since = int(time.time() - hours * 3600)
        with self.lock:
            rows = self.conn.execute(
                "SELECT ts,p1,p2,p3 FROM moisture WHERE ts>=? ORDER BY ts", (since,)
            ).fetchall()
        step = max(1, -(-len(rows) // max_points))
        return [{"ts": r["ts"], "p": [r["p1"], r["p2"], r["p3"]]} for r in rows[::step]]

    # ---- events ----
    def add_event(self, ts: int, type_: str, pot: int, secs: int, moisture: int, msg: str) -> None:
        with self.lock, self.conn:
            self.conn.execute(
                "INSERT INTO events (ts,type,pot,secs,moisture,msg) VALUES (?,?,?,?,?,?)",
                (ts, type_, pot, secs, moisture, msg),
            )

    def list_events(self, limit: int = 50, since: int = 0) -> list[dict[str, Any]]:
        with self.lock:
            rows = self.conn.execute("SELECT * FROM events WHERE ts>=? ORDER BY id DESC LIMIT ?",
                                     (since, limit)).fetchall()
        return [dict(r) for r in rows]

    def water_events(self, since: int) -> list[dict[str, Any]]:
        """Finished waterings (pot, pump seconds) since a time: the basis of the water-use chart."""
        with self.lock:
            rows = self.conn.execute("SELECT ts,pot,secs FROM events WHERE type='water' AND ts>=? ORDER BY ts",
                                     (since,)).fetchall()
        return [dict(r) for r in rows]

    def scan_timeline(self, since: int) -> list[dict[str, Any]]:
        """Light list of scans (no result text) for the plant health timeline."""
        with self.lock:
            rows = self.conn.execute("SELECT id,ts,pot,health,plant,demo FROM scans WHERE ts>=? ORDER BY ts",
                                     (since,)).fetchall()
        return [dict(r) for r in rows]

    # ---- alerts ----
    def add_alert(self, kind: str, pot: int, title: str, body: str) -> dict[str, Any]:
        with self.lock, self.conn:
            cur = self.conn.execute("INSERT INTO alerts (ts,kind,pot,title,body) VALUES (?,?,?,?,?)",
                                    (int(time.time()), kind, pot, title, body))
            row = self.conn.execute("SELECT * FROM alerts WHERE id=?", (cur.lastrowid,)).fetchone()
        return dict(row)

    def list_alerts(self, limit: int = 30, after: int = 0) -> list[dict[str, Any]]:
        with self.lock:
            rows = self.conn.execute("SELECT * FROM alerts WHERE id>? ORDER BY id DESC LIMIT ?", (after, limit)).fetchall()
        return [dict(r) for r in rows]

    def alert_counts(self) -> tuple[int, int]:
        """(unread alerts, newest alert id)"""
        with self.lock:
            r = self.conn.execute("SELECT COALESCE(SUM(read=0),0) AS u, COALESCE(MAX(id),0) AS m FROM alerts").fetchone()
        return int(r["u"]), int(r["m"])

    def mark_alerts_read(self, upto: Optional[int] = None) -> None:
        with self.lock, self.conn:
            if upto is None:
                self.conn.execute("UPDATE alerts SET read=1")
            else:
                self.conn.execute("UPDATE alerts SET read=1 WHERE id<=?", (upto,))

    def clear_alerts(self) -> int:
        with self.lock, self.conn:
            return self.conn.execute("DELETE FROM alerts").rowcount

    # ---- scans ----
    def add_scan(self, source: str, pot: Optional[int], image: str, mime: str, result: dict, demo: bool,
                 meta: Optional[dict] = None) -> int:
        plant = result.get("plant_common_name", "")
        health = result.get("health_status", "unknown")
        with self.lock, self.conn:
            cur = self.conn.execute(
                "INSERT INTO scans (ts,source,pot,image,mime,result,health,plant,demo,meta) VALUES (?,?,?,?,?,?,?,?,?,?)",
                (int(time.time()), source, pot, image, mime, json.dumps(result, ensure_ascii=False), health, plant,
                 int(demo), json.dumps(meta or {}, ensure_ascii=False)),
            )
            return int(cur.lastrowid)

    @staticmethod
    def scan_meta(r: sqlite3.Row) -> dict[str, Any]:
        return json.loads(r["meta"]) if r["meta"] else {}

    @classmethod
    def _scan_row(cls, r: sqlite3.Row) -> dict[str, Any]:
        meta = cls.scan_meta(r)
        count = len(meta.get("images") or [1])
        return {
            "id": r["id"],
            "ts": r["ts"],
            "source": r["source"],
            "pot": r["pot"],
            "image_url": f"/api/scans/{r['id']}/image",
            "image_urls": [f"/api/scans/{r['id']}/image?i={i}" for i in range(count)],
            "labels": meta.get("labels") or [],
            "note": meta.get("note", ""),
            "lang": meta.get("lang", ""),
            "result": json.loads(r["result"]),
            "demo": bool(r["demo"]),
        }

    def list_scans(self, limit: int = 24) -> list[dict[str, Any]]:
        with self.lock:
            rows = self.conn.execute("SELECT * FROM scans ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
        return [self._scan_row(r) for r in rows]

    def get_scan(self, scan_id: int) -> Optional[sqlite3.Row]:
        with self.lock:
            return self.conn.execute("SELECT * FROM scans WHERE id=?", (scan_id,)).fetchone()

    def scan_dict(self, scan_id: int) -> Optional[dict[str, Any]]:
        row = self.get_scan(scan_id)
        return self._scan_row(row) if row else None

    # ---- delete history ----
    def delete_scan(self, scan_id: int) -> list[str]:
        """Removes one scan. Returns the file names of its photos so the caller can delete them."""
        row = self.get_scan(scan_id)
        if not row:
            return []
        meta = self.scan_meta(row)
        names = list(meta.get("images") or [row["image"]])
        with self.lock, self.conn:
            self.conn.execute("DELETE FROM scans WHERE id=?", (scan_id,))
        return [n for n in names if n]

    def clear_scans(self) -> list[str]:
        with self.lock:
            rows = self.conn.execute("SELECT * FROM scans").fetchall()
        names: list[str] = []
        for r in rows:
            meta = self.scan_meta(r)
            names += list(meta.get("images") or [r["image"]])
        with self.lock, self.conn:
            self.conn.execute("DELETE FROM scans")
        return [n for n in names if n]

    def clear_events(self) -> int:
        with self.lock, self.conn:
            return self.conn.execute("DELETE FROM events").rowcount

    def clear_moisture(self) -> int:
        with self.lock, self.conn:
            return self.conn.execute("DELETE FROM moisture").rowcount

    # ---- AI usage (free-tier request counting) ----
    def usage_add(self, kind: str, model: str, images: int = 0) -> None:
        with self.lock, self.conn:
            self.conn.execute("INSERT INTO ai_usage (ts,kind,model,images) VALUES (?,?,?,?)",
                              (int(time.time()), kind, model, int(images)))

    def usage_count(self, model: str, since: float) -> tuple[int, int]:
        """(requests, photos) sent to `model` since the unix time `since`."""
        with self.lock:
            r = self.conn.execute("SELECT COUNT(*) AS n, COALESCE(SUM(images),0) AS im FROM ai_usage WHERE model=? AND ts>=?",
                                  (model, int(since))).fetchone()
        return int(r["n"]), int(r["im"])

    def kv_get(self, key: str, default: Optional[str] = None) -> Optional[str]:
        with self.lock:
            r = self.conn.execute("SELECT v FROM kv WHERE k=?", (key,)).fetchone()
        return r["v"] if r else default

    def kv_set(self, key: str, value: str) -> None:
        with self.lock, self.conn:
            self.conn.execute("INSERT INTO kv (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (key, value))
