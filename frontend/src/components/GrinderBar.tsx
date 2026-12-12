import type { GrindPresetOut, GrindStatus } from "../api/types";

interface GrinderBarProps {
  enabled: boolean;
  presets: GrindPresetOut[];
  status: GrindStatus | null;
  customGrams: number;
  onAdjustGrams: (delta: number) => void;
  onGrindPreset: (key: string) => void;
  onGrindCustom: () => void;
}

export function GrinderBar({
  enabled,
  presets,
  status,
  customGrams,
  onAdjustGrams,
  onGrindPreset,
  onGrindCustom,
}: GrinderBarProps) {
  if (!enabled) return null;

  const running = status?.state === "grinding";
  const disabled = !enabled || running;

  let hopperText = "Hopper --";
  let hopperTone = "";
  let hopperTitle = "";

  if (status) {
    if (!status.hopper_ok) {
      const missing = /no hopper/i.test(status.hopper_fault || "");
      hopperText = missing ? "No hopper sensor" : "Hopper fault";
      hopperTitle = status.hopper_fault || "";
      if (!missing) hopperTone = "bad";
    } else if (status.hopper_has_beans) {
      hopperText = "Hopper OK";
      hopperTone = "ok";
    } else {
      hopperText = "Hopper empty";
      hopperTone = "warn";
    }
  }

  return (
    <section id="grinderBlock" className="grinder-block">
      <div className="grinder-head">
        <h2 className="section">Grinder</h2>
        <span className={`hopper-tag ${hopperTone}`.trim()} title={hopperTitle}>
          {hopperText}
        </span>
      </div>
      <div className="grinder-bar">
        <div className="grind-presets">
          {presets.map((p) => (
            <button
              key={p.key}
              type="button"
              className="grind-btn"
              data-preset={p.key}
              disabled={disabled}
              onClick={() => onGrindPreset(p.key)}
            >
              <span className="g-name">{p.name}</span>
              <span className="chip">{p.grams.toFixed(0)} g</span>
            </button>
          ))}
        </div>
        <div className="grind-custom" aria-label="Custom grind dose">
          <button
            type="button"
            className="step-btn"
            aria-label="Decrease dose"
            onClick={() => onAdjustGrams(-0.5)}
          >
            −
          </button>
          <span className="custom-grams">{customGrams.toFixed(1)} g</span>
          <button
            type="button"
            className="step-btn"
            aria-label="Increase dose"
            onClick={() => onAdjustGrams(0.5)}
          >
            +
          </button>
          <button
            type="button"
            className="grind-go"
            disabled={disabled}
            onClick={onGrindCustom}
          >
            Grind
          </button>
        </div>
      </div>
    </section>
  );
}
