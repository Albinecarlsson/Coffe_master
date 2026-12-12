import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GrinderBar } from "../components/GrinderBar";
import { PressureBar } from "../components/PressureBar";
import { RecentHistory } from "../components/RecentHistory";
import { DashboardPage } from "../pages/DashboardPage";
import { KioskPage } from "../pages/KioskPage";

vi.mock("../components/TelemetryChart", () => ({
  TelemetryChart: () => <div data-testid="telemetry-chart" />,
}));

afterEach(() => {
  vi.restoreAllMocks();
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

describe("Low-water tank interlock UI", () => {
  it("shows low-water alert, disables drinks and suppresses attract on KioskPage", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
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
      "/kiosk/status": {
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
      },
    });

    const { container } = render(<KioskPage onNavigate={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/Water tank low/i);
    });
    expect(screen.getByText("Refill water")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Espresso/i })).toBeDisabled();

    // Advance past ATTRACT_AFTER_MS (60 s) and verify attract stays suppressed.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(65_000);
    });
    const attract = container.querySelector("#attract") as HTMLElement;
    expect(attract.classList.contains("show")).toBe(false);
  });

  it("shows tank fault alert on KioskPage when enabled sensor faults", async () => {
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
      "/kiosk/status": {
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
        tank_has_water: null,
        tank_ok: false,
        tank_fault: "OSError: gpio read failed",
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
      },
    });

    render(<KioskPage onNavigate={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/Water tank sensor fault/i);
    });
    expect(screen.getByText("Tank fault")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Espresso/i })).toBeDisabled();
  });

  it("shows Tank: LOW, Control: HOLD (low water) and disables Start shot on DashboardPage", async () => {
    mockJsonFetch({
      "/shot/profiles": { profiles: ["classic_espresso"] },
      "/grinder/presets": {
        enabled: true,
        presets: [],
        grind_rate_g_s: 1.5,
        max_grind_s: 30,
        max_grams: 45,
      },
      "/state": {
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
      "/shot/status": {
        state: "idle",
        profile: null,
        step_index: 0,
        step_elapsed_s: 0,
        total_elapsed_s: 0,
        message: null,
      },
      "/grinder/status": {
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
      "/telemetry": { points: [] },
    });

    render(<DashboardPage onNavigate={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/Low water/i);
    });
    expect(screen.getByText("Tank: LOW")).toBeInTheDocument();
    expect(screen.getByText("Control: HOLD (low water)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start shot" })).toBeDisabled();
  });
});
