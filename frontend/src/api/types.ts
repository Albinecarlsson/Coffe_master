/**
 * Typed contracts matching src/espresso_mod/domain/models.py.
 */

export interface State {
  temp_c: number;
  temp_ok: boolean;
  temp_fault: string | null;
  heater_power: number;
  valve_open: number;
  setpoint_c: number;
  control_enabled: boolean;
  control_error: string | null;
  pressure_bar: number | null;
  pressure_ok: boolean;
  pressure_fault: string | null;
  pressure_volts?: number | null;
  pressure_adc_volts?: number | null;
  tank_has_water: boolean | null;
  tank_ok: boolean;
  tank_fault: string | null;
}

export interface TelemetryPoint {
  ts: number;
  temp_c: number;
  temp_ok: boolean;
  heater_power: number;
  valve_open: number;
  setpoint_c: number;
  control_enabled: boolean;
  pressure_bar: number | null;
  pressure_ok: boolean;
}

export interface TelemetryResponse {
  points: TelemetryPoint[];
}

export interface ShotStatus {
  state: string;
  profile: string | null;
  step_index: number;
  step_elapsed_s: number;
  total_elapsed_s: number;
  message: string | null;
}

export interface ShotProfilesResponse {
  profiles: string[];
}

export interface DrinkOut {
  key: string;
  name: string;
  description: string;
  water_ml: number;
  setpoint_c: number;
}

export interface DrinkList {
  drinks: DrinkOut[];
  brew_flow_ml_s: number;
}

export interface PourStatus {
  state: string;
  drink: string | null;
  target_ml: number;
  delivered_ml: number;
  elapsed_s: number;
  message: string | null;
}

export interface GrindPresetOut {
  key: string;
  name: string;
  grams: number;
  description: string;
}

export interface GrindConfigOut {
  enabled: boolean;
  presets: GrindPresetOut[];
  grind_rate_g_s: number;
  max_grind_s: number;
  max_grams: number;
}

export interface GrindStatus {
  enabled: boolean;
  state: string;
  preset: string | null;
  target_g: number;
  delivered_g: number;
  target_s: number;
  elapsed_s: number;
  message: string | null;
  hopper_has_beans: boolean | null;
  hopper_ok: boolean;
  hopper_fault: string | null;
}

export interface KioskStatus {
  temp_c: number;
  temp_ok: boolean;
  temp_fault: string | null;
  setpoint_c: number;
  control_enabled: boolean;
  control_error: string | null;
  ready: boolean;
  pressure_bar: number | null;
  pressure_ok: boolean;
  pressure_fault: string | null;
  tank_has_water: boolean | null;
  tank_ok: boolean;
  tank_fault: string | null;
  pour: PourStatus;
  grind: GrindStatus;
}

export interface HistoryEntry {
  id: number;
  finished_at: number;
  kind: string;
  name: string;
  state: string;
  target_ml: number | null;
  delivered_ml: number | null;
  elapsed_s: number;
  message: string | null;
  peak_bar: number | null;
}

export interface HistoryResponse {
  entries: HistoryEntry[];
}

export interface DashboardSnapshot {
  state: State;
  shot: ShotStatus;
  pour?: PourStatus;
  grind: GrindStatus;
  telemetry: TelemetryResponse;
}

export interface CalibrationValues {
  pid_kp: number;
  pid_ki: number;
  pid_kd: number;
  brew_flow_ml_s: number;
  grind_rate_g_s: number;
  preinfusion_target_bar: number;
  pressure_volts_min: number;
  pressure_volts_max: number;
}

export type CalibrationUpdate = Partial<CalibrationValues>;

export interface CalibrationState {
  values: CalibrationValues;
  defaults: CalibrationValues;
  overridden: string[];
}
