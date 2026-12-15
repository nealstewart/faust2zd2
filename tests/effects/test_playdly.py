"""Regression tests for `playdly` (smoothed delay Time without step clicks)."""

from __future__ import annotations

import unittest

from tests.effects._helpers import measure_sweep_click_ratio


class TestXaDly(unittest.TestCase):
    def test_time_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio(
            "playdly",
            "Time",
            80,
            90,
            base_params={"Mode": "ECHO", "Fdbk": 30, "Tone": 20, "Mod": 0, "Grit": 0, "Mix": 100, "Level": 80},
            warmup_blocks=700,
        )
        self.assertLess(
            max_jump,
            max(steady * 3.0, 0.04),
            f"playdly Time clicked: jump={max_jump:.4f}, steady={steady:.4f}",
        )


if __name__ == "__main__":
    unittest.main()
