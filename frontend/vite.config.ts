import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const API_ROUTES = [
  "/state",
  "/telemetry",
  "/control",
  "/valve",
  "/shot",
  "/drinks",
  "/kiosk/status",
  "/grinder",
  "/calibration",
  "/history",
  "/health",
];

const proxy: Record<string, string | { target: string; ws?: boolean }> = {
  ...Object.fromEntries(API_ROUTES.map((route) => [route, "http://127.0.0.1:8000"])),
  "/ws": { target: "http://127.0.0.1:8000", ws: true },
};

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: path.resolve(__dirname, "../src/espresso_mod/ui/dist"),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy,
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/test/setup.ts",
  },
});
