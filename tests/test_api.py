"""API tests against the simulator (python -m pytest)."""
import io
import time

from PIL import Image

from server import config


def png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), (40, 140, 60)).save(buf, "PNG")
    return buf.getvalue()


def wait_for(fn, timeout=10.0, step=0.2):
    end = time.time() + timeout
    while time.time() < end:
        v = fn()
        if v:
            return v
        time.sleep(step)
    raise AssertionError("condition not met in time")


def test_uses_temp_data_folder():
    assert config.MOCK is True
    assert "plantrail-test-" in str(config.DB_PATH)


def test_status_has_device_and_alert_counts(client):
    st = wait_for(lambda: (r := client.get("/api/status").json())["online"] and r)
    assert st["mock"] is True
    assert len(st["device"]["pots"]) == 3
    assert {"unread", "last_id"} <= set(st["alerts"])
    assert st["sample_ts"] and st["ai"]["demo"] is True


def test_unknown_action_is_404(client):
    assert client.post("/api/device/fly").status_code == 404


def test_bad_pot_is_rejected(client):
    r = client.post("/api/device/goto", json={"pot": 9})
    assert r.status_code == 400


def test_water_command_is_queued_and_logged(client):
    client.post("/api/device/stop")
    r = client.post("/api/device/water", json={"pot": 2, "secs": 1, "force": 1})
    assert r.status_code == 200 and r.json()["ok"]
    # the simulator drives there and waters; the poller copies its events into the history
    ev = wait_for(lambda: [e for e in client.get("/api/history/events?limit=100").json()["events"]
                           if e["type"] == "water" and e.get("pot") == 2], timeout=40)
    assert ev


def test_history_summary_shape(client):
    s = client.get("/api/history/summary?days=7").json()
    assert len(s["days"]) == 7
    assert all(len(d["pots"]) == 3 for d in s["days"])
    assert s["ml_per_sec"] == 2
    today = s["days"][-1]["pots"]
    if today[1]["count"]:                       # watered in the test above
        assert today[1]["ml"] == today[1]["secs"] * 2
    assert isinstance(s["timeline"], list)


def test_history_summary_clamps_days(client):
    assert len(client.get("/api/history/summary?days=999").json()["days"]) == 60
    assert len(client.get("/api/history/summary?days=0").json()["days"]) == 1


def test_moisture_series(client):
    r = client.get("/api/history/moisture?hours=6")
    assert r.status_code == 200 and isinstance(r.json()["points"], list)


def test_upload_diagnosis_and_scan_lookup(client):
    r = client.post("/api/diagnose", data={"pot": "1", "note": "yellow spots", "lang": "en"},
                    files={"file": ("leaf.png", png_bytes(), "image/png")})
    assert r.status_code == 200, r.text
    scan = r.json()
    assert scan["id"] and scan["result"]["health_status"] in ("healthy", "stressed", "diseased", "unknown")
    one = client.get(f"/api/scans/{scan['id']}")
    assert one.status_code == 200 and one.json()["id"] == scan["id"]
    assert client.get(f"/api/scans/{scan['id']}/image").headers["content-type"].startswith("image/")
    assert any(s["id"] == scan["id"] for s in client.get("/api/scans").json()["scans"])
    # it is on the health timeline
    assert any(t["id"] == scan["id"] for t in client.get("/api/history/summary").json()["timeline"])


def test_upload_rejects_non_images(client):
    r = client.post("/api/diagnose", files={"file": ("notes.txt", b"hello", "text/plain")})
    assert r.status_code == 415


def test_missing_scan_is_404(client):
    assert client.get("/api/scans/999999").status_code == 404


def test_alerts_flow(client):
    r = client.post("/api/alerts/test").json()
    assert r["ok"] and r["channels"] == {"telegram": False, "email": False} and r["sent"] == {}
    a = client.get("/api/alerts").json()
    assert a["unread"] >= 1 and a["alerts"][0]["title"] == "Test alert"
    assert client.get("/api/status").json()["alerts"]["last_id"] == a["last_id"]
    client.post("/api/alerts/read", json={"upto": a["last_id"]})
    assert client.get("/api/alerts").json()["unread"] == 0
    client.delete("/api/alerts")
    assert client.get("/api/alerts").json()["alerts"] == []


def test_website_and_app_files_are_served(client):
    home = client.get("/")
    assert home.status_code == 200 and "PlantRail" in home.text
    assert 'src="i18n.js"' in home.text
    m = client.get("/manifest.webmanifest")
    assert m.status_code == 200 and m.headers["content-type"].startswith("application/manifest+json")
    assert m.json()["start_url"]
    for path in ("/sw.js", "/i18n.js", "/app.js", "/style.css", "/assets/icon-192.png", "/assets/icon-512.png"):
        assert client.get(path).status_code == 200, path
