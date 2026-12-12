const RING_LEN = 113.1;

export type RingTone = "ok" | "warn" | "bad";

interface TempRingProps {
  pct: number;
  tone: RingTone;
  tempLabel: string;
  wrapClassName?: string;
}

export function TempRing({ pct, tone, tempLabel, wrapClassName = "ring-wrap" }: TempRingProps) {
  const clamped = Math.max(0, Math.min(1, pct));
  const offset = RING_LEN * (1 - clamped);

  return (
    <div className={wrapClassName}>
      <svg className={`ring ${tone}`} viewBox="0 0 44 44" aria-hidden="true">
        <circle className="track" cx="22" cy="22" r="18" />
        <circle
          className="fill"
          cx="22"
          cy="22"
          r="18"
          style={{ strokeDashoffset: offset }}
        />
      </svg>
      <div className="ring-label">
        <span className="ring-temp">{tempLabel}</span>
        <span className="unit">°C</span>
      </div>
    </div>
  );
}
