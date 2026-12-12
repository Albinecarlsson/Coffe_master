from __future__ import annotations

import json
import time

import pytest
from fastapi.testclient import TestClient

from espresso_mod import api as api_module
from espresso_mod.config import settings
from espresso_mod.domain.models import CalibrationUpdate, CalibrationValues
from espresso_mod.domain.pressure import PressureTransducer
from espresso_mod.hal.pressure_ads1115 import Ads1115Pressure
from espresso_mod.hal.sim import SimGrinder, SimPlant
from espresso_mod.main import app
from espresso_mod.services.calibration import CalibrationStore
from espresso_mod.services.runtime import Runtime


class FakeI2C:
    def __init__(self, adc_volts: float = 1.25, pga_volts: float = 4.096) -> None:
        self.adc_volts = adc_volts
        self.pga_volts = pga_volts

    def write_i2c_block_data(self, address: int, register: int, data: list[int]) -> None:
        return None

    def read_i2c_block_data(self, address: int, register: int, length: int) -> list[int]:
        raw = int(round(self.adc_volts * 32768.0 / self.pga_volts))
        return list(raw.to_bytes(2, "big", signed=True))


def _wait_until(predicate, timeout: float = 2.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.005)
    return predicate()


# ---- CalibrationStore ----


def test_store_persists_overrides_across_restarts_and_resets(tmp_path):
    path = tmp_path / "cal" / "calibration.json"
    defaults = CalibrationValues()

    store = CalibrationStore(path, defaults)
    assert store.state().overridden == []
    assert not path.exists()

    updated = store.update(CalibrationUpdate(pid_kp=0.25, brew_flow_ml_s=1.45))
    assert updated.values.pid_kp == pytest.approx(0.25)
    assert updated.values.brew_flow_ml_s == pytest.approx(1.45)
    assert updated.overridden == ["brew_flow_ml_s", "pid_kp"]
    assert path.exists()

    # Reload into a fresh store instance (simulating process restart).
    reloaded = CalibrationStore(path, defaults)
    assert reloaded.values().pid_kp == pytest.approx(0.25)
    assert reloaded.values().brew_flow_ml_s == pytest.approx(1.45)
    assert reloaded.state().overridden == ["brew_flow_ml_s", "pid_kp"]

    # Setting values back to defaults removes overrides and cleans up the file.
    back = reloaded.update(
        CalibrationUpdate(pid_kp=defaults.pid_kp, brew_flow_ml_s=defaults.brew_flow_ml_s)
    )
    assert back.overridden == []
    assert not path.exists()

    # Reset deletes persisted overrides.
    reloaded.update(CalibrationUpdate(grind_rate_g_s=1.8))
    assert path.exists()
    reset = reloaded.reset()
    assert reset.overridden == []
    assert reset.values == defaults
    assert not path.exists()
    # Calling reset when already clean is a safe no-op.
    assert reloaded.reset().overridden == []


def test_store_rejects_invalid_voltage_span_without_mutating(tmp_path):
    path = tmp_path / "calibration.json"
    store = CalibrationStore(path, CalibrationValues())

    with pytest.raises(ValueError, match="at least 0.1 V"):
        store.update(CalibrationUpdate(pressure_volts_min=4.45, pressure_volts_max=4.5))

    assert store.state().overridden == []
    assert not path.exists()


@pytest.mark.parametrize(
    "payload",
    [
        "{not valid json",
        json.dumps([1, 2, 3]),
        json.dumps({"unknown_key": 123, "pid_kp": True}),
        json.dumps({"pid_kp": 999.0}),
        json.dumps({"pressure_volts_min": 4.5, "pressure_volts_max": 4.5}),
    ],
)
def test_store_falls_back_gracefully_on_corrupt_or_out_of_bounds_file(tmp_path, payload):
    path = tmp_path / "calibration.json"
    path.write_text(payload, encoding="utf-8")

    defaults = CalibrationValues()
    store = CalibrationStore(path, defaults)

    assert store.values() == defaults
    assert store.state().overridden == []


# ---- ADS1115 volts readout & live span update ----


def test_ads1115_reports_volts_and_updates_span_live(fake_clock):
    bus = FakeI2C(adc_volts=1.25)  # 2.50 V sender after 2:1 divider
    sensor = Ads1115Pressure(
        bus,
        transducer=PressureTransducer(bar_max=16.0, volts_min=0.5, volts_max=4.5, divider=2.0),
        clock=fake_clock,
    )
    fake_clock.sleep(0.1)

    reading = sensor.read_pressure()
    assert reading.ok is True
    assert reading.bar == pytest.approx(8.0, abs=0.05)
    assert reading.volts == pytest.approx(2.5, abs=0.01)
    assert reading.adc_volts == pytest.approx(1.25, abs=0.01)

    # Shift zero point from 0.5 V to 1.5 V live: 2.5 V is now 1/3 of 1.5..4.5 -> ~5.33 bar.
    sensor.set_voltage_span(1.5, 4.5)
    updated = sensor.read_pressure()
    assert updated.ok is True
    assert updated.bar == pytest.approx(16.0 / 3.0, abs=0.05)


# ---- HTTP API & Runtime integration ----


@pytest.fixture
def runtime(monkeypatch, fake_clock):
    rt = Runtime(clock=fake_clock)
    monkeypatch.setattr(api_module, "_runtime", rt)
    yield rt
    rt.stop()


@pytest.fixture
def client(runtime):
    return TestClient(app)


def test_calibration_get_patch_persist_and_reset(client, runtime, fake_clock, monkeypatch):
    initial = client.get("/calibration")
    assert initial.status_code == 200
    body = initial.json()
    assert body["overridden"] == []
    assert body["values"]["pid_kp"] == pytest.approx(0.08)

    # State reports live simulated sender volts and raw ADC volts alongside bar.
    state = client.get("/state").json()
    assert state["pressure_ok"] is True
    assert state["pressure_volts"] == pytest.approx(0.5, abs=0.05)
    assert state["pressure_adc_volts"] == pytest.approx(0.25, abs=0.03)

    # Patch PID gains, dosing rates, preinfusion target and pressure span live.
    patched = client.patch(
        "/calibration",
        json={
            "pid_kp": 0.3,
            "pid_ki": 0.05,
            "pid_kd": 0.02,
            "brew_flow_ml_s": 1.35,
            "grind_rate_g_s": 1.85,
            "preinfusion_target_bar": 3.0,
            "pressure_volts_min": 0.6,
            "pressure_volts_max": 4.6,
        },
    )
    assert patched.status_code == 200
    pbody = patched.json()
    assert pbody["values"]["pid_kp"] == pytest.approx(0.3)
    assert pbody["values"]["brew_flow_ml_s"] == pytest.approx(1.35)
    assert len(pbody["overridden"]) == 8

    # Live services received the updates immediately without restart.
    assert runtime.control.pid.kp == pytest.approx(0.3)
    assert runtime.control.pid.ki == pytest.approx(0.05)
    assert runtime.control.pid.kd == pytest.approx(0.02)
    assert runtime.doser.brew_flow_ml_s == pytest.approx(1.35)
    assert runtime.grinder is not None
    assert runtime.grinder.grind_rate_g_s == pytest.approx(1.85)
    assert client.get("/drinks").json()["brew_flow_ml_s"] == pytest.approx(1.35)
    assert client.get("/grinder/presets").json()["grind_rate_g_s"] == pytest.approx(1.85)

    # A newly created Runtime picks up the persisted overrides automatically at startup.
    restarted = Runtime(clock=fake_clock)
    try:
        assert restarted.control.pid.kp == pytest.approx(0.3)
        assert restarted.doser.brew_flow_ml_s == pytest.approx(1.35)
        assert restarted.grinder is not None
        assert restarted.grinder.grind_rate_g_s == pytest.approx(1.85)
    finally:
        restarted.stop()

    # Reset restores .env defaults live.
    reset = client.post("/calibration/reset")
    assert reset.status_code == 200
    assert reset.json()["overridden"] == []
    assert runtime.control.pid.kp == pytest.approx(0.08)
    assert runtime.doser.brew_flow_ml_s == pytest.approx(settings.brew_flow_ml_s)


def test_calibration_patch_rejects_out_of_bounds_and_bad_span(client):
    assert client.patch("/calibration", json={"pid_kp": -1.0}).status_code == 422
    assert client.patch("/calibration", json={"pid_kp": 99.0}).status_code == 422
    assert client.patch("/calibration", json={"brew_flow_ml_s": 0.0}).status_code == 422
    assert client.patch("/calibration", json={"grind_rate_g_s": 50.0}).status_code == 422
    assert client.patch("/calibration", json={"preinfusion_target_bar": 25.0}).status_code == 422

    bad_span = client.patch(
        "/calibration", json={"pressure_volts_min": 4.45, "pressure_volts_max": 4.5}
    )
    assert bad_span.status_code == 422
    assert "0.1 V" in bad_span.json()["detail"]


def test_timed_flow_calibration_runs_cleanly_and_skips_history(client, runtime):
    started = client.post("/calibration/flow-test", json={"seconds": 5.0})
    assert started.status_code == 200
    assert started.json() == {"ok": True, "pouring": "calibration", "target_s": 5.0}

    assert _wait_until(lambda: runtime.doser.status().state == "done")
    # Calibration flush must not clutter recent drink history.
    assert client.get("/history").json()["entries"] == []

    # Respects low-water safety interlock.
    assert isinstance(runtime.tank, SimPlant)
    runtime.tank.has_water = False
    assert client.post("/calibration/flow-test", json={"seconds": 5.0}).status_code == 409


def test_timed_flow_calibration_conflicts_when_shot_or_pour_active(monkeypatch):
    rt = Runtime()
    monkeypatch.setattr(api_module, "_runtime", rt)
    try:
        c = TestClient(app)
        assert c.post("/shot/start/classic_espresso").status_code == 200
        assert c.post("/calibration/flow-test", json={"seconds": 5.0}).status_code == 409
        c.post("/shot/cancel")
        assert _wait_until(lambda: rt.shots.status().state != "running")

        assert c.post("/calibration/flow-test", json={"seconds": 10.0}).status_code == 200
        assert c.post("/calibration/flow-test", json={"seconds": 5.0}).status_code == 409
        c.post("/drinks/cancel")
    finally:
        rt.stop()


def test_timed_grind_calibration_respects_hopper_limits_and_disabled_state(
    client, runtime, monkeypatch
):
    started = client.post("/calibration/grind-test", json={"seconds": 4.0})
    assert started.status_code == 200
    assert started.json() == {"ok": True, "grinding": "calibration", "target_s": 4.0}
    assert _wait_until(lambda: runtime.grinder is not None and runtime.grinder.status().state == "done")

    # Exceeding grinder_max_s returns 422.
    assert client.post("/calibration/grind-test", json={"seconds": 45.0}).status_code == 422

    # Empty hopper refuses until forced.
    assert isinstance(runtime.hopper, SimGrinder)
    runtime.hopper.has_beans = False
    assert client.post("/calibration/grind-test", json={"seconds": 4.0}).status_code == 409
    assert (
        client.post("/calibration/grind-test", params={"force": True}, json={"seconds": 4.0}).status_code
        == 200
    )
    assert _wait_until(lambda: runtime.grinder is not None and runtime.grinder.status().state == "done")

    # Disabled grinder returns 503.
    monkeypatch.setattr(runtime, "grinder", None)
    assert client.post("/calibration/grind-test", json={"seconds": 4.0}).status_code == 503


def test_timed_grind_calibration_conflicts_while_grinding(monkeypatch):
    rt = Runtime()
    monkeypatch.setattr(api_module, "_runtime", rt)
    try:
        c = TestClient(app)
        assert c.post("/calibration/grind-test", json={"seconds": 10.0}).status_code == 200
        assert c.post("/calibration/grind-test", json={"seconds": 5.0}).status_code == 409
        c.post("/grinder/cancel")
    finally:
        rt.stop()


def test_service_rate_and_duration_validation(runtime):
    with pytest.raises(ValueError, match="brew_flow_ml_s"):
        runtime.doser.set_brew_flow_ml_s(0.0)
    with pytest.raises(ValueError, match="duration_s"):
        runtime.doser.start_timed(0.0)
    assert runtime.grinder is not None
    with pytest.raises(ValueError, match="grind_rate_g_s"):
        runtime.grinder.set_grind_rate_g_s(-1.0)
    with pytest.raises(ValueError, match="duration_s"):
        runtime.grinder.start_timed(0.0)
