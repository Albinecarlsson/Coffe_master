import type { GrindPresetOut, GrindStatus } from "../api/types";

interface GrindOverlayProps {
  show: boolean;
  grind: GrindStatus | null;
  presets: GrindPresetOut[];
  label: string;
  tone: "live" | "done" | "stopped";
  onCancel: () => void;
}

export function GrindOverlay({
  show,
  grind,
  presets,
  label,
  tone,
  onCancel,
}: GrindOverlayProps) {
  const found = presets.find((p) => p.key === grind?.preset);
  const name = found
    ? found.name
    : grind?.preset === "custom"
      ? "Custom dose"
      : grind?.preset || "Grind";
  const delivered = grind?.delivered_g ?? 0;
  const target = grind?.target_g ?? 0;
  const elapsed = grind?.elapsed_s ?? 0;
  const targetS = grind?.target_s ?? 0;
  const pct = target > 0 ? Math.max(0, Math.min(1, delivered / target)) : 0;

  return (
    <div
      id="grindOverlay"
      className={`overlay${show ? " show" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Grind in progress"
      aria-hidden={!show}
    >
      <div className="pour-card">
        <div className="pour-top">
          <div>
            <div className="pour-name">{name}</div>
            <div className={`pour-state ${tone}`}>{label}</div>
          </div>
          <svg
            className={`grind-icon${tone === "live" ? " live" : ""}`}
            viewBox="0 0 64 64"
            aria-hidden="true"
          >
            <ellipse
              cx="32"
              cy="32"
              rx="18"
              ry="24"
              transform="rotate(-24 32 32)"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
            />
            <path
              d="M23 14c7 9 3 18 9 27 3 4 6 6 9 9"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </svg>
        </div>

        <div className="pour-numbers">
          <span className="big-num">{delivered.toFixed(1)}</span>
          <span className="of">/ {target.toFixed(1)} g</span>
        </div>
        <div className="track">
          <div style={{ width: `${(pct * 100).toFixed(1)}%` }} />
        </div>

        <div className="pour-foot">
          <span className="pour-time">
            {elapsed.toFixed(1)} / {targetS.toFixed(1)} s
          </span>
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
