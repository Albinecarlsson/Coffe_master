import {
  CategoryScale,
  Chart,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Title,
  Tooltip,
} from "chart.js";
import { useEffect, useRef } from "react";
import type { TelemetryPoint } from "../api/types";

Chart.register(
  CategoryScale,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Legend,
  Tooltip,
  Title,
);

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

interface TelemetryChartProps {
  points: TelemetryPoint[];
}

export function TelemetryChart({ points }: TelemetryChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart<"line", (number | null)[], string> | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const chart = new Chart<"line", (number | null)[], string>(ctx, {
      type: "line",
      data: {
        labels: [],
        datasets: [
          {
            label: "Temp (°C)",
            data: [],
            yAxisID: "yTemp",
            tension: 0.2,
            pointRadius: 0,
            borderColor: "#e8b071",
            backgroundColor: "rgba(232,176,113,0.14)",
            borderWidth: 2,
          },
          {
            label: "Setpoint (°C)",
            data: [],
            yAxisID: "yTemp",
            tension: 0.2,
            pointRadius: 0,
            borderColor: "#e8695c",
            backgroundColor: "rgba(232,105,92,0.12)",
            borderWidth: 2,
          },
          {
            label: "Heater (0..1)",
            data: [],
            yAxisID: "yUnit",
            tension: 0.2,
            pointRadius: 0,
            borderColor: "#7cc48c",
            backgroundColor: "rgba(124,196,140,0.12)",
            borderWidth: 2,
          },
          {
            label: "Valve (0..1)",
            data: [],
            yAxisID: "yUnit",
            tension: 0.2,
            pointRadius: 0,
            borderColor: "#8fa6d8",
            backgroundColor: "rgba(143,166,216,0.12)",
            borderWidth: 2,
          },
          {
            label: "Pressure (bar)",
            data: [],
            yAxisID: "yBar",
            tension: 0.2,
            pointRadius: 0,
            borderColor: "#6ec7c9",
            backgroundColor: "rgba(110,199,201,0.12)",
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: {
          legend: { labels: { color: "#f4ece3" } },
          tooltip: { enabled: true },
        },
        scales: {
          x: {
            ticks: { color: "#bda895" },
            grid: { color: "rgba(255,240,220,0.06)" },
          },
          yTemp: {
            position: "left",
            ticks: { color: "#bda895" },
            grid: { color: "rgba(255,240,220,0.06)" },
            title: { display: true, text: "°C", color: "#bda895" },
          },
          yUnit: {
            position: "right",
            min: 0,
            max: 1,
            ticks: { color: "#8fa6d8" },
            grid: { drawOnChartArea: false },
          },
          yBar: {
            position: "right",
            min: 0,
            max: 16,
            ticks: { color: "#6ec7c9" },
            grid: { drawOnChartArea: false },
          },
        },
      },
    });

    chartRef.current = chart;
    return () => {
      chart.destroy();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || points.length === 0) return;

    const t0 = points[0].ts;
    chart.data.labels = points.map((p) => (p.ts - t0).toFixed(1));
    chart.data.datasets[0].data = points.map((p) => p.temp_c);
    chart.data.datasets[1].data = points.map((p) => p.setpoint_c);
    chart.data.datasets[2].data = points.map((p) => clamp01(p.heater_power));
    chart.data.datasets[3].data = points.map((p) => clamp01(p.valve_open));
    chart.data.datasets[4].data = points.map((p) => (p.pressure_ok ? p.pressure_bar : null));
    chart.update();
  }, [points]);

  return (
    <div className="chart-box">
      <canvas ref={canvasRef} />
    </div>
  );
}
