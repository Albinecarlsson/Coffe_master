from __future__ import annotations

from pydantic import BaseModel, Field, model_validator


class ControlEnable(BaseModel):
    enabled: bool

class Setpoint(BaseModel):
    setpoint_c: float = Field(..., ge=0, le=130)

class ValveCmd(BaseModel):
    open_0_to_1: float = Field(..., ge=0.0, le=1.0)

class State(BaseModel):
    temp_c: float
    temp_ok: bool
    temp_fault: str | None
    heater_power: float
    valve_open: float
    setpoint_c: float
    control_enabled: bool
    # Set when the control loop caught an exception; it cuts the heat and keeps
    # running, so this is the only sign that something is wrong.
    control_error: str | None = None
    # None when no pressure sender is configured or it could not be read.
    pressure_bar: float | None = None
    pressure_ok: bool = False
    pressure_fault: str | None = None
    pressure_volts: float | None = None
    pressure_adc_volts: float | None = None
    # None when no tank sensor is configured or it could not be read.
    tank_has_water: bool | None = None
    tank_ok: bool = False
    tank_fault: str | None = None


class TelemetryQuery(BaseModel):
    seconds: float = Field(30.0, ge=0.1, le=3600.0)

class TelemetryPoint(BaseModel):
    ts: float
    temp_c: float
    temp_ok: bool
    heater_power: float
    valve_open: float
    setpoint_c: float
    control_enabled: bool
    pressure_bar: float | None = None
    pressure_ok: bool = True

class TelemetryResponse(BaseModel):
    points: list[TelemetryPoint]

class ShotStatus(BaseModel):
    state: str  # "idle" | "running" | "done" | "canceled" | "error"
    profile: str | None = None
    step_index: int = 0
    step_elapsed_s: float = 0.0
    total_elapsed_s: float = 0.0
    message: str | None = None


# ---- Drinks & dosing ----

class DrinkOut(BaseModel):
    key: str
    name: str
    description: str
    water_ml: float
    setpoint_c: float

class DrinkList(BaseModel):
    drinks: list[DrinkOut]
    brew_flow_ml_s: float

class PourStatus(BaseModel):
    state: str  # "idle" | "pouring" | "done" | "canceled" | "error"
    drink: str | None = None
    target_ml: float = 0.0
    delivered_ml: float = 0.0
    elapsed_s: float = 0.0
    message: str | None = None


# ---- Grinder ----


class GrindPresetOut(BaseModel):
    key: str
    name: str
    grams: float
    description: str


class GrindConfigOut(BaseModel):
    enabled: bool
    presets: list[GrindPresetOut]
    grind_rate_g_s: float
    max_grind_s: float
    max_grams: float


class GrindCmd(BaseModel):
    grams: float = Field(..., gt=0.0)


class GrindStatus(BaseModel):
    enabled: bool = True
    state: str = "idle"  # "idle" | "grinding" | "done" | "canceled" | "error" | "disabled"
    preset: str | None = None
    target_g: float = 0.0
    delivered_g: float = 0.0
    target_s: float = 0.0
    elapsed_s: float = 0.0
    message: str | None = None
    hopper_has_beans: bool | None = None
    hopper_ok: bool = False
    hopper_fault: str | None = None


class KioskStatus(BaseModel):
    """Everything the kiosk screen needs, in one poll."""

    temp_c: float
    temp_ok: bool
    temp_fault: str | None
    setpoint_c: float
    control_enabled: bool
    control_error: str | None = None
    ready: bool
    pressure_bar: float | None = None
    pressure_ok: bool = False
    pressure_fault: str | None = None
    tank_has_water: bool | None = None
    tank_ok: bool = False
    tank_fault: str | None = None
    pour: PourStatus
    grind: GrindStatus = Field(default_factory=GrindStatus)


class DashboardSnapshot(BaseModel):
    """Everything the engineer dashboard needs, pushed over /ws/dashboard."""

    state: State
    shot: ShotStatus
    pour: PourStatus
    grind: GrindStatus
    telemetry: TelemetryResponse


# ---- Calibration & live PID tuning ----


class CalibrationValues(BaseModel):
    """Validated calibration constants and PID gains."""

    pid_kp: float = Field(0.08, ge=0.0, le=5.0)
    pid_ki: float = Field(0.02, ge=0.0, le=2.0)
    pid_kd: float = Field(0.01, ge=0.0, le=2.0)
    brew_flow_ml_s: float = Field(1.1, ge=0.1, le=20.0)
    grind_rate_g_s: float = Field(1.5, ge=0.1, le=20.0)
    preinfusion_target_bar: float = Field(2.0, ge=0.0, le=12.0)
    pressure_volts_min: float = Field(0.5, ge=0.0, le=4.5)
    pressure_volts_max: float = Field(4.5, ge=0.5, le=5.5)

    @model_validator(mode="after")
    def _check_voltage_span(self) -> CalibrationValues:
        if self.pressure_volts_max - self.pressure_volts_min < 0.1:
            raise ValueError(
                f"pressure_volts_max ({self.pressure_volts_max}) must exceed "
                f"pressure_volts_min ({self.pressure_volts_min}) by at least 0.1 V"
            )
        return self


class CalibrationUpdate(BaseModel):
    """Partial update payload for PATCH /calibration."""

    pid_kp: float | None = Field(None, ge=0.0, le=5.0)
    pid_ki: float | None = Field(None, ge=0.0, le=2.0)
    pid_kd: float | None = Field(None, ge=0.0, le=2.0)
    brew_flow_ml_s: float | None = Field(None, ge=0.1, le=20.0)
    grind_rate_g_s: float | None = Field(None, ge=0.1, le=20.0)
    preinfusion_target_bar: float | None = Field(None, ge=0.0, le=12.0)
    pressure_volts_min: float | None = Field(None, ge=0.0, le=4.5)
    pressure_volts_max: float | None = Field(None, ge=0.5, le=5.5)


class CalibrationState(BaseModel):
    """Effective calibration values alongside .env defaults and overridden keys."""

    values: CalibrationValues
    defaults: CalibrationValues
    overridden: list[str]


class TimedCalibrationCmd(BaseModel):
    """Duration for a guided timed pour or grind calibration run."""

    seconds: float = Field(10.0, ge=1.0, le=60.0)


# ---- History ----

class HistoryEntry(BaseModel):
    id: int
    finished_at: float
    kind: str  # "shot" | "drink"
    name: str  # profile or drink key
    state: str  # "done" | "canceled" | "error"
    target_ml: float | None = None
    delivered_ml: float | None = None
    elapsed_s: float
    message: str | None = None
    peak_bar: float | None = None

class HistoryResponse(BaseModel):
    entries: list[HistoryEntry]


# ---- Health ----


class HealthStatus(BaseModel):
    """Liveness and readiness for a supervisor (systemd, a watchdog, a monitor).

    ``ok`` is the single bit a supervisor should act on; the rest is for a human
    reading the response while something is wrong. Pressure is optional and never
    makes a machine unhealthy; an enabled tank sensor that faults does.
    """

    ok: bool
    mode: str  # "sim" | "rtd"
    uptime_s: float
    running: bool  # a shot or a pour is in progress
    temp_ok: bool
    temp_fault: str | None = None
    pressure_ok: bool
    pressure_fault: str | None = None
    tank_has_water: bool | None = None
    tank_ok: bool = False
    tank_fault: str | None = None
    control_alive: bool
    control_enabled: bool
    control_error: str | None = None