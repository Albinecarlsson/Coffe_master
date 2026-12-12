import type { DrinkOut, PourStatus } from "../api/types";
import { CupGraphic } from "./CupGraphic";
import { PressureBar } from "./PressureBar";

interface PourOverlayProps {
  show: boolean;
  pour: PourStatus | null;
  drinks: DrinkOut[];
  label: string;
  tone: "live" | "done" | "stopped";
  pressureBar: number | null;
  pressureOk: boolean;
  onCancel: () => void;
}

export function PourOverlay({
  show,
  pour,
  drinks,
  label,
  tone,
  pressureBar,
  pressureOk,
  onCancel,
}: PourOverlayProps) {
  const drink = drinks.find((d) => d.key === pour?.drink);
  const name = drink ? drink.name : pour?.drink || "Pour";
  const delivered = pour?.delivered_ml ?? 0;
  const target = pour?.target_ml ?? 0;
  const elapsed = pour?.elapsed_s ?? 0;
  const pct = target > 0 ? Math.max(0, Math.min(1, delivered / target)) : 0;
  const validBar = pressureOk && pressureBar !== null && Number.isFinite(pressureBar);

  return (
    <div
      id="pourOverlay"
      className={`overlay${show ? " show" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Pour in progress"
      aria-hidden={!show}
    >
      <div className="pour-card">
        <div className="pour-top">
          <div>
            <div className="pour-name">{name}</div>
            <div className={`pour-state ${tone}`}>{label}</div>
          </div>
          <div className="pour-cup">
            <CupGraphic level={pct} />
          </div>
        </div>

        <div className="pour-numbers">
          <span className="big-num">{delivered.toFixed(1)}</span>
          <span className="of">/ {target.toFixed(0)} ml</span>
        </div>
        <div className="track">
          <div style={{ width: `${(pct * 100).toFixed(1)}%` }} />
        </div>

        <div className="pressure-block">
          <div className="pressure-head">
            <span className="pressure-label">Pressure</span>
            <span className="pressure-reading">
              {validBar ? pressureBar.toFixed(1) : "--"}
              <span className="unit"> bar</span>
            </span>
          </div>
          <PressureBar bar={pressureBar} ok={pressureOk} />
        </div>

        <div className="pour-foot">
          <span className="pour-time">{elapsed.toFixed(1)} s</span>
          {tone === "live" && (
            <button type="button" className="action danger" onClick={onCancel}>
              Stop
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
