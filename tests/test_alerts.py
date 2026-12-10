"""Alert rules, without the web server: a fake database records what would be stored."""
import itertools

import pytest

from server import alerts as alerts_mod
from server import config


class FakeDB:
    def __init__(self):
        self.rows, self.ids = [], itertools.count(1)

    def add_alert(self, kind, pot, title, body):
        row = dict(id=next(self.ids), kind=kind, pot=pot, title=title, body=body)
        self.rows.append(row)
        return row


def status(moist, auto=False, threshold=40):
    return dict(auto=auto, calibrated=True, pots=[
        dict(id=i + 1, moisture=m, threshold=threshold, enabled=True, sensor_ok=True) for i, m in enumerate(moist)])


@pytest.fixture
def al():
    return alerts_mod.Alerts(FakeDB())


def kinds(al):
    return [(r["kind"], r["pot"]) for r in al.db.rows]


def test_dry_pot_alerts_once(al):
    al.check_status(status([20, 60, 60]), True)
    al.check_status(status([20, 60, 60]), True)
    assert kinds(al) == [("dry", 1)]
    assert al.db.rows[0]["title"] == "Pot 1 is dry"


def test_dry_alert_waits_for_auto_watering(al, monkeypatch):
    monkeypatch.setattr(config, "ALERT_DRY_MINUTES", 30)
    al.check_status(status([20, 60, 60], auto=True), True)
    assert kinds(al) == []                       # auto watering gets its chance first
    al.dry_since[1] -= 31 * 60                   # ... 31 minutes later it is still dry
    al.check_status(status([20, 60, 60], auto=True), True)
    assert kinds(al) == [("dry", 1)]


def test_dry_alert_rearms_after_watering(al):
    al.check_status(status([20, 60, 60]), True)
    al.check_status(status([42, 60, 60]), True)  # just above threshold: inside the margin, still armed
    al.check_status(status([20, 60, 60]), True)
    assert kinds(al) == [("dry", 1)]
    al.check_status(status([70, 60, 60]), True)  # really watered
    al.check_status(status([20, 60, 60]), True)
    assert kinds(al) == [("dry", 1), ("dry", 1)]


def test_disabled_or_broken_sensor_never_alerts(al):
    st = status([5, 5, 60])
    st["pots"][0]["enabled"] = False
    st["pots"][1]["sensor_ok"] = False
    al.check_status(st, True)
    assert kinds(al) == []


def test_offline_alert_on_transition_only(al):
    al.check_status(None, False)                 # offline from the start: no alert
    al.check_status(status([60, 60, 60]), True)
    al.check_status(None, False)
    al.check_status(None, False)
    assert kinds(al) == [("offline", 0)]
    al.check_status(status([60, 60, 60]), True)  # back online, then a new outage alerts again
    al.check_status(None, False)
    assert kinds(al) == [("offline", 0), ("offline", 0)]


def test_controller_error_event(al):
    al.on_event(dict(type="water", pot=1))
    al.on_event(dict(type="error", pot=2, msg="Pot 2 not found"))
    al.on_event(dict(type="error", pot=2, msg="Pot 2 not found"))   # repeated within 30 min: once
    assert kinds(al) == [("error", 2)]


def test_disease_scan(al):
    al.on_scan(dict(id=1, pot=1, result=dict(health_status="healthy")))
    al.on_scan(dict(id=2, pot=3, result=dict(health_status="diseased", plant_common_name="Tomato",
                                              summary="Early blight.", issues=[dict(name="Early blight")])))
    assert kinds(al) == [("disease", 3)]
    assert al.db.rows[0]["title"] == "Disease found: Early blight"
    assert al.db.rows[0]["body"].startswith("Pot 3 (Tomato)")


def test_no_channels_means_nothing_sent():
    assert alerts_mod.deliver(dict(title="x", body="y")) == {}
