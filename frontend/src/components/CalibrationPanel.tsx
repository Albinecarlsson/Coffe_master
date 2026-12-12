import { useCallback, useEffect, useState } from "react";
import { apiGet, apiPatch, apiPost } from "../api/client";
import type {
  CalibrationState,
  CalibrationUpdate,
  GrindStatus,
  PourStatus,
  State,
} from "../api/types";

interface CalibrationPanelProps {
  state: State | null;
  pour: PourStatus | null;
  grind: GrindStatus | null;
  tankBlocked: boolean;
  grinderDisabled: boolean;
  onUpdated: () => void;
}

function fmt(x: number | null | undefined, digits = 2): string {
  return typeof x === "number" && Number.isFinite(x) ? x.toFixed(digits) : "--";
}

export function CalibrationPanel({
  state,
  pour,
  grind,
  tankBlocked,
  grinderDisabled,
  onUpdated,
}: CalibrationPanelProps) {
  const [cal, setCal] = useState<CalibrationState | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  // PID & preinfusion inputs
  const [kpInput, setKpInput] = useState("0.08");
  const [kiInput, setKiInput] = useState("0.02");
  const [kdInput, setKdInput] = useState("0.01");
  const [preinfusionInput, setPreinfusionInput] = useState("2.0");

  // Pressure zero/span inputs
  const [voltsMinInput, setVoltsMinInput] = useState("0.50");
  const [voltsMaxInput, setVoltsMaxInput] = useState("4.50");

  // Guided brew-flow wizard
  const [flowSeconds, setFlowSeconds] = useState("10");
  const [measuredMl, setMeasuredMl] = useState("");

  // Guided grinder wizard
  const [grindSeconds, setGrindSeconds] = useState("10");
  const [measuredGrams, setMeasuredGrams] = useState("");

  const syncInputs = useCallback((next: CalibrationState) => {
    setCal(next);
    setKpInput(String(next.values.pid_kp));
    setKiInput(String(next.values.pid_ki));
    setKdInput(String(next.values.pid_kd));
    setPreinfusionInput(String(next.values.preinfusion_target_bar));
    setVoltsMinInput(next.values.pressure_volts_min.toFixed(2));
    setVoltsMaxInput(next.values.pressure_volts_max.toFixed(2));
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await apiGet<CalibrationState>("/calibration");
        if (active && data?.values) syncInputs(data);
      } catch {
        // Retry if user triggers an action later.
      }
    })();
    return () => {
      active = false;
    };
  }, [syncInputs]);

  const applyPatch = async (patch: CalibrationUpdate, okLabel: string) => {
    setSaving(true);
    try {
      const updated = await apiPatch<CalibrationState>("/calibration", patch);
      syncInputs(updated);
      setNotice({ tone: "ok", text: okLabel });
      onUpdated();
    } catch (e) {
      setNotice({ tone: "bad", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  };

  const resetDefaults = async () => {
    setSaving(true);
    try {
      const updated = await apiPost<CalibrationState>("/calibration/reset");
      syncInputs(updated);
      setNotice({ tone: "ok", text: "Reset all calibration and PID gains to .env defaults." });
      onUpdated();
    } catch (e) {
      setNotice({ tone: "bad", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  };

  const runFlowTest = async () => {
    try {
      await apiPost("/calibration/flow-test", { seconds: Number(flowSeconds) });
      setNotice({ tone: "ok", text: `Running ${flowSeconds} s timed flow calibration pour…` });
      onUpdated();
    } catch (e) {
      setNotice({ tone: "bad", text: e instanceof Error ? e.message : String(e) });
    }
  };

  const runGrindTest = async () => {
    try {
      await apiPost("/calibration/grind-test", { seconds: Number(grindSeconds) });
      setNotice({ tone: "ok", text: `Running ${grindSeconds} s timed calibration grind…` });
      onUpdated();
    } catch (e) {
      setNotice({ tone: "bad", text: e instanceof Error ? e.message : String(e) });
    }
  };

  const parsedFlowSec = Number(flowSeconds);
  const parsedMl = Number(measuredMl);
  const computedFlow =
    Number.isFinite(parsedFlowSec) && parsedFlowSec > 0 && Number.isFinite(parsedMl) && parsedMl > 0
      ? Math.round((parsedMl / parsedFlowSec) * 1000) / 1000
      : null;

  const parsedGrindSec = Number(grindSeconds);
  const parsedGrams = Number(measuredGrams);
  const computedGrind =
    Number.isFinite(parsedGrindSec) &&
    parsedGrindSec > 0 &&
    Number.isFinite(parsedGrams) &&
    parsedGrams > 0
      ? Math.round((parsedGrams / parsedGrindSec) * 1000) / 1000
      : null;

  const pouringNow = pour?.state === "pouring";
  const grindingNow = grind?.state === "grinding";
  const overrideCount = cal?.overridden.length ?? 0;

  return (
    <section className="card" id="calibrationCard">
      <div className="row between" style={{ marginBottom: 14 }}>
        <div>
          <h2 style={{ marginBottom: 4 }}>Calibration &amp; Tuning</h2>
          <div className="hint">
            Overrides persist to <span className="mono">data/calibration.json</span> and apply live
            without restarting.
          </div>
        </div>
        <div className="row">
          <span className={`pill ${overrideCount > 0 ? "warn" : "ok"}`}>
            {overrideCount > 0
              ? `${overrideCount} override${overrideCount === 1 ? "" : "s"}`
              : "Using defaults"}
          </span>
          <button
            type="button"
            disabled={saving || overrideCount === 0}
            onClick={() => void resetDefaults()}
          >
            Reset to defaults
          </button>
        </div>
      </div>

      {notice ? (
        <div className={`cal-notice ${notice.tone}`} role="status">
          {notice.text}
        </div>
      ) : null}

      <div className="cal-grid">
        {/* Live PID & preinfusion tuning */}
        <div className="cal-box">
          <h3>Live PID &amp; Preinfusion</h3>
          <div className="control-grid">
            <div className="field">
              <label htmlFor="pidKpInput">Kp (0..5)</label>
              <input
                id="pidKpInput"
                type="number"
                step="0.01"
                min="0"
                max="5"
                value={kpInput}
                onChange={(e) => setKpInput(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="pidKiInput">Ki (0..2)</label>
              <input
                id="pidKiInput"
                type="number"
                step="0.005"
                min="0"
                max="2"
                value={kiInput}
                onChange={(e) => setKiInput(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="pidKdInput">Kd (0..2)</label>
              <input
                id="pidKdInput"
                type="number"
                step="0.005"
                min="0"
                max="2"
                value={kdInput}
                onChange={(e) => setKdInput(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="preinfusionBarInput">Preinfusion target (bar)</label>
              <input
                id="preinfusionBarInput"
                type="number"
                step="0.1"
                min="0"
                max="12"
                value={preinfusionInput}
                onChange={(e) => setPreinfusionInput(e.target.value)}
              />
            </div>
          </div>
          <div className="row between">
            <span className="hint">
              Defaults: Kp {cal?.defaults.pid_kp ?? 0.08}, Ki {cal?.defaults.pid_ki ?? 0.02}, Kd{" "}
              {cal?.defaults.pid_kd ?? 0.01}
            </span>
            <button
              type="button"
              className="primary"
              disabled={saving}
              onClick={() =>
                void applyPatch(
                  {
                    pid_kp: Number(kpInput),
                    pid_ki: Number(kiInput),
                    pid_kd: Number(kdInput),
                    preinfusion_target_bar: Number(preinfusionInput),
                  },
                  "Saved PID gains and preinfusion target live.",
                )
              }
            >
              Save tuning
            </button>
          </div>
        </div>

        {/* Pressure zero/span check */}
        <div className="cal-box">
          <h3>Pressure Zero / Span</h3>
          <div className="cal-metrics">
            <div>
              <span className="k">Pressure</span>
              <span className="v">{state?.pressure_ok ? `${fmt(state.pressure_bar, 2)} bar` : "--"}</span>
            </div>
            <div>
              <span className="k">Sender</span>
              <span className="v">{fmt(state?.pressure_volts, 3)} V</span>
            </div>
            <div>
              <span className="k">Raw ADC</span>
              <span className="v">{fmt(state?.pressure_adc_volts, 3)} V</span>
            </div>
          </div>
          <div className="control-grid">
            <div className="field">
              <label htmlFor="voltsMinInput">Volts min (0 bar)</label>
              <input
                id="voltsMinInput"
                type="number"
                step="0.01"
                min="0"
                max="4.5"
                value={voltsMinInput}
                onChange={(e) => setVoltsMinInput(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="voltsMaxInput">Volts max (full scale)</label>
              <input
                id="voltsMaxInput"
                type="number"
                step="0.01"
                min="0.5"
                max="5.5"
                value={voltsMaxInput}
                onChange={(e) => setVoltsMaxInput(e.target.value)}
              />
            </div>
          </div>
          <div className="row between">
            <button
              type="button"
              disabled={typeof state?.pressure_volts !== "number"}
              onClick={() => {
                if (typeof state?.pressure_volts === "number") {
                  setVoltsMinInput(state.pressure_volts.toFixed(3));
                }
              }}
            >
              Use live V as zero
            </button>
            <button
              type="button"
              className="primary"
              disabled={saving}
              onClick={() =>
                void applyPatch(
                  {
                    pressure_volts_min: Number(voltsMinInput),
                    pressure_volts_max: Number(voltsMaxInput),
                  },
                  "Saved pressure transducer voltage span.",
                )
              }
            >
              Save pressure
            </button>
          </div>
        </div>

        {/* Guided brew flow calibration */}
        <div className="cal-box">
          <h3>Brew Flow Calibration</h3>
          <div className="hint">
            Active: <strong>{fmt(cal?.values.brew_flow_ml_s, 2)} ml/s</strong>. Place a cup on a
            scale, run a timed pour, then enter measured millilitres.
          </div>
          <div className="control-grid">
            <div className="field">
              <label htmlFor="flowSecInput">Test duration (s)</label>
              <input
                id="flowSecInput"
                type="number"
                step="1"
                min="1"
                max="60"
                value={flowSeconds}
                onChange={(e) => setFlowSeconds(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="measuredMlInput">Measured yield (ml)</label>
              <input
                id="measuredMlInput"
                type="number"
                step="0.1"
                min="0.1"
                placeholder="e.g. 11.5"
                value={measuredMl}
                onChange={(e) => setMeasuredMl(e.target.value)}
              />
            </div>
          </div>
          <div className="row between">
            {pouringNow ? (
              <button
                type="button"
                className="danger"
                onClick={() => void apiPost("/drinks/cancel").then(onUpdated)}
              >
                Stop pour ({fmt(pour?.elapsed_s, 1)} s)
              </button>
            ) : (
              <button
                type="button"
                disabled={tankBlocked}
                onClick={() => void runFlowTest()}
              >
                Run {flowSeconds} s pour
              </button>
            )}
            <button
              type="button"
              className="primary"
              disabled={saving || computedFlow === null}
              onClick={() => {
                if (computedFlow !== null) {
                  void applyPatch(
                    { brew_flow_ml_s: computedFlow },
                    `Saved brew flow rate: ${computedFlow.toFixed(2)} ml/s.`,
                  );
                }
              }}
            >
              {computedFlow !== null
                ? `Save ${computedFlow.toFixed(2)} ml/s`
                : "Save flow rate"}
            </button>
          </div>
        </div>

        {/* Guided grinder calibration */}
        <div className="cal-box">
          <h3>Grinder Calibration</h3>
          <div className="hint">
            Active: <strong>{fmt(cal?.values.grind_rate_g_s, 2)} g/s</strong>. Grind into a cup on a
            0.1 g scale, then enter the measured weight.
          </div>
          <div className="control-grid">
            <div className="field">
              <label htmlFor="grindSecInput">Test duration (s)</label>
              <input
                id="grindSecInput"
                type="number"
                step="1"
                min="1"
                max="30"
                value={grindSeconds}
                onChange={(e) => setGrindSeconds(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="measuredGramsInput">Measured dose (g)</label>
              <input
                id="measuredGramsInput"
                type="number"
                step="0.1"
                min="0.1"
                placeholder="e.g. 15.2"
                value={measuredGrams}
                onChange={(e) => setMeasuredGrams(e.target.value)}
              />
            </div>
          </div>
          <div className="row between">
            {grindingNow ? (
              <button
                type="button"
                className="danger"
                onClick={() => void apiPost("/grinder/cancel").then(onUpdated)}
              >
                Stop grind ({fmt(grind?.elapsed_s, 1)} s)
              </button>
            ) : (
              <button
                type="button"
                disabled={grinderDisabled}
                onClick={() => void runGrindTest()}
              >
                Run {grindSeconds} s grind
              </button>
            )}
            <button
              type="button"
              className="primary"
              disabled={saving || computedGrind === null}
              onClick={() => {
                if (computedGrind !== null) {
                  void applyPatch(
                    { grind_rate_g_s: computedGrind },
                    `Saved grind rate: ${computedGrind.toFixed(2)} g/s.`,
                  );
                }
              }}
            >
              {computedGrind !== null
                ? `Save ${computedGrind.toFixed(2)} g/s`
                : "Save grind rate"}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
