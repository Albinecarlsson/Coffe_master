"""Persistent store for user-calibrated overrides and live PID tuning.

Overrides live in a small JSON file under ``data/`` (``CALIBRATION_PATH``) and
layer on top of ``.env`` defaults at startup. Only keys that differ from the
``.env`` defaults are persisted, so resetting to defaults deletes the file and
restores baseline settings cleanly.
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any

from espresso_mod.domain.models import CalibrationState, CalibrationUpdate, CalibrationValues

_KNOWN_FIELDS = frozenset(CalibrationValues.model_fields)


class CalibrationStore:
    """Thread-safe JSON override store with strict bounds validation."""

    def __init__(self, path: str | Path, defaults: CalibrationValues) -> None:
        self.path = Path(path)
        self._defaults = defaults
        self._lock = threading.Lock()
        self._overrides: dict[str, float] = {}
        self._values: CalibrationValues = defaults
        self._load()

    def state(self) -> CalibrationState:
        with self._lock:
            return CalibrationState(
                values=self._values.model_copy(),
                defaults=self._defaults.model_copy(),
                overridden=sorted(self._overrides),
            )

    def values(self) -> CalibrationValues:
        with self._lock:
            return self._values.model_copy()

    def update(self, patch: CalibrationUpdate) -> CalibrationState:
        """Validate, persist and return updated calibration values."""
        changes = patch.model_dump(exclude_none=True)
        with self._lock:
            candidate_overrides = {**self._overrides, **changes}
            merged_data = {**self._defaults.model_dump(), **candidate_overrides}
            validated = CalibrationValues.model_validate(merged_data)

            # Drop keys that equal the .env default so ``overridden`` stays accurate.
            default_data = self._defaults.model_dump()
            normalized_overrides = {
                k: float(v)
                for k, v in validated.model_dump().items()
                if k in candidate_overrides and float(v) != float(default_data[k])
            }
            self._persist(normalized_overrides)
            self._overrides = normalized_overrides
            self._values = validated
            return CalibrationState(
                values=self._values.model_copy(),
                defaults=self._defaults.model_copy(),
                overridden=sorted(self._overrides),
            )

    def reset(self) -> CalibrationState:
        """Clear all overrides and restore ``.env`` defaults."""
        with self._lock:
            self._overrides = {}
            self._values = self._defaults
            if self.path.exists():
                self.path.unlink()
            return CalibrationState(
                values=self._values.model_copy(),
                defaults=self._defaults.model_copy(),
                overridden=[],
            )

    # ---- internals ----

    def _load(self) -> None:
        if not self.path.exists():
            return
        try:
            raw: Any = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        if not isinstance(raw, dict):
            return

        filtered: dict[str, float] = {}
        for key, value in raw.items():
            if key in _KNOWN_FIELDS and isinstance(value, (int, float)) and not isinstance(value, bool):
                filtered[key] = float(value)

        if not filtered:
            return

        try:
            merged = CalibrationValues.model_validate({**self._defaults.model_dump(), **filtered})
        except ValueError:
            return

        default_data = self._defaults.model_dump()
        self._overrides = {
            k: float(merged.model_dump()[k])
            for k in filtered
            if float(merged.model_dump()[k]) != float(default_data[k])
        }
        self._values = merged

    def _persist(self, overrides: dict[str, float]) -> None:
        if not overrides:
            if self.path.exists():
                self.path.unlink()
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(self.path.suffix + ".tmp")
        tmp.write_text(json.dumps(overrides, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        os.replace(tmp, self.path)
