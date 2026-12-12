import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GrinderBar } from "../components/GrinderBar";
import { PressureBar } from "../components/PressureBar";
import { RecentHistory } from "../components/RecentHistory";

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
