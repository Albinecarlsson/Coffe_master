import type { KioskStatus } from "../api/types";
import { CupGraphic } from "./CupGraphic";
import { type RingTone, TempRing } from "./TempRing";

interface AttractOverlayProps {
  show: boolean;
  now: Date;
  status: KioskStatus | null;
  onWake: () => void;
}

export function AttractOverlay({ show, now, status, onWake }: AttractOverlayProps) {
  const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const dateStr = now.toLocaleDateString([], {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  let tempLabel = "--";
  let ringTone: RingTone = "warn";
  let ringPct = 0;
  let lineText = "";
  let lineTone: RingTone = "warn";

  if (status) {
    const tankMissing = !status.tank_ok && /no tank/i.test(status.tank_fault || "");
    const tankFault = !status.tank_ok && !tankMissing;
    const tankEmpty = status.tank_ok && status.tank_has_water === false;

    tempLabel = status.temp_ok ? status.temp_c.toFixed(1) : "--";
    if (status.control_error) {
      lineText = "Control fault";
      lineTone = "bad";
      ringTone = "bad";
      ringPct = 1;
    } else if (!status.temp_ok) {
      lineText = status.temp_fault || "No temperature reading";
      lineTone = "bad";
      ringTone = "bad";
      ringPct = 0;
    } else if (tankFault) {
      lineText = status.tank_fault || "Tank sensor fault";
      lineTone = "bad";
      ringTone = "bad";
      ringPct = 0;
    } else if (tankEmpty) {
      lineText = "Refill water tank · heater off";
      lineTone = "bad";
      ringTone = "bad";
      ringPct = 0;
    } else if (status.ready) {
      lineText = `Ready at ${status.setpoint_c.toFixed(0)} °C`;
      lineTone = "ok";
      ringTone = "ok";
      ringPct = 1;
    } else {
      const delta = status.setpoint_c - status.temp_c;
      lineText = `Warming · ${delta > 0 ? "+" : ""}${delta.toFixed(1)} °C to go`;
      lineTone = "warn";
      ringTone = "warn";
      const span = Math.max(1, status.setpoint_c - 20);
      ringPct = Math.max(0, Math.min(1, (status.temp_c - 20) / span));
    }
  }

  return (
    <div
      id="attract"
      className={`attract${show ? " show" : ""}`}
      aria-hidden={!show}
      onClick={onWake}
    >
      <div className="attract-inner">
        <div className="attract-mark">Brio</div>
        <div className="attract-clock">{timeStr}</div>
        <div className="attract-date">{dateStr}</div>

        <div className="attract-cup" aria-hidden="true">
          <span className="wisp w1" />
          <span className="wisp w2" />
          <span className="wisp w3" />
          <div className="cup-holder">
            <CupGraphic level={0} />
          </div>
        </div>

        <div className="attract-temp">
          <TempRing
            pct={ringPct}
            tone={ringTone}
            tempLabel={tempLabel}
            wrapClassName="attract-ring-wrap"
          />
          <div className={`attract-status ${lineTone}`}>{lineText}</div>
        </div>

        <div className="attract-hint">Tap anywhere to start</div>
      </div>
    </div>
  );
}
