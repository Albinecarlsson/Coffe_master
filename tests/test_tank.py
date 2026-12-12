from __future__ import annotations

import time

import pytest
from fastapi.testclient import TestClient

from espresso_mod import api as api_module
from espresso_mod.hal.base import TankReading, TempReading
from espresso_mod.hal.gpio import GpioTankSensor
from espresso_mod.hal.sim import SimParams, SimPlant
from espresso_mod.main import app
from espresso_mod.services.control import ControlLoop
from espresso_mod.services.runtime import Runtime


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


class FakeTempSensor:
    def __init__(self, celsius: float = 20.0) -> None:
        self.celsius = celsius

    def read(self) -> TempReading:
        return TempReading(celsius=self.celsius, ok=True)


class FakeTankSensor:
    def __init__(
        self,
        *,
        has_water: bool = True,
        ok: bool = True,
        fault: str | None = None,
        error: Exception | None = None,
    ) -> None:
        self.has_water = has_water
        self.ok = ok
        self.fault = fault
        self.error = error

    def read_tank(self) -> TankReading:
        if self.error is not None:
            raise self.error
        return TankReading(has_water=self.has_water, ok=self.ok, fault=self.fault)


class FakeHeater:
    def __init__(self) -> None:
        self.power = 0.0

    def set_power(self, power_0_to_1: float) -> None:
        self.power = power_0_to_1

    def get_power(self) -> float:
        return self.power


class FakeValve:
    def __init__(self) -> None:
        self.open = 0.0

    def set_open(self, open_0_to_1: float) -> None:
        self.open = open_0_to_1

    def get_open(self) -> float:
        return self.open


def _wait_until(predicate, timeout: float = 1.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.005)
    return predicate()


# ---- HAL: GPIO & simulator ----


def test_gpio_tank_sensor_reports_water_empty_and_fault():
    pin_full = FakeInputPin(active=True)
    sensor_full = GpioTankSensor(pin_full)
    assert sensor_full.read_tank() == TankReading(has_water=True, ok=True, fault=None)
    sensor_full.close()
    assert pin_full.closed

    sensor_empty = GpioTankSensor(FakeInputPin(active=False))
    assert sensor_empty.read_tank() == TankReading(has_water=False, ok=True, fault=None)

    sensor_fault = GpioTankSensor(FakeInputPin(explode=True))
    reading = sensor_fault.read_tank()
    assert reading.ok is False
    assert reading.has_water is False
    assert "OSError" in (reading.fault or "")


def test_sim_plant_models_tank_switch():
    plant = SimPlant(initial_c=25.0, params=SimParams(fixed_dt=0.1))
    assert plant.read_tank() == TankReading(has_water=True, ok=True, fault=None)

    plant.has_water = False
    assert plant.read_tank() == TankReading(has_water=False, ok=True, fault=None)

    dry_plant = SimPlant(initial_c=25.0, params=SimParams(fixed_dt=0.1), has_water=False)
    assert dry_plant.read_tank() == TankReading(has_water=False, ok=True, fault=None)


# ---- ControlLoop dry-fire safety ----


def test_control_loop_cuts_heater_when_tank_empties_and_resumes_on_refill():
    tank = FakeTankSensor(has_water=True)
    heater = FakeHeater()
    loop = ControlLoop(FakeTempSensor(celsius=20.0), heater, FakeValve(), hz=100, tank=tank)
    loop.set_enabled(True)

    loop._tick(0.1)
    assert heater.power > 0.0

    tank.has_water = False
    loop._tick(0.1)
    assert heater.power == 0.0
    assert loop.last_error is None

    tank.has_water = True
    loop._tick(0.1)
    assert heater.power > 0.0


def test_control_loop_cuts_heater_on_tank_sensor_fault():
    tank = FakeTankSensor(has_water=True, ok=True)
    heater = FakeHeater()
    loop = ControlLoop(FakeTempSensor(celsius=20.0), heater, FakeValve(), hz=100, tank=tank)
    loop.set_enabled(True)

    loop._tick(0.1)
    assert heater.power > 0.0

    tank.ok = False
    tank.fault = "open switch wire"
    loop._tick(0.1)
    assert heater.power == 0.0


def test_control_loop_cuts_heater_and_records_error_when_tank_sensor_raises():
    tank = FakeTankSensor(has_water=True)
    heater = FakeHeater()
    loop = ControlLoop(FakeTempSensor(celsius=20.0), heater, FakeValve(), hz=100, tank=tank)
    loop.set_enabled(True)

    loop._tick(0.1)
    assert heater.power > 0.0

    tank.error = OSError("gpio bus dead")
    loop._tick(0.1)
    assert heater.power == 0.0
    assert loop.last_error == "OSError: gpio bus dead"
    assert loop.error_count == 1


def test_control_thread_cuts_heater_in_real_time_on_low_water():
    tank = FakeTankSensor(has_water=True)
    heater = FakeHeater()
    loop = ControlLoop(FakeTempSensor(celsius=20.0), heater, FakeValve(), hz=100, tank=tank)
    loop.start()
    try:
        loop.set_enabled(True)
        assert _wait_until(lambda: heater.power > 0.0)

        tank.has_water = False
        assert _wait_until(lambda: heater.power == 0.0)
    finally:
        loop.stop()


# ---- HTTP API ----


@pytest.fixture
def hot_runtime(monkeypatch, fake_clock):
    monkeypatch.setattr(api_module.settings, "sim_initial_water_c", 93.0)
    rt = Runtime(clock=fake_clock)
    monkeypatch.setattr(api_module, "_runtime", rt)
    yield rt
    rt.stop()


@pytest.fixture
def hot_client(hot_runtime):
    return TestClient(app)


def test_state_kiosk_and_health_report_healthy_tank_in_sim(hot_client):
    state = hot_client.get("/state").json()
    assert state["tank_ok"] is True
    assert state["tank_has_water"] is True
    assert state["tank_fault"] is None

    kiosk = hot_client.get("/kiosk/status").json()
    assert kiosk["tank_ok"] is True
    assert kiosk["tank_has_water"] is True
    assert kiosk["tank_fault"] is None
    assert kiosk["ready"] is True

    health = hot_client.get("/health")
    assert health.status_code == 200
    body = health.json()
    assert body["ok"] is True
    assert body["tank_ok"] is True
    assert body["tank_has_water"] is True
    assert body["tank_fault"] is None


def test_empty_tank_blocks_pours_even_with_force_and_blocks_shots(hot_client, hot_runtime):
    assert isinstance(hot_runtime.tank, SimPlant)
    hot_runtime.tank.has_water = False

    state = hot_client.get("/state").json()
    assert state["tank_ok"] is True
    assert state["tank_has_water"] is False
    assert state["tank_fault"] is None

    kiosk = hot_client.get("/kiosk/status").json()
    assert kiosk["tank_ok"] is True
    assert kiosk["tank_has_water"] is False
    assert kiosk["ready"] is False

    pour_resp = hot_client.post("/drinks/pour/espresso")
    assert pour_resp.status_code == 409
    assert "empty" in pour_resp.json()["detail"].lower()
    # Refusing a pour on low water must not secretly enable the heater loop.
    assert hot_runtime.control.enabled is False

    forced_resp = hot_client.post("/drinks/pour/espresso", params={"force": True})
    assert forced_resp.status_code == 409
    assert "empty" in forced_resp.json()["detail"].lower()

    shot_resp = hot_client.post("/shot/start/classic_espresso")
    assert shot_resp.status_code == 409
    assert "empty" in shot_resp.json()["detail"].lower()

    # Empty tank is an operational refill state, not a sensor fault, so /health stays 200.
    health = hot_client.get("/health")
    assert health.status_code == 200
    assert health.json()["tank_ok"] is True
    assert health.json()["tank_has_water"] is False


def test_tank_sensor_fault_returns_503_on_health_and_409_on_brew(
    hot_client, hot_runtime, monkeypatch
):
    monkeypatch.setattr(
        hot_runtime.tank,
        "read_tank",
        lambda: TankReading(has_water=False, ok=False, fault="float switch open"),
    )

    state = hot_client.get("/state").json()
    assert state["tank_ok"] is False
    assert state["tank_has_water"] is None
    assert state["tank_fault"] == "float switch open"

    kiosk = hot_client.get("/kiosk/status").json()
    assert kiosk["tank_ok"] is False
    assert kiosk["tank_has_water"] is None
    assert kiosk["tank_fault"] == "float switch open"
    assert kiosk["ready"] is False

    health = hot_client.get("/health")
    assert health.status_code == 503
    body = health.json()
    assert body["ok"] is False
    assert body["tank_ok"] is False
    assert body["tank_has_water"] is None
    assert body["tank_fault"] == "float switch open"

    pour = hot_client.post("/drinks/pour/espresso", params={"force": True})
    assert pour.status_code == 409
    assert "float switch open" in pour.json()["detail"]

    shot = hot_client.post("/shot/start/classic_espresso")
    assert shot.status_code == 409
    assert "float switch open" in shot.json()["detail"]


def test_tank_sensor_exception_becomes_fault_and_503(hot_client, hot_runtime, monkeypatch):
    def boom() -> TankReading:
        raise RuntimeError("pin read error")

    monkeypatch.setattr(hot_runtime.tank, "read_tank", boom)

    state = hot_client.get("/state").json()
    assert state["tank_ok"] is False
    assert state["tank_has_water"] is None
    assert "RuntimeError" in (state["tank_fault"] or "")

    assert hot_client.get("/health").status_code == 503
    assert hot_client.post("/drinks/pour/espresso").status_code == 409
    assert hot_client.post("/shot/start/classic_espresso").status_code == 409


def test_missing_tank_sensor_stays_healthy_and_allows_brewing(hot_client, hot_runtime, monkeypatch):
    monkeypatch.setattr(hot_runtime, "tank", None)
    monkeypatch.setattr(hot_runtime.control, "tank", None)

    state = hot_client.get("/state").json()
    assert state["tank_ok"] is False
    assert state["tank_has_water"] is None
    assert state["tank_fault"] == "No tank sensor configured"

    kiosk = hot_client.get("/kiosk/status").json()
    assert kiosk["ready"] is True
    assert kiosk["tank_ok"] is False
    assert kiosk["tank_has_water"] is None

    health = hot_client.get("/health")
    assert health.status_code == 200
    assert health.json()["ok"] is True
    assert health.json()["tank_ok"] is False
    assert health.json()["tank_fault"] == "No tank sensor configured"

    assert hot_client.post("/drinks/pour/espresso").status_code == 200
