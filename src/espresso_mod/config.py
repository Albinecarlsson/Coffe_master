import os

from pydantic import BaseModel


def _get_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


class Settings(BaseModel):
    hardware_mode: str = os.getenv("HARDWARE_MODE", "sim")
    sim_ambient_c: float = float(os.getenv("SIM_AMBIENT_C", "22.0"))
    sim_initial_water_c: float = float(os.getenv("SIM_INITIAL_WATER_C", "25.0"))
    control_loop_hz: int = int(os.getenv("CONTROL_LOOP_HZ", "10"))

    # MAX31865 RTD sensor (used when HARDWARE_MODE=rtd)
    rtd_r0_ohms: float = float(os.getenv("RTD_R0_OHMS", "100.0"))
    rtd_rref_ohms: float = float(os.getenv("RTD_RREF_OHMS", "430.0"))
    rtd_wires: int = int(os.getenv("RTD_WIRES", "2"))
    rtd_filter_hz: int = int(os.getenv("RTD_FILTER_HZ", "60"))
    rtd_spi_bus: int = int(os.getenv("RTD_SPI_BUS", "0"))
    rtd_spi_device: int = int(os.getenv("RTD_SPI_DEVICE", "0"))

    # GPIO actuators (used when HARDWARE_MODE=rtd)
    heater_gpio_pin: int = int(os.getenv("HEATER_GPIO_PIN", "17"))
    # Solid state relay modules differ: set these false for active-low boards
    heater_active_high: bool = _get_bool("HEATER_ACTIVE_HIGH", True)
    # Time-proportioning window for the relay, in seconds
    heater_window_s: float = float(os.getenv("HEATER_WINDOW_S", "1.0"))
    valve_gpio_pin: int = int(os.getenv("VALVE_GPIO_PIN", "27"))
    valve_active_high: bool = _get_bool("VALVE_ACTIVE_HIGH", True)
    pump_gpio_pin: int = int(os.getenv("PUMP_GPIO_PIN", "22"))
    pump_active_high: bool = _get_bool("PUMP_ACTIVE_HIGH", True)

    # Low-water tank sensor (Phase 1: float, capacitive or optical switch).
    # Disabled by default until fitted; when enabled, low water or a sensor
    # fault immediately cuts the heater and refuses new pours/shots.
    tank_sensor_enabled: bool = _get_bool("TANK_SENSOR_ENABLED", False)
    tank_gpio_pin: int = int(os.getenv("TANK_GPIO_PIN", "25"))
    tank_pull_up: bool = _get_bool("TANK_PULL_UP", True)

    # Brew pressure sensor: 0-16 bar ratiometric sender through an ADS1115.
    # Disable it while the machine is still being wired up.
    pressure_enabled: bool = _get_bool("PRESSURE_ENABLED", True)
    pressure_i2c_bus: int = int(os.getenv("PRESSURE_I2C_BUS", "1"))
    pressure_i2c_address: int = int(os.getenv("PRESSURE_I2C_ADDRESS", "0x48"), 0)
    pressure_ads_channel: int = int(os.getenv("PRESSURE_ADS_CHANNEL", "0"))
    # The sender's electrical span and the divider in front of the ADC.
    pressure_bar_max: float = float(os.getenv("PRESSURE_BAR_MAX", "16.0"))
    pressure_volts_min: float = float(os.getenv("PRESSURE_VOLTS_MIN", "0.5"))
    pressure_volts_max: float = float(os.getenv("PRESSURE_VOLTS_MAX", "4.5"))
    pressure_divider: float = float(os.getenv("PRESSURE_DIVIDER", "2.0"))
    pressure_ads_pga: float = float(os.getenv("PRESSURE_ADS_PGA", "4.096"))
    pressure_ads_data_rate: int = int(os.getenv("PRESSURE_ADS_DATA_RATE", "128"))

    # Dosing
    # Calibrated brew flow: measure it by timing a pour into a cup on a scale.
    brew_flow_ml_s: float = float(os.getenv("BREW_FLOW_ML_S", "1.1"))
    # How close to the setpoint the boiler must be before a pour is allowed.
    ready_tolerance_c: float = float(os.getenv("READY_TOLERANCE_C", "2.0"))

    # Preinfusion
    # End each pump burst once the puck reaches this pressure (bar), keeping the
    # soak and the step's total time. 0 disables guidance and keeps the fixed
    # timed pulse. Needs a healthy sender; a faulty reading changes nothing.
    preinfusion_target_bar: float = float(os.getenv("PREINFUSION_TARGET_BAR", "2.0"))

    # Grinder (Phase 5: built-in motor behind an inductive-load relay)
    # Disable while the grinder relay is not wired yet.
    grinder_enabled: bool = _get_bool("GRINDER_ENABLED", True)
    grinder_gpio_pin: int = int(os.getenv("GRINDER_GPIO_PIN", "23"))
    grinder_active_high: bool = _get_bool("GRINDER_ACTIVE_HIGH", True)
    # Optional hopper-empty sensor (IR beam-break, capacitive or microswitch).
    # Disabled by default until fitted; when enabled, grinding refuses an empty
    # hopper or sensor fault unless forced.
    grinder_hopper_enabled: bool = _get_bool("GRINDER_HOPPER_ENABLED", False)
    grinder_hopper_gpio_pin: int = int(os.getenv("GRINDER_HOPPER_GPIO_PIN", "24"))
    grinder_hopper_pull_up: bool = _get_bool("GRINDER_HOPPER_PULL_UP", True)
    # Calibrated grind rate in g/s: weigh a timed grind on a 0.1 g scale.
    grind_rate_g_s: float = float(os.getenv("GRIND_RATE_G_S", "1.5"))
    # Hard safety cap on a single grind run (seconds).
    grinder_max_s: float = float(os.getenv("GRINDER_MAX_S", "30.0"))

    # Shot history (SQLite). Created lazily on the first pour.
    history_db_path: str = os.getenv("HISTORY_DB_PATH", "data/history.db")

    # Persistent calibration & PID overrides (JSON). Loaded at startup on top
    # of .env defaults; created lazily on first save.
    calibration_path: str = os.getenv("CALIBRATION_PATH", "data/calibration.json")

settings = Settings()
