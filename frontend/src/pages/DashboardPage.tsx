import { useCallback, useEffect, useRef, useState } from "react";
import { apiGet, apiPost } from "../api/client";
import type {
  GrindConfigOut,
  GrindStatus,
  ShotProfilesResponse,
  ShotStatus,
  State,
  TelemetryPoint,
  TelemetryResponse,
} from "../api/types";
import { PressureBar } from "../components/PressureBar";
import { TelemetryChart } from "../components/TelemetryChart";

function fmt(x: number | null | undefined, digits = 2): string {
  return typeof x === "number" && Number.isFinite(x) ? x.toFixed(digits) : "--";
}

interface DashboardPageProps {
  onNavigate: (to: string) => void;
}

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  const [state, setState] = useState<State | null>(null);
  const [shot, setShot] = useState<ShotStatus | null>(null);
  const [shotNotice, setShotNotice] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<string[]>([]);
  const [selectedProfile, setSelectedProfile] = useState("classic_espresso");
  const [setpointInput, setSetpointInput] = useState("93.0");

  const [grindConfig, setGrindConfig] = useState<GrindConfigOut | null>(null);
  const [grindStatus, setGrindStatus] = useState<GrindStatus | null>(null);
  const [grindGramsInput, setGrindGramsInput] = useState("18.0");
  const [grindNotice, setGrindNotice] = useState<string | null>(null);

  const [windowInput, setWindowInput] = useState("60");
  const [windowSeconds, setWindowSeconds] = useState(60);
  const [points, setPoints] = useState<TelemetryPoint[]>([]);

  const windowRef = useRef(windowSeconds);
  windowRef.current = windowSeconds;

  useEffect(() => {
    document.title = "Espresso Mod · Engineer";
  }, []);

  // Load shot profiles & grinder presets
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const resp = await apiGet<ShotProfilesResponse>("/shot/profiles");
        if (!active) return;
        const list = resp.profiles ?? [];
        setProfiles(list);
        if (list.includes("classic_espresso")) {
          setSelectedProfile("classic_espresso");
        } else if (list.length > 0) {
          setSelectedProfile(list[0]);
        }
      } catch {
        if (active) setProfiles(["classic_espresso", "lungo"]);
      }

      try {
        const cfg = await apiGet<GrindConfigOut>("/grinder/presets");
        if (active) setGrindConfig(cfg);
      } catch {
        // Ignore; grinder status poll will still surface state.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const refreshAll = useCallback(async () => {
    const [st, sh, gr, tel] = await Promise.all([
      apiGet<State>("/state"),
      apiGet<ShotStatus>("/shot/status"),
      apiGet<GrindStatus>("/grinder/status"),
      apiGet<TelemetryResponse>(`/telemetry?seconds=${encodeURIComponent(windowRef.current)}`),
    ]);
    setState(st);
    setShot(sh);
    if (sh.message) setShotNotice(null);
    setGrindStatus(gr);
    if (gr.message) setGrindNotice(null);
    setPoints(tel.points ?? []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timerId: number | null = null;
    const tick = async () => {
      try {
        await refreshAll();
      } catch {
        // Transient network error; retry on next tick.
      } finally {
        if (!cancelled) {
          timerId = window.setTimeout(tick, 500);
        }
      }
    };
    void tick();
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [refreshAll]);

  const runGrind = async (path: string, body?: unknown) => {
    try {
      await apiPost(path, body);
      setGrindNotice("Started");
    } catch (e) {
      setGrindNotice(e instanceof Error ? e.message : String(e));
    }
    try {
      setGrindStatus(await apiGet<GrindStatus>("/grinder/status"));
    } catch {
      // Next poll will update.
    }
  };

  const startShot = async () => {
    try {
      await apiPost(`/shot/start/${encodeURIComponent(selectedProfile)}`);
      setShotNotice(null);
    } catch (e) {
      setShotNotice(e instanceof Error ? e.message : String(e));
    }
    try {
      setShot(await apiGet<ShotStatus>("/shot/status"));
    } catch {
      // Next poll will update.
    }
  };

  // Sensor, tank & control pills
  let sensorTone = "";
  let sensorText = "Sensor: --";
  if (state) {
    sensorTone = state.temp_ok ? "ok" : "bad";
    sensorText = state.temp_ok ? "Sensor: OK" : "Sensor: FAULT";
  }

  let tankTone = "";
  let tankText = "Tank: --";
  let tankTitle = "";
  let tankEmpty = false;
  let tankFault = false;
  if (state) {
    if (!state.tank_ok) {
      const missing = /no tank/i.test(state.tank_fault || "");
      if (!missing) {
        tankTone = "bad";
        tankFault = true;
      }
      tankText = missing ? "Tank: --" : "Tank: FAULT";
      tankTitle = state.tank_fault || "";
    } else if (state.tank_has_water) {
      tankTone = "ok";
      tankText = "Tank: OK";
    } else {
      tankTone = "bad";
      tankText = "Tank: LOW";
      tankEmpty = true;
    }
  }
  const tankBlocked = tankEmpty || tankFault;

  let controlTone = "";
  let controlText = "Control: --";
  let controlTitle = "";
  if (state) {
    if (state.control_error) {
      controlTone = "bad";
      controlText = "Control: FAULT";
      controlTitle = state.control_error;
    } else if (state.control_enabled && state.temp_ok && !tankBlocked) {
      controlTone = "ok";
      controlText = "Control: ENABLED";
    } else if (!state.control_enabled) {
      controlText = "Control: DISABLED";
    } else if (tankBlocked) {
      controlTone = "bad";
      controlText = tankEmpty ? "Control: HOLD (low water)" : "Control: HOLD (tank sensor)";
    } else {
      controlTone = "warn";
      controlText = "Control: HOLD (sensor)";
    }
  }

  // Grinder & hopper pills
  let grinderPillTone = "";
  let grinderPillText = "Grinder: --";
  if (grindStatus) {
    if (!grindStatus.enabled) {
      grinderPillText = "Grinder: DISABLED";
    } else if (grindStatus.state === "grinding") {
      grinderPillTone = "warn";
      grinderPillText = "Grinder: GRINDING";
    } else if (grindStatus.state === "error") {
      grinderPillTone = "bad";
      grinderPillText = "Grinder: ERROR";
    } else {
      grinderPillTone = "ok";
      grinderPillText = `Grinder: ${grindStatus.state.toUpperCase()}`;
    }
  }

  let hopperPillTone = "";
  let hopperPillText = "Hopper: --";
  let hopperPillTitle = "";
  if (grindStatus) {
    if (!grindStatus.hopper_ok) {
      const missing = /no hopper/i.test(grindStatus.hopper_fault || "");
      if (!missing) hopperPillTone = "bad";
      hopperPillText = missing ? "Hopper: --" : "Hopper: FAULT";
      hopperPillTitle = grindStatus.hopper_fault || "";
    } else if (grindStatus.hopper_has_beans) {
      hopperPillTone = "ok";
      hopperPillText = "Hopper: OK";
    } else {
      hopperPillTone = "warn";
      hopperPillText = "Hopper: EMPTY";
    }
  }

  const pressureOk = Boolean(state?.pressure_ok) && Number.isFinite(state?.pressure_bar);
  const grinderDisabled = grindConfig ? !grindConfig.enabled : false;
  const shotMessage = shotNotice ?? shot?.message ?? "--";
  const grindMessage = grindNotice ?? grindStatus?.message ?? "--";

  return (
    <div className="dash-shell">
      <header className="dash-header">
        <div>
          <h1>Espresso Mod</h1>
          <div className="sub">
            Local UI • <span className="mono">{window.location.origin}</span>
          </div>
        </div>
        <a
          className="kiosk-link"
          href="/kiosk"
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              onNavigate("/kiosk");
            }
          }}
        >
          Kiosk view →
        </a>
      </header>

      <main className="dash-main">
        {tankBlocked ? (
          <div className="tank-alert" role="alert">
            <div>
              <strong>{tankFault ? "Tank sensor fault" : "Low water"}</strong>
              {tankFault
                ? `${state?.tank_fault || "Sensor unreadable"} — heater power is cut off and shots/pours are disabled.`
                : "Water tank is empty — heater power is cut off and shots/pours are disabled until refilled."}
            </div>
          </div>
        ) : null}

        <div className="dash-grid">
          <section className="card">
            <h2>Live</h2>
            <div className="split">
              <div className="stack">
                <div className="kv">
                  <div className="k">Temperature</div>
                  <div className="v hero">
                    {fmt(state?.temp_c, 1)}
                    <span className="small"> °C</span>
                  </div>

                  <div className="k">Setpoint</div>
                  <div className="v">
                    {fmt(state?.setpoint_c, 1)}
                    <span className="small"> °C</span>
                  </div>

                  <div className="k">Heater power</div>
                  <div className="v">
                    {fmt(state?.heater_power, 2)}
                    <span className="small"> (0..1)</span>
                  </div>

                  <div className="k">Valve open</div>
                  <div className="v">
                    {fmt(state?.valve_open, 2)}
                    <span className="small"> (0..1)</span>
                  </div>

                  <div className="k">Pressure</div>
                  <div className="v">
                    {pressureOk ? fmt(state?.pressure_bar, 1) : "--"}
                    <span className="small"> bar</span>
                  </div>
                </div>

                <PressureBar
                  bar={state?.pressure_bar ?? null}
                  ok={pressureOk}
                  scaleLabels={["0", "9", "16 bar"]}
                />
              </div>

              <div className="stack">
                <div className="row between">
                  <span className={`pill ${sensorTone}`.trim()}>{sensorText}</span>
                  <span className={`pill ${tankTone}`.trim()} title={tankTitle}>
                    {tankText}
                  </span>
                  <span className={`pill ${controlTone}`.trim()} title={controlTitle}>
                    {controlText}
                  </span>
                </div>

                <div className="group">
                  <span className="group-label">Setpoint (°C)</span>
                  <div className="field-row">
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="130"
                      value={setpointInput}
                      aria-label="Setpoint (°C)"
                      onChange={(e) => setSetpointInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="primary"
                      onClick={() =>
                        void apiPost("/control/setpoint", { setpoint_c: Number(setpointInput) })
                      }
                    >
                      Apply
                    </button>
                  </div>
                </div>

                <div className="group">
                  <span className="group-label">PID loop</span>
                  <div className="control-grid">
                    <button
                      type="button"
                      className="primary"
                      onClick={() => void apiPost("/control/enable", { enabled: true })}
                    >
                      Enable
                    </button>
                    <button
                      type="button"
                      onClick={() => void apiPost("/control/enable", { enabled: false })}
                    >
                      Disable
                    </button>
                  </div>
                </div>

                <div className="group">
                  <span className="group-label">Valve</span>
                  <div className="control-grid three">
                    <button
                      type="button"
                      onClick={() => void apiPost("/valve", { open_0_to_1: 0.0 })}
                    >
                      0%
                    </button>
                    <button
                      type="button"
                      onClick={() => void apiPost("/valve", { open_0_to_1: 0.5 })}
                    >
                      50%
                    </button>
                    <button
                      type="button"
                      className="primary"
                      onClick={() => void apiPost("/valve", { open_0_to_1: 1.0 })}
                    >
                      100%
                    </button>
                  </div>
                </div>

                <div className="hint">
                  Touchscreen? Run Chromium fullscreen pointed at <span className="mono">/kiosk</span>.
                </div>
              </div>
            </div>
          </section>

          <section className="card">
            <h2>Shot</h2>
            <div className="stack">
              <div className="field">
                <label htmlFor="profileSelect">Profile</label>
                <select
                  id="profileSelect"
                  value={selectedProfile}
                  onChange={(e) => setSelectedProfile(e.target.value)}
                >
                  {profiles.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div className="control-grid full">
                <button
                  type="button"
                  className="primary"
                  disabled={tankBlocked}
                  onClick={() => void startShot()}
                >
                  Start shot
                </button>
                <button
                  type="button"
                  className="danger"
                  onClick={() => void apiPost("/shot/cancel")}
                >
                  Cancel shot
                </button>
              </div>

              <div className="kv">
                <div className="k">Status</div>
                <div className="v md">{shot?.state ?? "--"}</div>

                <div className="k">Profile</div>
                <div className="v sm">{shot?.profile ?? "--"}</div>

                <div className="k">Step</div>
                <div className="v sm">
                  {shot?.step_index ?? 0}
                  <span className="small"> (index)</span>
                </div>

                <div className="k">Elapsed</div>
                <div className="v sm">
                  {fmt(shot?.total_elapsed_s, 1)}
                  <span className="small"> s</span>
                </div>

                <div className="k">Message</div>
                <div className="v msg">{shotMessage}</div>
              </div>
            </div>
          </section>
        </div>

        <section className="card" id="grinderCard">
          <h2>Grinder</h2>
          <div className="split">
            <div className="stack">
              <div className="group">
                <span className="group-label">Presets</span>
                <div id="grindPresetButtons" className="control-grid three">
                  {(grindConfig?.presets ?? []).map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      className="primary"
                      disabled={grinderDisabled}
                      onClick={() =>
                        void runGrind(`/grinder/grind/${encodeURIComponent(p.key)}`)
                      }
                    >
                      {p.name} ({p.grams.toFixed(0)} g)
                    </button>
                  ))}
                </div>
              </div>

              <div className="group">
                <span className="group-label">Custom dose (g)</span>
                <div className="field-row">
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max={grindConfig ? grindConfig.max_grams.toFixed(1) : "45"}
                    value={grindGramsInput}
                    aria-label="Custom dose (g)"
                    onChange={(e) => setGrindGramsInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="primary"
                    disabled={grinderDisabled}
                    onClick={() =>
                      void runGrind("/grinder/grind", { grams: Number(grindGramsInput) })
                    }
                  >
                    Grind
                  </button>
                </div>
              </div>

              <div className="control-grid full">
                <button
                  type="button"
                  className="danger"
                  onClick={() => void runGrind("/grinder/cancel")}
                >
                  Stop grinder
                </button>
              </div>

              <div className="hint">
                {grindConfig
                  ? grindConfig.enabled
                    ? `Time based at ${grindConfig.grind_rate_g_s.toFixed(2)} g/s · safety cap ${grindConfig.max_grind_s.toFixed(0)} s (${grindConfig.max_grams.toFixed(0)} g).`
                    : "Grinder control is disabled (GRINDER_ENABLED=false)."
                  : ""}
              </div>
            </div>

            <div className="stack">
              <div className="row between">
                <span className={`pill ${grinderPillTone}`.trim()}>{grinderPillText}</span>
                <span className={`pill ${hopperPillTone}`.trim()} title={hopperPillTitle}>
                  {hopperPillText}
                </span>
              </div>

              <div className="kv">
                <div className="k">Dose</div>
                <div className="v md">
                  {fmt(grindStatus?.delivered_g, 1)}
                  <span className="small"> / {fmt(grindStatus?.target_g, 1)} g</span>
                </div>

                <div className="k">Elapsed</div>
                <div className="v sm">
                  {fmt(grindStatus?.elapsed_s, 1)}
                  <span className="small"> / {fmt(grindStatus?.target_s, 1)} s</span>
                </div>

                <div className="k">Preset</div>
                <div className="v sm">{grindStatus?.preset ?? "--"}</div>

                <div className="k">Message</div>
                <div className="v msg">{grindMessage}</div>
              </div>
            </div>
          </div>
        </section>

        <section className="card">
          <div className="row end">
            <div>
              <h2 style={{ marginBottom: 4 }}>Telemetry</h2>
              <div className="hint">Shows the last {windowSeconds} seconds.</div>
            </div>
            <div className="row">
              <div className="field">
                <label htmlFor="secondsInput">Window (seconds)</label>
                <input
                  id="secondsInput"
                  type="number"
                  min="5"
                  max="600"
                  value={windowInput}
                  onChange={(e) => setWindowInput(e.target.value)}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const parsed = Math.max(5, Math.min(600, Number(windowInput) || 60));
                  setWindowSeconds(parsed);
                  windowRef.current = parsed;
                  void refreshAll();
                }}
              >
                Apply
              </button>
            </div>
          </div>

          <TelemetryChart points={points} />
        </section>
      </main>
    </div>
  );
}
