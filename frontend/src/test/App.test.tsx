import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CalibrationPanel } from "../components/CalibrationPanel";
import { GrinderBar } from "../components/GrinderBar";
import { PressureBar } from "../components/PressureBar";
import { RecentHistory } from "../components/RecentHistory";
import { useMachineStream } from "../hooks/useMachineStream";
import { DashboardPage } from "../pages/DashboardPage";
import { KioskPage } from "../pages/KioskPage";

vi.mock("../components/TelemetryChart", () => ({
  TelemetryChart: () => <div data-testid="telemetry-chart" />,
}));

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;

  url: string;
  readyState: number = FakeWebSocket.CONNECTING;
  sent: string[] = [];
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.(new Event("close") as CloseEvent);
  }

  emitOpen() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.(new Event("open"));
  }

  emitMessage(payload: unknown) {
    const raw = typeof payload === "string" ? payload : JSON.stringify(payload);
    this.onmessage?.(new MessageEvent("message", { data: raw }));
  }

  emitDisconnect() {
    this.readyState = FakeWebSocket.CLOSED;
    this.onerror?.(new Event("error"));
    this.onclose?.(new Event("close") as CloseEvent);
  }
}

const originalWebSocket = globalThis.WebSocket;

function installFakeWebSocket() {
  FakeWebSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeWebSocket);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  globalThis.WebSocket = originalWebSocket;
  FakeWebSocket.instances = [];
  vi.useRealTimers();
});

describe("GrinderBar", () => {
  const presets = [
    { key: "single", name: "Single", grams: 9, description: "Single" },
    { key: "double", name: "Double", grams: 18, description: "Double" },
    { key: "purge", name: "Purge", grams: 2, description: "Purge" },
  ];

  it("hides itself when grinder control is disabled", () => {
    const { container } = render(
      <GrinderBar
        enabled={false}
        presets={presets}
        status={null}
        customGrams={18}
        onAdjustGrams={vi.fn()}
        onGrindPreset={vi.fn()}
        onGrindCustom={vi.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders presets, hopper status and triggers callbacks", () => {
    const onAdjust = vi.fn();
    const onPreset = vi.fn();
    const onCustom = vi.fn();

    render(
      <GrinderBar
        enabled={true}
        presets={presets}
        status={{
          enabled: true,
          state: "idle",
          preset: null,
          target_g: 0,
          delivered_g: 0,
          target_s: 0,
          elapsed_s: 0,
          message: null,
          hopper_has_beans: true,
          hopper_ok: true,
          hopper_fault: null,
        }}
        customGrams={17.5}
        onAdjustGrams={onAdjust}
        onGrindPreset={onPreset}
        onGrindCustom={onCustom}
      />,
    );

    expect(screen.getByText("Hopper OK")).toBeInTheDocument();
    expect(screen.getByText("17.5 g")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Single/i }));
    expect(onPreset).toHaveBeenCalledWith("single");

    fireEvent.click(screen.getByRole("button", { name: "Increase dose" }));
    expect(onAdjust).toHaveBeenCalledWith(0.5);

    fireEvent.click(screen.getByRole("button", { name: "Grind" }));
    expect(onCustom).toHaveBeenCalledTimes(1);
  });

  it("disables grind triggers while grinding and warns when hopper is empty", () => {
    render(
      <GrinderBar
        enabled={true}
        presets={presets}
        status={{
          enabled: true,
          state: "grinding",
          preset: "double",
          target_g: 18,
          delivered_g: 6,
          target_s: 12,
          elapsed_s: 4,
          message: null,
          hopper_has_beans: false,
          hopper_ok: true,
          hopper_fault: null,
        }}
        customGrams={18}
        onAdjustGrams={vi.fn()}
        onGrindPreset={vi.fn()}
        onGrindCustom={vi.fn()}
      />,
    );

    expect(screen.getByText("Hopper empty")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Double/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Grind" })).toBeDisabled();
  });
});

describe("PressureBar", () => {
  it("highlights fill as hot above 13 bar and zeroes on fault", () => {
    const { container, rerender } = render(<PressureBar bar={14.2} ok={true} />);
    const fill = container.querySelector(".pressure-fill") as HTMLElement;
    expect(fill.classList.contains("hot")).toBe(true);
    expect(fill.style.width).not.toBe("0.0%");

    rerender(<PressureBar bar={9.0} ok={false} />);
    expect(fill.classList.contains("hot")).toBe(false);
    expect(parseFloat(fill.style.width)).toBe(0);
  });
});

describe("RecentHistory", () => {
  it("shows empty state and formats recorded pours with peak pressure", () => {
    const drinks = [
      { key: "espresso", name: "Espresso", description: "", water_ml: 30, setpoint_c: 93 },
    ];
    const { rerender } = render(
      <RecentHistory entries={[]} drinks={drinks} nowEpochS={1000} />,
    );
    expect(screen.getByText(/Nothing poured yet/i)).toBeInTheDocument();

    rerender(
      <RecentHistory
        entries={[
          {
            id: 1,
            finished_at: 940,
            kind: "drink",
            name: "espresso",
            state: "done",
            target_ml: 30,
            delivered_ml: 30,
            elapsed_s: 27,
            message: "Poured 30 ml",
            peak_bar: 9.2,
          },
        ]}
        drinks={drinks}
        nowEpochS={1000}
      />,
    );

    expect(screen.getByText("Espresso")).toBeInTheDocument();
    expect(screen.getByText(/30 ml · 9.2 bar · 1 min ago/)).toBeInTheDocument();
  });
});

function mockJsonFetch(routes: Record<string, unknown>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    const key = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    const body = key ? routes[key] : {};
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
}

describe("useMachineStream", () => {
  it("streams JSON pushes, reconnects with exponential backoff and cleans up", async () => {
    vi.useFakeTimers();
    installFakeWebSocket();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const { result, unmount } = renderHook(() =>
      useMachineStream<{ ok: boolean }>({
        path: "/ws/kiosk",
        initialDelayMs: 500,
        maxDelayMs: 2000,
      }),
    );

    expect(FakeWebSocket.instances).toHaveLength(1);
    const first = FakeWebSocket.instances[0];
    expect(first.url).toMatch(/\/ws\/kiosk$/);
    expect(result.current.status).toBe("connecting");
    expect(result.current.offline).toBe(false);

    act(() => {
      first.emitOpen();
      first.emitMessage({ ok: true });
      first.emitMessage("malformed-json");
    });
    expect(result.current.status).toBe("open");
    expect(result.current.data).toEqual({ ok: true });

    act(() => {
      result.current.refresh();
    });
    expect(first.sent).toEqual(['{"type":"refresh"}']);

    // Backend restart drops the socket -> offline, retries at 500ms then 1000ms.
    act(() => {
      first.emitDisconnect();
    });
    expect(result.current.offline).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(499);
    });
    expect(FakeWebSocket.instances).toHaveLength(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(FakeWebSocket.instances).toHaveLength(2);

    act(() => {
      FakeWebSocket.instances[1].emitDisconnect();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(999);
    });
    expect(FakeWebSocket.instances).toHaveLength(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(FakeWebSocket.instances).toHaveLength(3);

    // Reconnection succeeds and clears offline state.
    act(() => {
      FakeWebSocket.instances[2].emitOpen();
    });
    expect(result.current.offline).toBe(false);

    unmount();
    expect(FakeWebSocket.instances[2].readyState).toBe(FakeWebSocket.CLOSED);
    expect(errorSpy).not.toHaveBeenCalled();
  });
});

describe("Low-water tank interlock UI", () => {
  const lowWaterKioskStatus = {
    temp_c: 93.0,
    temp_ok: true,
    temp_fault: null,
    setpoint_c: 93.0,
    control_enabled: true,
    control_error: null,
    ready: false,
    pressure_bar: 0.0,
    pressure_ok: true,
    pressure_fault: null,
    tank_has_water: false,
    tank_ok: true,
    tank_fault: null,
    pour: {
      state: "idle",
      drink: null,
      target_ml: 0,
      delivered_ml: 0,
      elapsed_s: 0,
      message: null,
    },
    grind: {
      enabled: false,
      state: "disabled",
      preset: null,
      target_g: 0,
      delivered_g: 0,
      target_s: 0,
      elapsed_s: 0,
      message: null,
      hopper_has_beans: null,
      hopper_ok: false,
      hopper_fault: null,
    },
  };

  it("shows low-water alert, disables drinks and suppresses attract on KioskPage", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    installFakeWebSocket();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockJsonFetch({
      "/drinks": {
        drinks: [
          {
            key: "espresso",
            name: "Espresso",
            description: "Single shot",
            water_ml: 30,
            setpoint_c: 93,
          },
        ],
        brew_flow_ml_s: 1.1,
      },
      "/grinder/presets": {
        enabled: false,
        presets: [],
        grind_rate_g_s: 1.5,
        max_grind_s: 30,
        max_grams: 45,
      },
      "/history": { entries: [] },
    });

    const { container } = render(<KioskPage onNavigate={vi.fn()} />);

    const ws = FakeWebSocket.instances[0];
    act(() => {
      ws.emitOpen();
      ws.emitMessage(lowWaterKioskStatus);
    });

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/Water tank low/i);
      expect(screen.getByRole("button", { name: /Espresso/i })).toBeDisabled();
    });
    expect(screen.getByText("Refill water")).toBeInTheDocument();

    // Advance past ATTRACT_AFTER_MS (60 s) and verify attract stays suppressed.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(65_000);
      ws.emitMessage(lowWaterKioskStatus);
    });
    const attract = container.querySelector("#attract") as HTMLElement;
    expect(attract.classList.contains("show")).toBe(false);

    // Dropping the stream transitions to Offline without console errors.
    act(() => {
      ws.emitDisconnect();
    });
    expect(screen.getByText("Offline")).toBeInTheDocument();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("shows tank fault alert on KioskPage when enabled sensor faults", async () => {
    installFakeWebSocket();
    mockJsonFetch({
      "/drinks": {
        drinks: [
          {
            key: "espresso",
            name: "Espresso",
            description: "Single shot",
            water_ml: 30,
            setpoint_c: 93,
          },
        ],
        brew_flow_ml_s: 1.1,
      },
      "/grinder/presets": {
        enabled: false,
        presets: [],
        grind_rate_g_s: 1.5,
        max_grind_s: 30,
        max_grams: 45,
      },
      "/history": { entries: [] },
    });

    render(<KioskPage onNavigate={vi.fn()} />);

    const ws = FakeWebSocket.instances[0];
    act(() => {
      ws.emitOpen();
      ws.emitMessage({
        ...lowWaterKioskStatus,
        tank_has_water: null,
        tank_ok: false,
        tank_fault: "OSError: gpio read failed",
      });
    });

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/Water tank sensor fault/i);
      expect(screen.getByRole("button", { name: /Espresso/i })).toBeDisabled();
    });
    expect(screen.getByText("Tank fault")).toBeInTheDocument();
  });

  it("shows Tank: LOW, Control: HOLD (low water) and disables Start shot on DashboardPage", async () => {
    installFakeWebSocket();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockJsonFetch({
      "/shot/profiles": { profiles: ["classic_espresso"] },
      "/grinder/presets": {
        enabled: true,
        presets: [],
        grind_rate_g_s: 1.5,
        max_grind_s: 30,
        max_grams: 45,
      },
    });

    render(<DashboardPage onNavigate={vi.fn()} />);

    const ws = FakeWebSocket.instances[0];
    expect(ws.url).toMatch(/\/ws\/dashboard\?seconds=60$/);
    act(() => {
      ws.emitOpen();
      ws.emitMessage({
        state: {
          temp_c: 93.0,
          temp_ok: true,
          temp_fault: null,
          heater_power: 0.0,
          valve_open: 0.0,
          setpoint_c: 93.0,
          control_enabled: true,
          control_error: null,
          pressure_bar: 0.0,
          pressure_ok: true,
          pressure_fault: null,
          tank_has_water: false,
          tank_ok: true,
          tank_fault: null,
        },
        shot: {
          state: "idle",
          profile: null,
          step_index: 0,
          step_elapsed_s: 0,
          total_elapsed_s: 0,
          message: null,
        },
        grind: {
          enabled: true,
          state: "idle",
          preset: null,
          target_g: 0,
          delivered_g: 0,
          target_s: 0,
          elapsed_s: 0,
          message: null,
          hopper_has_beans: true,
          hopper_ok: true,
          hopper_fault: null,
        },
        telemetry: { points: [] },
      });
    });

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/Low water/i);
    });
    expect(screen.getByText("Tank: LOW")).toBeInTheDocument();
    expect(screen.getByText("Control: HOLD (low water)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start shot" })).toBeDisabled();

    // Disconnecting surfaces the offline reconnecting message with zero console errors.
    act(() => {
      ws.emitDisconnect();
    });
    expect(screen.getByText(/Offline \(reconnecting/i)).toBeInTheDocument();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});

describe("CalibrationPanel", () => {
  const defaultValues = {
    pid_kp: 0.08,
    pid_ki: 0.02,
    pid_kd: 0.01,
    brew_flow_ml_s: 1.1,
    grind_rate_g_s: 1.5,
    preinfusion_target_bar: 2.0,
    pressure_volts_min: 0.5,
    pressure_volts_max: 4.5,
  };

  it("displays live ADC volts, computes brew/grind rates, saves overrides and resets", async () => {
    const calls: Array<{ method: string; url: string; body: unknown }> = [];
    const onUpdated = vi.fn();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ method, url, body });

      if (url === "/calibration" && method === "GET") {
        return new Response(
          JSON.stringify({ values: defaultValues, defaults: defaultValues, overridden: [] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/calibration" && method === "PATCH") {
        const merged = { ...defaultValues, ...(body as Record<string, number>) };
        return new Response(
          JSON.stringify({
            values: merged,
            defaults: defaultValues,
            overridden: Object.keys(body as Record<string, number>),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/calibration/reset" && method === "POST") {
        return new Response(
          JSON.stringify({ values: defaultValues, defaults: defaultValues, overridden: [] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    render(
      <CalibrationPanel
        state={{
          temp_c: 93.0,
          temp_ok: true,
          temp_fault: null,
          heater_power: 0.2,
          valve_open: 0.0,
          setpoint_c: 93.0,
          control_enabled: true,
          control_error: null,
          pressure_bar: 0.0,
          pressure_ok: true,
          pressure_fault: null,
          pressure_volts: 0.512,
          pressure_adc_volts: 0.256,
          tank_has_water: true,
          tank_ok: true,
          tank_fault: null,
        }}
        pour={null}
        grind={null}
        tankBlocked={false}
        grinderDisabled={false}
        onUpdated={onUpdated}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Using defaults")).toBeInTheDocument();
    });
    expect(screen.getByText("0.512 V")).toBeInTheDocument();
    expect(screen.getByText("0.256 V")).toBeInTheDocument();

    // Use live sender voltage as zero point and save pressure calibration.
    fireEvent.click(screen.getByRole("button", { name: "Use live V as zero" }));
    expect((screen.getByLabelText("Volts min (0 bar)") as HTMLInputElement).value).toBe("0.512");

    // Compute and save brew flow rate from 12.5 ml in 10 s -> 1.25 ml/s.
    fireEvent.change(screen.getByLabelText("Measured yield (ml)"), { target: { value: "12.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save 1.25 ml/s" }));
    await waitFor(() => {
      expect(screen.getByText("1 override")).toBeInTheDocument();
    });
    expect(calls.some((c) => c.method === "PATCH" && c.url === "/calibration")).toBe(true);

    // Compute and save grinder rate from 16.0 g in 10 s -> 1.60 g/s.
    fireEvent.change(screen.getByLabelText("Measured dose (g)"), { target: { value: "16.0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save 1.60 g/s" }));
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === "PATCH" &&
            (c.body as Record<string, number>)?.grind_rate_g_s === 1.6,
        ),
      ).toBe(true);
    });

    // Reset to defaults restores baseline.
    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));
    await waitFor(() => {
      expect(screen.getByText("Using defaults")).toBeInTheDocument();
    });
    expect(onUpdated).toHaveBeenCalled();
  });
});
