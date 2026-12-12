interface PressureBarProps {
  bar: number | null;
  ok: boolean;
  scaleLabels?: [string, string, string];
  title?: string;
}

export function PressureBar({
  bar,
  ok,
  scaleLabels = ["0", "8", "16"],
  title = "Brew pressure: 0–16 bar, mark at 9 bar",
}: PressureBarProps) {
  const valid = ok && bar !== null && Number.isFinite(bar);
  const pct = valid ? Math.max(0, Math.min(1, bar / 16)) : 0;
  const hot = valid && bar > 13;

  return (
    <div>
      <div className="pressure-track" title={title}>
        <div
          className={`pressure-fill${hot ? " hot" : ""}`}
          style={{ width: `${(pct * 100).toFixed(1)}%` }}
        />
        <div className="pressure-mark" />
      </div>
      <div className="pressure-scale">
        <span>{scaleLabels[0]}</span>
        <span>{scaleLabels[1]}</span>
        <span>{scaleLabels[2]}</span>
      </div>
    </div>
  );
}
