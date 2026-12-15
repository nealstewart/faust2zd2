"""Regression tests for `luxtdly` (smoothed Drive and Flutter knobs)."""

from __future__ import annotations

import unittest

from tests.effects._helpers import measure_sweep_click_ratio


class TestLuxTdly(unittest.TestCase):
    def test_drive_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio(
            "luxtdly",
            "Drive",
            10,
            95,
            base_params={"Mode": "SINGLE", "Format": "REEL", "Time": 50, "Fdbk": 20, "Flutter": 0, "Mix": 100, "Level": 80},
            warmup_blocks=300,
        )
        self.assertLess(
            max_jump,
            max(steady * 2.8, 0.03),
            f"luxtdly Drive clicked: jump={max_jump:.4f}, steady={steady:.4f}",
        )


if __name__ == "__main__":
    unittest.main()
