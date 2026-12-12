"""Grind presets and time-based dose arithmetic.

Pure data and maths: a preset is a target weight of coffee in grams. Turning
grams into motor seconds needs the grinder's calibrated output rate
(``grind_rate_g_s``), measured once by timing a grind onto a 0.1 g scale.

A hard time ceiling (``max_grind_s``) rejects any dose that would keep the
burrs running unreasonably long — for example, a mistyped request or a
misconfigured rate. When a load cell under the portafilter fork is fitted
(Phase 5 in docs/renovation.md), weight will become the primary cutoff and
this duration stays as the backstop.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class GrindPreset:
    """A selectable grind dose."""

    key: str
    name: str
    grams: float
    description: str


GRIND_PRESETS: dict[str, GrindPreset] = {
    preset.key: preset
    for preset in (
        GrindPreset("single", "Single", 9.0, "Single basket espresso dose"),
        GrindPreset("double", "Double", 18.0, "Double basket espresso dose"),
        GrindPreset("purge", "Purge", 2.0, "Clear stale grounds from the chute"),
    )
}


def dose_duration_s(
    grams: float,
    grind_rate_g_s: float,
    *,
    max_grind_s: float,
) -> float:
    """Seconds the grinder motor must run to deliver ``grams`` of coffee.

    Raises ``ValueError`` for non-positive inputs or if the resulting run would
    exceed ``max_grind_s``.
    """
    if grams <= 0.0:
        raise ValueError(f"grams must be positive, got {grams}")
    if grind_rate_g_s <= 0.0:
        raise ValueError(f"grind_rate_g_s must be positive, got {grind_rate_g_s}")
    if max_grind_s <= 0.0:
        raise ValueError(f"max_grind_s must be positive, got {max_grind_s}")

    duration = float(grams) / float(grind_rate_g_s)
    if duration > max_grind_s:
        raise ValueError(
            f"Dose {grams:.1f} g needs {duration:.1f} s, which exceeds "
            f"max_grind_s ({max_grind_s:.1f} s)"
        )
    return duration
