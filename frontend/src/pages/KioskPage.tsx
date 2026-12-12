import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, apiGet, apiPost } from "../api/client";
import type {
  DrinkList,
  DrinkOut,
  GrindConfigOut,
  GrindPresetOut,
  HistoryEntry,
  HistoryResponse,
  KioskStatus,
} from "../api/types";
import { AttractOverlay } from "../components/AttractOverlay";
import { CupGraphic } from "../components/CupGraphic";
import { GrinderBar } from "../components/GrinderBar";
import { GrindOverlay } from "../components/GrindOverlay";
import { PourOverlay } from "../components/PourOverlay";
import { RecentHistory } from "../components/RecentHistory";
import { type RingTone, TempRing } from "../components/TempRing";
import { Toast, type ToastData } from "../components/Toast";

const ATTRACT_AFTER_MS = 60_000;

interface OverlayBanner {
  show: boolean;
  label: string;
  tone: "live" | "done" | "stopped";
}

interface KioskPageProps {
  onNavigate: (to: string) => void;
}

function greetingFor(hour: number): string {
  if (hour < 5) return "Late shift";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function KioskPage({ onNavigate }: KioskPageProps) {
  const [drinks, setDrinks] = useState<DrinkOut[]>([]);
  const [brewFlow, setBrewFlow] = useState<number | null>(null);
  const [grindEnabled, setGrindEnabled] = useState(true);
  const [grindPresets, setGrindPresets] = useState<GrindPresetOut[]>([]);
  const [customGrams, setCustomGrams] = useState(18.0);
  const [maxGrindGrams, setMaxGrindGrams] = useState(45.0);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [status, setStatus] = useState<KioskStatus | null>(null);
  const [offline, setOffline] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [toast, setToast] = useState<ToastData | null>(null);
  const [attractShown, setAttractShown] = useState(false);

  const [pourBanner, setPourBanner] = useState<OverlayBanner>({
    show: false,
    label: "Brewing",
    tone: "live",
  });
  const [grindBanner, setGrindBanner] = useState<OverlayBanner>({
    show: false,
    label: "Grinding",
    tone: "live",
  });

  const busyRef = useRef(false);
  const prevPourStateRef = useRef("idle");
  const prevGrindStateRef = useRef("idle");
  const pourHideAtRef = useRef(0);
  const grindHideAtRef = useRef(0);
  const lastInteractionRef = useRef(Date.now());
  const toastTimerRef = useRef<number | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.title = "Brio · Coffee";
  }, []);

  const hideToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (message: string, onRetry?: () => void, retryLabel = "Pour anyway") => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      setToast({ message, onRetry, retryLabel });
      if (!onRetry) {
        toastTimerRef.current = window.setTimeout(() => {
          setToast(null);
          toastTimerRef.current = null;
        }, 4500);
      }
    },
    [],
  );

  const loadHistory = useCallback(async () => {
    try {
      const body = await apiGet<HistoryResponse>("/history?limit=6");
      setHistory(body.entries);
    } catch {
      // History is an observer; ignore transient poll errors.
    }
  }, []);

  const refresh = useCallback(async (): Promise<boolean> => {
    try {
      const next = await apiGet<KioskStatus>("/kiosk/status");
      setStatus(next);
      setOffline(false);

      // Pour overlay state machine
      const pState = next.pour.state;
      const prevPour = prevPourStateRef.current;
      prevPourStateRef.current = pState;
      let pourVisible = false;

      if (pState === "pouring") {
        pourHideAtRef.current = 0;
        pourVisible = true;
        setPourBanner({ show: true, label: "Brewing", tone: "live" });
      } else if (prevPour === "pouring") {
        pourHideAtRef.current = Date.now() + (pState === "done" ? 2600 : 4200);
        const label =
          pState === "done" ? "Done" : pState === "canceled" ? "Stopped" : "Error";
        pourVisible = true;
        setPourBanner({
          show: true,
          label,
          tone: pState === "done" ? "done" : "stopped",
        });
        void loadHistory();
      } else if (pourHideAtRef.current && Date.now() < pourHideAtRef.current) {
        pourVisible = true;
      } else {
        pourHideAtRef.current = 0;
        setPourBanner((cur) => (cur.show ? { ...cur, show: false } : cur));
      }

      // Grind overlay state machine
      const gState = next.grind.state;
      const prevGrind = prevGrindStateRef.current;
      prevGrindStateRef.current = gState;
      let grindVisible = false;

      if (gState === "grinding") {
        grindHideAtRef.current = 0;
        grindVisible = true;
        setGrindBanner({ show: true, label: "Grinding", tone: "live" });
      } else if (prevGrind === "grinding") {
        grindHideAtRef.current = Date.now() + (gState === "done" ? 2200 : 3800);
        const label =
          gState === "done" ? "Done" : gState === "canceled" ? "Stopped" : "Error";
        grindVisible = true;
        setGrindBanner({
          show: true,
          label,
          tone: gState === "done" ? "done" : "stopped",
        });
      } else if (grindHideAtRef.current && Date.now() < grindHideAtRef.current) {
        grindVisible = true;
      } else {
        grindHideAtRef.current = 0;
        setGrindBanner((cur) => (cur.show ? { ...cur, show: false } : cur));
      }

      // Attract only when the screen is calm: no pour/grind card, no fault or low-water alert.
      const tankIssue =
        (next.tank_ok && next.tank_has_water === false) ||
        (!next.tank_ok && !/no tank/i.test(next.tank_fault || ""));
      const calm =
        !pourVisible && !grindVisible && !next.control_error && next.temp_ok && !tankIssue;
      const due = Date.now() - lastInteractionRef.current >= ATTRACT_AFTER_MS;
      if (due && calm) {
        setNow(new Date());
        setAttractShown(true);
      } else {
        setAttractShown(false);
      }

      return pState === "pouring" || gState === "grinding";
    } catch {
      setOffline(true);
      setAttractShown(false);
      return false;
    }
  }, [loadHistory]);

  // Initial loads
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const body = await apiGet<DrinkList>("/drinks");
        if (!active) return;
        setDrinks(body.drinks);
        setBrewFlow(body.brew_flow_ml_s);
      } catch (e) {
        if (active) {
          showToast(`Could not load drinks: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      try {
        const cfg = await apiGet<GrindConfigOut>("/grinder/presets");
        if (!active) return;
        setGrindEnabled(Boolean(cfg.enabled));
        setGrindPresets(cfg.presets);
        const maxG = Math.max(1.0, Math.floor(cfg.max_grams * 2) / 2);
        setMaxGrindGrams(maxG);
        setCustomGrams((prev) => Math.min(prev, maxG));
      } catch (e) {
        if (active) {
          showToast(`Could not load grinder: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (active) {
        void loadHistory();
      }
    })();
    return () => {
      active = false;
    };
  }, [loadHistory, showToast]);

  // Adaptive status polling loop
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      const fast = await refresh();
      if (cancelled) return;
      pollTimerRef.current = window.setTimeout(tick, fast ? 200 : 1000);
    };
    void tick();
    return () => {
      cancelled = true;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
      }
    };
  }, [refresh]);

  // Clock, relative timestamps & periodic history refresh
  useEffect(() => {
    const clockId = window.setInterval(() => setNow(new Date()), 5000);
    const histId = window.setInterval(() => void loadHistory(), 15_000);
    return () => {
      window.clearInterval(clockId);
      window.clearInterval(histId);
    };
  }, [loadHistory]);

  // Any touch, key or scroll wakes the idle clock
  const noteInteraction = useCallback(() => {
    lastInteractionRef.current = Date.now();
    setAttractShown(false);
  }, []);

  useEffect(() => {
    document.addEventListener("pointerdown", noteInteraction, { passive: true });
    document.addEventListener("keydown", noteInteraction);
    document.addEventListener("wheel", noteInteraction, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", noteInteraction);
      document.removeEventListener("keydown", noteInteraction);
      document.removeEventListener("wheel", noteInteraction);
    };
  }, [noteInteraction]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // ---- Actions ----

  const pour = useCallback(
    async (key: string, force: boolean) => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        await apiPost(`/drinks/pour/${encodeURIComponent(key)}${force ? "?force=true" : ""}`);
        hideToast();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (e instanceof ApiError && e.status === 409 && !force && /not at/i.test(msg)) {
          showToast(msg, () => void pour(key, true), "Pour anyway");
        } else {
          showToast(msg);
        }
      } finally {
        busyRef.current = false;
        void refresh();
      }
    },
    [hideToast, refresh, showToast],
  );

  const cancelPour = useCallback(async () => {
    try {
      await apiPost("/drinks/cancel");
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
    void refresh();
  }, [refresh, showToast]);

  const grindPreset = useCallback(
    async (key: string, force: boolean) => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        await apiPost(`/grinder/grind/${encodeURIComponent(key)}${force ? "?force=true" : ""}`);
        hideToast();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (e instanceof ApiError && e.status === 409 && !force && /hopper|empty/i.test(msg)) {
          showToast(msg, () => void grindPreset(key, true), "Grind anyway");
        } else {
          showToast(msg);
        }
      } finally {
        busyRef.current = false;
        void refresh();
      }
    },
    [hideToast, refresh, showToast],
  );

  const grindCustom = useCallback(
    async (force: boolean) => {
      if (busyRef.current) return;
      busyRef.current = true;
      try {
        await apiPost(`/grinder/grind${force ? "?force=true" : ""}`, { grams: customGrams });
        hideToast();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (e instanceof ApiError && e.status === 409 && !force && /hopper|empty/i.test(msg)) {
          showToast(msg, () => void grindCustom(true), "Grind anyway");
        } else {
          showToast(msg);
        }
      } finally {
        busyRef.current = false;
        void refresh();
      }
    },
    [customGrams, hideToast, refresh, showToast],
  );

  const cancelGrind = useCallback(async () => {
    try {
      await apiPost("/grinder/cancel");
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
    void refresh();
  }, [refresh, showToast]);

  const adjustGrams = useCallback(
    (delta: number) => {
      setCustomGrams((prev) => {
        const next = Math.round((prev + delta) * 2) / 2;
        return Math.max(0.5, Math.min(maxGrindGrams, next));
      });
    },
    [maxGrindGrams],
  );

  // ---- Derived header state ----

  const tankMissing = Boolean(status && !status.tank_ok && /no tank/i.test(status.tank_fault || ""));
  const tankFault = Boolean(status && !status.tank_ok && !tankMissing);
  const tankEmpty = Boolean(status && status.tank_ok && status.tank_has_water === false);
  const tankBlocked = tankEmpty || tankFault;

  let tempLabel = "--";
  let pillText = "--";
  let pillTone: RingTone | "" = "";
  let pillTitle = "";
  let subText = "";
  let ringPct = 0;
  let ringTone: RingTone = "warn";

  if (offline) {
    pillText = "Offline";
    pillTone = "bad";
    subText = "Retrying…";
    ringPct = 0;
    ringTone = "bad";
  } else if (status) {
    tempLabel = status.temp_ok ? status.temp_c.toFixed(1) : "--";
    if (status.control_error) {
      pillText = "Control fault";
      pillTone = "bad";
      pillTitle = status.control_error;
      subText = status.control_error;
      ringPct = 1;
      ringTone = "bad";
    } else if (!status.temp_ok) {
      pillText = "Sensor fault";
      pillTone = "bad";
      subText = status.temp_fault || "No reading";
      ringPct = 0;
      ringTone = "bad";
    } else if (tankFault) {
      pillText = "Tank fault";
      pillTone = "bad";
      pillTitle = status.tank_fault || "";
      subText = status.tank_fault || "Heater off · check sensor";
      ringPct = 0;
      ringTone = "bad";
    } else if (tankEmpty) {
      pillText = "Refill water";
      pillTone = "bad";
      subText = "Tank low · heater off";
      ringPct = 0;
      ringTone = "bad";
    } else if (status.ready) {
      pillText = "Ready";
      pillTone = "ok";
      subText = `${status.setpoint_c.toFixed(0)} °C and holding`;
      ringPct = 1;
      ringTone = "ok";
    } else {
      const delta = status.setpoint_c - status.temp_c;
      pillText = "Warming";
      pillTone = "warn";
      subText = `${delta > 0 ? "+" : ""}${delta.toFixed(1)} °C to go`;
      const span = Math.max(1, status.setpoint_c - 20);
      ringPct = (status.temp_c - 20) / span;
      ringTone = "warn";
    }
  }

  const canPour =
    Boolean(status?.temp_ok) && !tankBlocked && status?.pour.state !== "pouring" && !offline;
  const clockStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const effectiveGrindEnabled = status ? status.grind.enabled : grindEnabled;

  return (
    <div className="kiosk-shell">
      <header className="kiosk-header">
        <div className="brand">
          <span className="wordmark">Brio</span>
          <span className="clock">{clockStr}</span>
        </div>
        <div className="status">
          <TempRing pct={ringPct} tone={ringTone} tempLabel={tempLabel} />
          <div className="status-text">
            <span className={`pill ${pillTone}`.trim()} role="status" title={pillTitle}>
              {pillText}
            </span>
            <span className="status-sub">{subText}</span>
          </div>
          <a
            className="nav-link"
            href="/"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigate("/");
              }
            }}
          >
            Engineer view
          </a>
        </div>
      </header>

      <main className="kiosk-main">
        <div className="hero">
          <p className="eyebrow">{greetingFor(now.getHours())}</p>
          <h1>What are you having?</h1>
        </div>

        {tankBlocked ? (
          <div className="tank-banner" role="alert">
            <div>
              <div className="tank-banner-title">
                {tankFault ? "Water tank sensor fault" : "Water tank low"}
              </div>
              <div className="tank-banner-detail">
                {tankFault
                  ? `${status?.tank_fault || "Sensor unreadable"} · Heater is off and brewing is disabled.`
                  : "Refill the 3.5 L water tank to resume heating and brewing. Heater is cut off for dry-fire protection."}
              </div>
            </div>
          </div>
        ) : null}

        <div id="drinks" className="drinks">
          {drinks.map((d) => (
            <button
              key={d.key}
              type="button"
              className="drink"
              data-key={d.key}
              disabled={!canPour}
              onClick={() => void pour(d.key, false)}
            >
              <div className="name">{d.name}</div>
              <div className="cup-slot">
                <CupGraphic level={Math.min(1, d.water_ml / 60)} />
              </div>
              <div className="desc">{d.description}</div>
              <div className="meta">
                <span className="chip">{d.water_ml.toFixed(0)} ml</span>
                <span className="chip quiet">{d.setpoint_c.toFixed(0)} °C</span>
              </div>
            </button>
          ))}
        </div>

        <GrinderBar
          enabled={effectiveGrindEnabled}
          presets={grindPresets}
          status={status?.grind ?? null}
          customGrams={customGrams}
          onAdjustGrams={adjustGrams}
          onGrindPreset={(key) => void grindPreset(key, false)}
          onGrindCustom={() => void grindCustom(false)}
        />

        <RecentHistory entries={history} drinks={drinks} nowEpochS={now.getTime() / 1000} />
      </main>

      <footer className="foot">
        <span className="note">
          {brewFlow !== null
            ? `Dosing is time based at ${brewFlow.toFixed(2)} ml/s · calibrate BREW_FLOW_ML_S against a scale.`
            : ""}
        </span>
        <span className="spec">Isomac Brio · 0.2 L boiler · 3.5 L tank</span>
      </footer>

      <AttractOverlay
        show={attractShown}
        now={now}
        status={status}
        onWake={noteInteraction}
      />

      <PourOverlay
        show={pourBanner.show}
        pour={status?.pour ?? null}
        drinks={drinks}
        label={pourBanner.label}
        tone={pourBanner.tone}
        pressureBar={status?.pressure_bar ?? null}
        pressureOk={Boolean(status?.pressure_ok)}
        onCancel={() => void cancelPour()}
      />

      <GrindOverlay
        show={grindBanner.show}
        grind={status?.grind ?? null}
        presets={grindPresets}
        label={grindBanner.label}
        tone={grindBanner.tone}
        onCancel={() => void cancelGrind()}
      />

      <Toast toast={toast} onDismiss={hideToast} />
    </div>
  );
}
