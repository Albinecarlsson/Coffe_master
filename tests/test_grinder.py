from __future__ import annotations

import time

import pytest
from fastapi.testclient import TestClient

from espresso_mod import api as api_module
from espresso_mod.config import settings
from espresso_mod.domain.grinder import GRIND_PRESETS, dose_duration_s
from espresso_mod.hal.base import HopperReading
from espresso_mod.hal.gpio import GpioGrinder, GpioHopperSensor
from espresso_mod.hal.sim import SimGrinder
from espresso_mod.main import app
from espresso_mod.services.grinder import GrinderService
from espresso_mod.services.runtime import Runtime


class FakePin:
    def __init__(self) -> None:
        self.events: list[str] = []
        self.closed = False

    def on(self) -> None:
        self.events.append("on")

    def off(self) -> None:
        self.events.append("off")

    def close(self) -> None:
        self.closed = True

    @property
    def is_on(self) -> bool:
        return bool(self.events) and self.events[-1] == "on"


class FakeInputPin:
    def __init__(self, *, active: bool = True, explode: bool = False) -> None:
        self._active = active
        self._explode = explode
        self.closed = False

    @property
    def is_active(self) -> bool:
        if self._explode:
            raise OSError("gpio read failed")
        return self._active

    def close(self) -> None:
        self.closed = True


class FakeGrinder:
    def __init__(self, *, explode_on_start: bool = False, explode_always: bool = False) -> None:
        self.events: list[str] = []
        self.on = False
        self._explode_on_start = explode_on_start
        self._explode_always = explode_always

    def set_on(self, on: bool) -> None:
        on = bool(on)
        if self._explode_always or (self._explode_on_start and on):
            raise OSError("relay line gone")
        self.on = on
        self.events.append("on" if on else "off")

    def get_on(self) -> bool:
        return self.on


def _wait_until(predicate, timeout: float = 2.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.002)
    return predicate()


# ---- domain ----


def test_presets_cover_single_double_and_purge():
    assert set(GRIND_PRESETS) == {"single", "double", "purge"}
    assert GRIND_PRESETS["single"].grams < GRIND_PRESETS["double"].grams
    assert GRIND_PRESETS["purge"].grams > 0.0


def test_dose_duration_converts_grams_using_calibrated_rate():
    assert dose_duration_s(18.0, 1.5, max_grind_s=30.0) == pytest.approx(12.0)


@pytest.mark.parametrize(
    ("grams", "rate", "cap", "match"),
    [
        (0.0, 1.5, 30.0, "grams"),
        (-2.0, 1.5, 30.0, "grams"),
        (18.0, 0.0, 30.0, "grind_rate_g_s"),
        (18.0, -1.0, 30.0, "grind_rate_g_s"),
        (18.0, 1.5, 0.0, "max_grind_s"),
        (18.0, 1.5, -5.0, "max_grind_s"),
        (60.0, 1.5, 30.0, "exceeds max_grind_s"),
    ],
)
def test_dose_duration_rejects_invalid_or_over_limit_doses(grams, rate, cap, match):
    with pytest.raises(ValueError, match=match):
        dose_duration_s(grams, rate, max_grind_s=cap)


# ---- HAL: GPIO & simulator ----


def test_gpio_grinder_starts_off_switches_and_releases():
    pin = FakePin()
    grinder = GpioGrinder(pin)

    assert not pin.is_on
    assert grinder.get_on() is False

    grinder.set_on(True)
    assert pin.is_on
    assert grinder.get_on() is True

    grinder.close()
    assert not pin.is_on
    assert pin.closed


def test_gpio_hopper_sensor_reports_beans_empty_and_fault():
    pin_full = FakeInputPin(active=True)
    sensor_full = GpioHopperSensor(pin_full)
    assert sensor_full.read_hopper() == HopperReading(has_beans=True, ok=True, fault=None)
    sensor_full.close()
    assert pin_full.closed

    sensor_empty = GpioHopperSensor(FakeInputPin(active=False))
    assert sensor_empty.read_hopper() == HopperReading(has_beans=False, ok=True, fault=None)

    sensor_fault = GpioHopperSensor(FakeInputPin(explode=True))
    reading = sensor_fault.read_hopper()
    assert reading.ok is False
    assert reading.has_beans is False
    assert "OSError" in (reading.fault or "")


def test_sim_grinder_models_motor_and_hopper():
    sim = SimGrinder()
    assert sim.get_on() is False
    assert sim.read_hopper() == HopperReading(has_beans=True, ok=True)

    sim.set_on(True)
    assert sim.get_on() is True
    sim.has_beans = False
    assert sim.read_hopper() == HopperReading(has_beans=False, ok=True)


# ---- GrinderService ----


@pytest.mark.parametrize("rate", [0.0, -1.0])
def test_service_rejects_non_positive_rate(rate):
    with pytest.raises(ValueError, match="grind_rate_g_s"):
        GrinderService(FakeGrinder(), grind_rate_g_s=rate)


@pytest.mark.parametrize("cap", [0.0, -1.0])
def test_service_rejects_non_positive_max_grind(cap):
    with pytest.raises(ValueError, match="max_grind_s"):
        GrinderService(FakeGrinder(), max_grind_s=cap)


def test_service_starts_idle():
    actuator = FakeGrinder()
    service = GrinderService(actuator, grind_rate_g_s=1.5, max_grind_s=20.0)

    status = service.status()
    assert status.state == "idle"
    assert status.preset is None
    assert status.delivered_g == 0.0
    assert service.max_grams() == pytest.approx(30.0)
    assert not actuator.on


def test_service_grinds_preset_and_freezes_elapsed_on_finish(fake_clock):
    actuator = FakeGrinder()
    finished: list[bool] = []
    service = GrinderService(
        actuator,
        grind_rate_g_s=2.0,
        max_grind_s=30.0,
        clock=fake_clock,
        on_finish=lambda: finished.append(True),
    )

    planned = service.start_preset(GRIND_PRESETS["double"])
    assert planned == pytest.approx(9.0)

    assert _wait_until(lambda: service.status().state == "done")
    assert finished == [True]
    status = service.status()
    assert status.preset == "double"
    assert status.target_g == 18.0
    assert status.delivered_g == pytest.approx(18.0)
    assert status.elapsed_s == pytest.approx(9.0, abs=0.05)
    assert status.message == "Ground 18.0 g"
    assert actuator.events == ["on", "off"]
    assert not actuator.on

    # Advancing time later must not drift the completed grind's elapsed readout.
    fake_clock.sleep(100.0)
    assert service.status().elapsed_s == pytest.approx(9.0, abs=0.05)


def test_service_refuses_a_second_grind_while_running():
    service = GrinderService(FakeGrinder(), grind_rate_g_s=0.1, max_grind_s=300.0)
    try:
        service.start(10.0)
        with pytest.raises(RuntimeError, match="already running"):
            service.start(5.0)
    finally:
        service.stop()


def test_service_cancel_stops_the_motor_promptly():
    actuator = FakeGrinder()
    service = GrinderService(actuator, grind_rate_g_s=0.1, max_grind_s=300.0)
    try:
        service.start(10.0)
        assert _wait_until(lambda: service.status().state == "grinding")

        service.cancel()

        assert _wait_until(lambda: service.status().state == "canceled")
        assert service.status().message == "Canceled by user"
        assert service.status().delivered_g < 10.0
        assert not actuator.on
    finally:
        service.stop()


def test_service_actuator_fault_records_error_and_stops_motor():
    actuator = FakeGrinder(explode_on_start=True)
    service = GrinderService(actuator)

    service.start(9.0)

    assert _wait_until(lambda: service.status().state == "error")
    assert "OSError" in (service.status().message or "")
    assert not actuator.on


def test_service_stop_never_raises_even_if_actuator_fails_to_stop():
    actuator = FakeGrinder(explode_always=True)
    service = GrinderService(actuator)

    service.start(9.0)
    assert _wait_until(lambda: service.status().state == "error")
    service.stop()


def test_service_failing_on_finish_callback_does_not_break_cleanup(fake_clock):
    actuator = FakeGrinder()

    def explode() -> None:
        raise RuntimeError("observer failed")

    service = GrinderService(actuator, clock=fake_clock, on_finish=explode)
    service.start(9.0)

    assert _wait_until(lambda: service.status().state == "done")
    assert not actuator.on


def test_service_stop_is_safe_when_idle():
    actuator = FakeGrinder()
    service = GrinderService(actuator)

    service.stop()
    assert service.status().state == "idle"
    assert not actuator.on


# ---- HTTP API ----


@pytest.fixture
def runtime(monkeypatch, fake_clock):
    rt = Runtime(clock=fake_clock)
    monkeypatch.setattr(api_module, "_runtime", rt)
    yield rt
    rt.stop()


@pytest.fixture
def client(runtime):
    return TestClient(app)


def _poll_grind(client: TestClient, states: tuple[str, ...], timeout: float = 2.0) -> dict:
    body = client.get("/grinder/status").json()
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        body = client.get("/grinder/status").json()
        if body["state"] in states:
            return body
        time.sleep(0.01)
    return body


def test_grinder_presets_endpoint_lists_catalogue_and_limits(client):
    response = client.get("/grinder/presets")

    assert response.status_code == 200
    body = response.json()
    assert body["enabled"] is True
    assert {p["key"] for p in body["presets"]} == set(GRIND_PRESETS)
    assert body["grind_rate_g_s"] > 0.0
    assert body["max_grind_s"] > 0.0
    assert body["max_grams"] == pytest.approx(body["grind_rate_g_s"] * body["max_grind_s"])


def test_grinder_status_and_kiosk_status_start_idle_with_hopper_ok(client):
    body = client.get("/grinder/status").json()
    assert body["enabled"] is True
    assert body["state"] == "idle"
    assert body["hopper_ok"] is True
    assert body["hopper_has_beans"] is True
    assert body["hopper_fault"] is None

    kiosk = client.get("/kiosk/status").json()
    assert kiosk["grind"]["enabled"] is True
    assert kiosk["grind"]["state"] == "idle"
    assert kiosk["grind"]["hopper_has_beans"] is True


def test_grinding_a_preset_completes_and_leaves_motor_off(client, runtime):
    started = client.post("/grinder/grind/double")

    assert started.status_code == 200
    body = started.json()
    assert body["ok"] is True
    assert body["grinding"] == "double"
    assert body["target_g"] == 18.0
    assert body["target_s"] > 0.0

    status = _poll_grind(client, ("done", "error", "canceled"))
    assert status["state"] == "done"
    assert status["preset"] == "double"
    assert status["delivered_g"] == pytest.approx(18.0)
    assert runtime.grinder_actuator is not None
    assert runtime.grinder_actuator.get_on() is False


def test_grinding_a_custom_dose_completes(client):
    started = client.post("/grinder/grind", json={"grams": 16.5})

    assert started.status_code == 200
    assert started.json()["grinding"] == "custom"
    assert started.json()["target_g"] == 16.5

    status = _poll_grind(client, ("done", "error"))
    assert status["state"] == "done"
    assert status["delivered_g"] == pytest.approx(16.5)


def test_unknown_preset_returns_404(client):
    response = client.post("/grinder/grind/quadruple")

    assert response.status_code == 404
    assert "quadruple" in response.json()["detail"]


def test_custom_dose_over_safety_ceiling_returns_422(client):
    response = client.post("/grinder/grind", json={"grams": 500.0})

    assert response.status_code == 422
    assert "max_grind_s" in response.json()["detail"]


def test_non_positive_custom_dose_returns_422(client):
    assert client.post("/grinder/grind", json={"grams": 0.0}).status_code == 422
    assert client.post("/grinder/grind", json={"grams": -5.0}).status_code == 422


def test_empty_hopper_refuses_grind_until_forced(client, runtime):
    assert isinstance(runtime.hopper, SimGrinder)
    runtime.hopper.has_beans = False

    refused = client.post("/grinder/grind/single")
    assert refused.status_code == 409
    assert "empty" in refused.json()["detail"].lower()

    forced = client.post("/grinder/grind/single", params={"force": True})
    assert forced.status_code == 200
    assert _poll_grind(client, ("done", "error"))["state"] == "done"


def test_hopper_sensor_fault_refuses_grind_until_forced(client, runtime, monkeypatch):
    monkeypatch.setattr(
        runtime.hopper,
        "read_hopper",
        lambda: HopperReading(has_beans=False, ok=False, fault="wire broken"),
    )

    status = client.get("/grinder/status").json()
    assert status["hopper_ok"] is False
    assert status["hopper_has_beans"] is None
    assert status["hopper_fault"] == "wire broken"

    refused = client.post("/grinder/grind/single")
    assert refused.status_code == 409
    assert "wire broken" in refused.json()["detail"]

    forced = client.post("/grinder/grind/single", params={"force": True})
    assert forced.status_code == 200
    assert _poll_grind(client, ("done", "error"))["state"] == "done"


def test_hopper_sensor_exception_is_reported_as_fault(client, runtime, monkeypatch):
    def boom() -> HopperReading:
        raise RuntimeError("pin read error")

    monkeypatch.setattr(runtime.hopper, "read_hopper", boom)

    status = client.get("/grinder/status").json()
    assert status["hopper_ok"] is False
    assert "RuntimeError" in (status["hopper_fault"] or "")
    assert client.post("/grinder/grind/single").status_code == 409


def test_missing_hopper_sensor_still_allows_grinding(client, runtime, monkeypatch):
    monkeypatch.setattr(runtime, "hopper", None)

    status = client.get("/grinder/status").json()
    assert status["hopper_ok"] is False
    assert status["hopper_has_beans"] is None
    assert status["hopper_fault"] == "No hopper sensor configured"

    started = client.post("/grinder/grind/purge")
    assert started.status_code == 200
    assert _poll_grind(client, ("done", "error"))["state"] == "done"


def test_disabled_grinder_returns_503_and_cancel_is_safe(monkeypatch, fake_clock):
    monkeypatch.setattr(settings, "grinder_enabled", False)
    rt = Runtime(clock=fake_clock)
    monkeypatch.setattr(api_module, "_runtime", rt)
    try:
        client = TestClient(app)
        assert client.get("/grinder/presets").json()["enabled"] is False
        status = client.get("/grinder/status").json()
        assert status["enabled"] is False
        assert status["state"] == "disabled"
        assert client.post("/grinder/grind/single").status_code == 503
        assert client.post("/grinder/grind", json={"grams": 9.0}).status_code == 503
        assert client.post("/grinder/cancel").json() == {"ok": True}
    finally:
        rt.stop()


def test_grind_while_grinding_returns_409_and_cancel_stops_it(monkeypatch):
    rt = Runtime()
    assert rt.grinder is not None
    rt.grinder.grind_rate_g_s = 0.05
    rt.grinder.max_grind_s = 600.0
    monkeypatch.setattr(api_module, "_runtime", rt)
    try:
        client = TestClient(app)
        assert client.post("/grinder/grind/single").status_code == 200
        assert client.post("/grinder/grind/double").status_code == 409
        assert client.post("/grinder/cancel").json() == {"ok": True}
        assert _poll_grind(client, ("canceled", "done"))["state"] == "canceled"
    finally:
        rt.stop()
