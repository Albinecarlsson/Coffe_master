"""Timed dosing for the Isomac Brio's built-in burr grinder.

The Brio has no load cell under the portafilter fork yet, so a dose in grams is
converted into motor seconds using ``grind_rate_g_s`` — measure it once by
timing a grind onto a 0.1 g scale. When a load cell is fitted (Phase 5 in
docs/renovation.md), this is the one service that has to change to cut off on
weight while keeping ``max_grind_s`` as the safety backstop.
"""

from __future__ import annotations

import contextlib
import threading
from collections.abc import Callable
from dataclasses import dataclass

from espresso_mod.domain.clock import Clock, SystemClock
from espresso_mod.domain.grinder import GrindPreset, dose_duration_s
from espresso_mod.hal.base import GrinderActuator
from espresso_mod.services.pacing import wait_until


@dataclass
class GrindState:
    state: str = "idle"  # idle | grinding | done | canceled | error
    preset: str | None = None
    target_g: float = 0.0
    target_s: float = 0.0
    rate_g_s: float = 0.0
    started_ts: float = 0.0
    ended_ts: float = 0.0
    message: str | None = None
    # Derived from the clock in `status()`, never stored.
    elapsed_s: float = 0.0
    delivered_g: float = 0.0


class GrinderService:
    """Runs the grinder motor for a measured dose, then stops.

    Safety:
        The motor is switched off on completion, on cancel, on error and by
        :meth:`stop`. Every request is bounded by ``max_grind_s`` before the
        motor is energised, so a mistyped dose or bad calibration cannot run
        the burrs indefinitely.
    """

    def __init__(
        self,
        actuator: GrinderActuator,
        *,
        grind_rate_g_s: float = 1.5,
        max_grind_s: float = 30.0,
        clock: Clock | None = None,
        on_finish: Callable[[], None] | None = None,
    ) -> None:
        if grind_rate_g_s <= 0.0:
            raise ValueError(f"grind_rate_g_s must be positive, got {grind_rate_g_s}")
        if max_grind_s <= 0.0:
            raise ValueError(f"max_grind_s must be positive, got {max_grind_s}")

        self.actuator = actuator
        self.grind_rate_g_s = float(grind_rate_g_s)
        self.max_grind_s = float(max_grind_s)
        self._clock: Clock = clock or SystemClock()
        self._on_finish = on_finish

        self._lock = threading.Lock()
        self._state = GrindState()
        self._thread: threading.Thread | None = None
        self._cancel = False

    def status(self) -> GrindState:
        with self._lock:
            state = GrindState(**self._state.__dict__)

        if state.started_ts > 0.0:
            end = state.ended_ts if state.ended_ts > 0.0 else self._clock.now()
            state.elapsed_s = max(0.0, end - state.started_ts)
            state.delivered_g = min(state.target_g, state.elapsed_s * state.rate_g_s)
        return state

    def duration_s(self, grams: float) -> float:
        """Seconds the motor must run to deliver ``grams`` of coffee."""
        return dose_duration_s(grams, self.grind_rate_g_s, max_grind_s=self.max_grind_s)

    def max_grams(self) -> float:
        """Largest dose accepted under ``max_grind_s`` at the current rate."""
        return self.grind_rate_g_s * self.max_grind_s

    def set_grind_rate_g_s(self, grind_rate_g_s: float) -> None:
        """Update the calibrated grind rate live."""
        if grind_rate_g_s <= 0.0:
            raise ValueError(f"grind_rate_g_s must be positive, got {grind_rate_g_s}")
        with self._lock:
            self.grind_rate_g_s = float(grind_rate_g_s)

    def start(self, grams: float, *, preset: str = "custom") -> float:
        """Start grinding ``grams`` in the background, returning planned seconds."""
        duration = self.duration_s(grams)
        return self._start_run(grams=float(grams), duration=duration, preset=preset)

    def start_timed(self, duration_s: float, *, preset: str = "calibration") -> float:
        """Start a timed calibration grind bounded by ``max_grind_s``."""
        duration = float(duration_s)
        if duration <= 0.0:
            raise ValueError(f"duration_s must be positive, got {duration_s}")
        if duration > self.max_grind_s:
            raise ValueError(
                f"Calibration grind {duration:.2f} s exceeds max_grind_s ({self.max_grind_s:.1f} s)"
            )
        grams = duration * self.grind_rate_g_s
        return self._start_run(grams=grams, duration=duration, preset=preset)

    def _start_run(self, *, grams: float, duration: float, preset: str) -> float:
        with self._lock:
            if self._state.state == "grinding":
                raise RuntimeError("Grinder is already running")
            self._state = GrindState(
                state="grinding",
                preset=preset,
                target_g=grams,
                target_s=duration,
                rate_g_s=self.grind_rate_g_s,
                started_ts=self._clock.now(),
            )
            self._cancel = False

        self._thread = threading.Thread(target=self._run, args=(grams, duration), daemon=True)
        self._thread.start()
        return duration

    def start_preset(self, preset: GrindPreset) -> float:
        """Start one of the catalogue presets."""
        return self.start(preset.grams, preset=preset.key)

    def cancel(self) -> None:
        with self._lock:
            if self._state.state != "grinding":
                return
            self._cancel = True

    def stop(self, timeout: float = 1.0) -> None:
        """Cancel any grind, wait for it to unwind, and ensure the motor is off."""
        self.cancel()
        if self._thread is not None:
            self._thread.join(timeout=timeout)
        self._stop_motor()

    # ---- internals ----

    def _run(self, grams: float, duration: float) -> None:
        try:
            self.actuator.set_on(True)
            deadline = self._clock.now() + duration
            if not wait_until(self._clock, deadline, self._is_canceled):
                self._finish("canceled", "Canceled by user")
                return
            self._finish("done", f"Ground {grams:.1f} g")
        except Exception as e:  # noqa: BLE001
            self._finish("error", f"{type(e).__name__}: {e}")
        finally:
            self._stop_motor()
            if self._on_finish is not None:
                with contextlib.suppress(Exception):
                    self._on_finish()

    def _is_canceled(self) -> bool:
        with self._lock:
            return bool(self._cancel)

    def _finish(self, state: str, message: str | None) -> None:
        with self._lock:
            self._state.state = state
            self._state.message = message
            self._state.ended_ts = self._clock.now()

    def _stop_motor(self) -> None:
        # Stopping must never raise: callers run this from `finally` and from
        # shutdown, where an exception would skip cutting the heater.
        with contextlib.suppress(Exception):
            self.actuator.set_on(False)
