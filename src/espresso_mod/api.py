from __future__ import annotations

import asyncio
import json
from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Response, WebSocket, WebSocketDisconnect

from espresso_mod.config import settings
from espresso_mod.domain.drinks import DRINKS
from espresso_mod.domain.grinder import GRIND_PRESETS
from espresso_mod.domain.models import (
    CalibrationState,
    CalibrationUpdate,
    ControlEnable,
    DashboardSnapshot,
    DrinkList,
    DrinkOut,
    GrindCmd,
    GrindConfigOut,
    GrindPresetOut,
    GrindStatus,
    HealthStatus,
    HistoryResponse,
    KioskStatus,
    PourStatus,
    Setpoint,
    ShotStatus,
    State,
    TelemetryPoint,
    TelemetryResponse,
    TimedCalibrationCmd,
    ValveCmd,
)
from espresso_mod.domain.shot_profiles import SHOT_PROFILES
from espresso_mod.hal.base import HopperReading, PressureReading, TankReading
from espresso_mod.services.runtime import Runtime

router = APIRouter()

# WebSocket push cadence: ~6.7 Hz (within 5-10 Hz) while pouring, shooting or
# grinding; 1 Hz while idle to keep Raspberry Pi CPU load low.
_WS_ACTIVE_INTERVAL_S = 0.15
_WS_IDLE_INTERVAL_S = 1.0

_runtime: Runtime | None = None


def get_runtime() -> Runtime:
    global _runtime
    if _runtime is None:
        _runtime = Runtime()
    return _runtime


def close_runtime() -> None:
    """Stop the process-wide runtime and forget it.

    Called by the app lifespan so a restart releases the GPIO/I2C/SPI handles and
    leaves the element de-energised.
    """
    global _runtime
    if _runtime is not None:
        _runtime.stop()
        _runtime = None


def _pressure(rt: Runtime) -> PressureReading:
    """Read the brew-pressure sender, which is optional.

    A machine without one reports a fault instead of a plausible-looking zero.
    """
    if rt.pressure is None:
        return PressureReading(bar=0.0, ok=False, fault="No pressure sensor configured")
    return rt.pressure.read_pressure()


def _tank(rt: Runtime) -> TankReading:
    """Read the water tank level sensor, which is optional.

    A machine without one reports ``ok=False`` rather than a fake "tank full".
    """
    if rt.tank is None:
        return TankReading(has_water=False, ok=False, fault="No tank sensor configured")
    try:
        return rt.tank.read_tank()
    except Exception as e:  # noqa: BLE001
        return TankReading(has_water=False, ok=False, fault=f"{type(e).__name__}: {e}")


def _check_tank(rt: Runtime) -> None:
    """Refuse brewing when the tank sensor is enabled and empty or faulted."""
    if rt.tank is None:
        return
    tank = _tank(rt)
    if not tank.ok:
        raise HTTPException(
            409,
            f"Water tank sensor fault: {tank.fault}. Refusing to brew for dry-fire safety.",
        )
    if not tank.has_water:
        raise HTTPException(
            409,
            "Water tank is empty. Refill the water tank before brewing.",
        )


def _state(rt: Runtime) -> State:
    reading = rt.sensor.read()
    pressure = _pressure(rt)
    tank = _tank(rt)
    return State(
        temp_c=reading.celsius,
        temp_ok=reading.ok,
        temp_fault=reading.fault,
        heater_power=rt.heater.get_power(),
        valve_open=rt.valve.get_open(),
        setpoint_c=rt.control.setpoint_c,
        control_enabled=rt.control.enabled,
        control_error=rt.control.last_error,
        pressure_bar=pressure.bar,
        pressure_ok=pressure.ok,
        pressure_fault=pressure.fault,
        pressure_volts=pressure.volts,
        pressure_adc_volts=pressure.adc_volts,
        tank_has_water=tank.has_water if tank.ok else None,
        tank_ok=tank.ok,
        tank_fault=tank.fault,
    )


def _telemetry(rt: Runtime, seconds: float) -> TelemetryResponse:
    samples = rt.telemetry.snapshot_last_seconds(seconds)
    points = [
        TelemetryPoint(
            ts=s.ts,
            temp_c=s.temp_c,
            temp_ok=s.temp_ok,
            heater_power=s.heater_power,
            valve_open=s.valve_open,
            setpoint_c=s.setpoint_c,
            control_enabled=s.control_enabled,
            pressure_bar=s.pressure_bar,
            pressure_ok=s.pressure_ok,
        )
        for s in samples
    ]
    return TelemetryResponse(points=points)


def _shot_status(rt: Runtime) -> ShotStatus:
    st = rt.shots.status()
    return ShotStatus(
        state=st.state,
        profile=st.profile,
        step_index=st.step_index,
        step_elapsed_s=st.step_elapsed_s,
        total_elapsed_s=st.total_elapsed_s,
        message=st.message,
    )


@router.get("/state", response_model=State)
def state() -> State:
    return _state(get_runtime())


@router.get("/telemetry", response_model=TelemetryResponse)
def telemetry(seconds: float = Query(30.0, ge=0.1, le=3600.0)) -> TelemetryResponse:
    return _telemetry(get_runtime(), seconds)


@router.post("/control/enable")
def control_enable(body: ControlEnable) -> dict[str, Any]:
    rt = get_runtime()
    rt.control.set_enabled(body.enabled)
    return {"ok": True, "enabled": rt.control.enabled}


@router.post("/control/setpoint")
def control_setpoint(body: Setpoint) -> dict[str, Any]:
    rt = get_runtime()
    rt.control.set_setpoint(body.setpoint_c)
    return {"ok": True, "setpoint_c": rt.control.setpoint_c}


@router.post("/valve")
def valve(body: ValveCmd) -> dict[str, Any]:
    rt = get_runtime()
    rt.valve.set_open(body.open_0_to_1)
    return {"ok": True, "valve_open": rt.valve.get_open()}


# ---- Non-blocking shot runner endpoints ----

@router.get("/shot/status", response_model=ShotStatus)
def shot_status() -> ShotStatus:
    return _shot_status(get_runtime())


@router.post("/shot/start/{name}")
def shot_start(name: str) -> dict[str, Any]:
    rt = get_runtime()
    if name not in SHOT_PROFILES:
        raise HTTPException(404, f"Unknown profile '{name}'. Known: {list(SHOT_PROFILES.keys())}")
    if rt.doser.status().state == "pouring":
        raise HTTPException(409, "A drink is being poured")
    _check_tank(rt)
    try:
        rt.shots.start(name)
    except RuntimeError as e:
        raise HTTPException(409, str(e)) from e
    return {"ok": True, "started": name}


@router.post("/shot/cancel")
def shot_cancel() -> dict[str, Any]:
    rt = get_runtime()
    rt.shots.cancel()
    return {"ok": True}


@router.get("/shot/profiles")
def shot_profiles() -> dict[str, Any]:
    return {"profiles": list(SHOT_PROFILES.keys())}


# ---- Drinks & dosing ----


def _pour_status(rt: Runtime) -> PourStatus:
    st = rt.doser.status()
    return PourStatus(
        state=st.state,
        drink=st.drink,
        target_ml=st.target_ml,
        delivered_ml=st.delivered_ml,
        elapsed_s=st.elapsed_s,
        message=st.message,
    )


def _ready(rt: Runtime, target_c: float) -> bool:
    """True when the boiler is at ``target_c`` and the sensor is healthy."""
    reading = rt.sensor.read()
    return reading.ok and abs(reading.celsius - target_c) <= settings.ready_tolerance_c


def _kiosk_status(rt: Runtime) -> KioskStatus:
    reading = rt.sensor.read()
    setpoint_c = rt.control.setpoint_c
    pressure = _pressure(rt)
    tank = _tank(rt)
    tank_ready = rt.tank is None or (tank.ok and tank.has_water)
    return KioskStatus(
        temp_c=reading.celsius,
        temp_ok=reading.ok,
        temp_fault=reading.fault,
        setpoint_c=setpoint_c,
        control_enabled=rt.control.enabled,
        control_error=rt.control.last_error,
        ready=(
            reading.ok
            and tank_ready
            and abs(reading.celsius - setpoint_c) <= settings.ready_tolerance_c
        ),
        pressure_bar=pressure.bar,
        pressure_ok=pressure.ok,
        pressure_fault=pressure.fault,
        tank_has_water=tank.has_water if tank.ok else None,
        tank_ok=tank.ok,
        tank_fault=tank.fault,
        pour=_pour_status(rt),
        grind=_grind_status(rt),
    )


@router.get("/drinks", response_model=DrinkList)
def drinks() -> DrinkList:
    rt = get_runtime()
    return DrinkList(
        drinks=[
            DrinkOut(
                key=d.key,
                name=d.name,
                description=d.description,
                water_ml=d.water_ml,
                setpoint_c=d.setpoint_c,
            )
            for d in DRINKS.values()
        ],
        brew_flow_ml_s=rt.doser.brew_flow_ml_s,
    )


@router.get("/kiosk/status", response_model=KioskStatus)
def kiosk_status() -> KioskStatus:
    return _kiosk_status(get_runtime())


@router.get(
    "/health",
    response_model=HealthStatus,
    responses={503: {"model": HealthStatus, "description": "Unhealthy"}},
)
def health(response: Response) -> HealthStatus:
    """Supervisor-friendly health: 200 when healthy, 503 when not.

    Healthy means the control thread is alive, it is not reporting a fault, the
    temperature sensor reads, and—when a tank sensor is enabled—the tank sensor
    reads without faulting. A missing pressure or tank sensor is not unhealthy:
    a machine without those optional sensors must still be considered fit to
    serve.
    """
    rt = get_runtime()
    reading = rt.sensor.read()
    pressure = _pressure(rt)
    tank = _tank(rt)
    control_alive = rt.control.is_alive()
    grinding = rt.grinder is not None and rt.grinder.status().state == "grinding"
    running = (
        rt.shots.status().state == "running"
        or rt.doser.status().state == "pouring"
        or grinding
    )
    tank_healthy = rt.tank is None or tank.ok
    ok = control_alive and rt.control.last_error is None and reading.ok and tank_healthy
    if not ok:
        response.status_code = 503
    return HealthStatus(
        ok=ok,
        mode=rt.mode,
        uptime_s=rt.uptime_s(),
        running=running,
        temp_ok=reading.ok,
        temp_fault=reading.fault,
        pressure_ok=pressure.ok,
        pressure_fault=pressure.fault,
        tank_has_water=tank.has_water if tank.ok else None,
        tank_ok=tank.ok,
        tank_fault=tank.fault,
        control_alive=control_alive,
        control_enabled=rt.control.enabled,
        control_error=rt.control.last_error,
    )


@router.post("/drinks/pour/{key}")
def drink_pour(key: str, force: bool = Query(False)) -> dict[str, Any]:
    rt = get_runtime()
    drink = DRINKS.get(key)
    if drink is None:
        raise HTTPException(404, f"Unknown drink '{key}'. Known: {list(DRINKS)}")

    if rt.shots.status().state == "running":
        raise HTTPException(409, "A shot is already running")

    _check_tank(rt)

    # Adopt the drink's temperature and make sure the loop is running, so tapping
    # a drink starts heating even on a machine that has just booted.
    rt.control.set_enabled(True)
    rt.control.set_setpoint(drink.setpoint_c)

    if not force and not _ready(rt, drink.setpoint_c):
        raise HTTPException(
            409,
            f"Boiler is not at {drink.setpoint_c:.0f} °C yet. "
            "Pass force=true to pour anyway.",
        )

    try:
        rt.doser.start(drink)
    except RuntimeError as e:
        raise HTTPException(409, str(e)) from e
    return {"ok": True, "pouring": drink.key, "target_ml": drink.water_ml}


@router.post("/drinks/cancel")
def drink_cancel() -> dict[str, Any]:
    get_runtime().doser.cancel()
    return {"ok": True}


# ---- Grinder ----


def _hopper(rt: Runtime) -> HopperReading:
    """Read the bean hopper sensor, which is optional.

    A machine without one reports ``ok=False`` rather than a fake "has beans".
    """
    if rt.hopper is None:
        return HopperReading(has_beans=False, ok=False, fault="No hopper sensor configured")
    try:
        return rt.hopper.read_hopper()
    except Exception as e:  # noqa: BLE001
        return HopperReading(has_beans=False, ok=False, fault=f"{type(e).__name__}: {e}")


def _grind_status(rt: Runtime) -> GrindStatus:
    hopper = _hopper(rt)
    has_beans = hopper.has_beans if hopper.ok else None
    if rt.grinder is None:
        return GrindStatus(
            enabled=False,
            state="disabled",
            hopper_has_beans=has_beans,
            hopper_ok=hopper.ok,
            hopper_fault=hopper.fault,
        )
    st = rt.grinder.status()
    return GrindStatus(
        enabled=True,
        state=st.state,
        preset=st.preset,
        target_g=st.target_g,
        delivered_g=st.delivered_g,
        target_s=st.target_s,
        elapsed_s=st.elapsed_s,
        message=st.message,
        hopper_has_beans=has_beans,
        hopper_ok=hopper.ok,
        hopper_fault=hopper.fault,
    )


def _check_hopper(rt: Runtime, *, force: bool) -> None:
    if force or rt.hopper is None:
        return
    hopper = _hopper(rt)
    if not hopper.ok:
        raise HTTPException(
            409,
            f"Hopper sensor fault: {hopper.fault}. Pass force=true to grind anyway.",
        )
    if not hopper.has_beans:
        raise HTTPException(
            409,
            "Bean hopper is empty. Refill beans or pass force=true to grind anyway.",
        )


def _start_grind(rt: Runtime, *, grams: float, preset: str, force: bool) -> dict[str, Any]:
    if rt.grinder is None:
        raise HTTPException(503, "Grinder control is disabled")
    _check_hopper(rt, force=force)
    try:
        duration = rt.grinder.start(grams, preset=preset)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    except RuntimeError as e:
        raise HTTPException(409, str(e)) from e
    return {"ok": True, "grinding": preset, "target_g": grams, "target_s": duration}


@router.get("/grinder/presets", response_model=GrindConfigOut)
def grinder_presets() -> GrindConfigOut:
    rt = get_runtime()
    rate = rt.grinder.grind_rate_g_s if rt.grinder is not None else settings.grind_rate_g_s
    max_s = rt.grinder.max_grind_s if rt.grinder is not None else settings.grinder_max_s
    return GrindConfigOut(
        enabled=rt.grinder is not None,
        presets=[
            GrindPresetOut(
                key=p.key,
                name=p.name,
                grams=p.grams,
                description=p.description,
            )
            for p in GRIND_PRESETS.values()
        ],
        grind_rate_g_s=rate,
        max_grind_s=max_s,
        max_grams=rate * max_s,
    )


@router.get("/grinder/status", response_model=GrindStatus)
def grinder_status() -> GrindStatus:
    return _grind_status(get_runtime())


@router.post("/grinder/grind/{preset}")
def grinder_grind_preset(preset: str, force: bool = Query(False)) -> dict[str, Any]:
    item = GRIND_PRESETS.get(preset)
    if item is None:
        raise HTTPException(404, f"Unknown grind preset '{preset}'. Known: {list(GRIND_PRESETS)}")
    return _start_grind(get_runtime(), grams=item.grams, preset=item.key, force=force)


@router.post("/grinder/grind")
def grinder_grind_custom(body: GrindCmd, force: bool = Query(False)) -> dict[str, Any]:
    return _start_grind(get_runtime(), grams=body.grams, preset="custom", force=force)


@router.post("/grinder/cancel")
def grinder_cancel() -> dict[str, Any]:
    rt = get_runtime()
    if rt.grinder is not None:
        rt.grinder.cancel()
    return {"ok": True}


# ---- Calibration & live PID tuning ----


@router.get("/calibration", response_model=CalibrationState)
def calibration_get() -> CalibrationState:
    return get_runtime().calibration.state()


@router.patch("/calibration", response_model=CalibrationState)
def calibration_update(body: CalibrationUpdate) -> CalibrationState:
    try:
        return get_runtime().apply_calibration(body)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


@router.post("/calibration/reset", response_model=CalibrationState)
def calibration_reset() -> CalibrationState:
    return get_runtime().reset_calibration()


@router.post("/calibration/grind-test")
def calibration_grind_test(
    body: TimedCalibrationCmd, force: bool = Query(False)
) -> dict[str, Any]:
    rt = get_runtime()
    if rt.grinder is None:
        raise HTTPException(503, "Grinder control is disabled")
    _check_hopper(rt, force=force)
    try:
        duration = rt.grinder.start_timed(body.seconds)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    except RuntimeError as e:
        raise HTTPException(409, str(e)) from e
    return {"ok": True, "grinding": "calibration", "target_s": duration}


@router.post("/calibration/flow-test")
def calibration_flow_test(body: TimedCalibrationCmd) -> dict[str, Any]:
    rt = get_runtime()
    if rt.shots.status().state == "running":
        raise HTTPException(409, "A shot is already running")
    _check_tank(rt)
    try:
        duration = rt.doser.start_timed(body.seconds)
    except RuntimeError as e:
        raise HTTPException(409, str(e)) from e
    return {"ok": True, "pouring": "calibration", "target_s": duration}


# ---- History ----


@router.get("/history", response_model=HistoryResponse)
def history(limit: int = Query(20, ge=1, le=200)) -> HistoryResponse:
    """Newest first. Empty until something has been poured."""
    return HistoryResponse(entries=get_runtime().history.recent(limit))


# ---- WebSocket live streams ----


def _dashboard_snapshot(rt: Runtime, seconds: float) -> tuple[DashboardSnapshot, bool]:
    st = _state(rt)
    shot = _shot_status(rt)
    pour = _pour_status(rt)
    grind = _grind_status(rt)
    tel = _telemetry(rt, seconds)
    active = (
        shot.state == "running"
        or pour.state == "pouring"
        or grind.state == "grinding"
        or st.valve_open > 0.0
    )
    return DashboardSnapshot(state=st, shot=shot, pour=pour, grind=grind, telemetry=tel), active


def _parse_window_update(raw: str, current_seconds: float) -> float:
    """Accept ``{"type": "window", "seconds": N}`` over /ws/dashboard; ignore anything else."""
    try:
        data = json.loads(raw)
    except ValueError:
        return current_seconds
    if isinstance(data, dict) and data.get("type") == "window":
        val = data.get("seconds")
        if isinstance(val, (int, float)) and not isinstance(val, bool):
            return max(0.1, min(3600.0, float(val)))
    return current_seconds


async def _stream_loop(
    websocket: WebSocket,
    build_payload: Callable[[], tuple[dict[str, Any], bool]],
    *,
    on_message: Callable[[str], None] | None = None,
) -> None:
    """Push snapshots over an accepted WebSocket, waking early on client frames or disconnect."""
    await websocket.accept()
    try:
        while True:
            payload, active = build_payload()
            await websocket.send_json(payload)
            interval = _WS_ACTIVE_INTERVAL_S if active else _WS_IDLE_INTERVAL_S
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=interval)
            except TimeoutError:
                continue
            if on_message is not None:
                on_message(msg)
    except WebSocketDisconnect:
        return


@router.websocket("/ws/kiosk")
async def ws_kiosk(websocket: WebSocket) -> None:
    """Live KioskStatus stream: ~6.7 Hz while pouring or grinding, 1 Hz while idle."""

    def build() -> tuple[dict[str, Any], bool]:
        status = _kiosk_status(get_runtime())
        active = status.pour.state == "pouring" or status.grind.state == "grinding"
        return status.model_dump(), active

    await _stream_loop(websocket, build)


@router.websocket("/ws/dashboard")
async def ws_dashboard(
    websocket: WebSocket,
    seconds: float = Query(60.0, ge=0.1, le=3600.0),
) -> None:
    """Live DashboardSnapshot stream: ~6.7 Hz while active, 1 Hz while idle."""
    window_s = float(seconds)

    def build() -> tuple[dict[str, Any], bool]:
        snap, active = _dashboard_snapshot(get_runtime(), window_s)
        return snap.model_dump(), active

    def handle_message(raw: str) -> None:
        nonlocal window_s
        window_s = _parse_window_update(raw, window_s)

    await _stream_loop(websocket, build, on_message=handle_message)