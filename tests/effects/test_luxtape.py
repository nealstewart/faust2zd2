"""Regression tests for `luxtape` (smoothed Mix and Flutter knobs)."""

from __future__ import annotations

import unittest

from tests.effects._helpers import measure_sweep_click_ratio


class TestLuxTape(unittest.TestCase):
    def test_mix_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio(
            "luxtape",
            "Mix",
            0,
            100,
            base_params={"Format": "REEL", "Drive": 60, "Flutter": 0, "Hiss": 0, "Level": 80},
        )
        self.assertLess(
            max_jump,
            max(steady * 2.5, 0.03),
            f"luxtape Mix clicked: jump={max_jump:.4f}, steady={steady:.4f}",
        )

    def test_drive_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio(
            "luxtape",
            "Drive",
            10,
            95,
            base_params={"Format": "REEL", "Flutter": 0, "Hiss": 0, "Mix": 100, "Level": 80},
        )
        self.assertLess(
            max_jump,
            max(steady * 2.5, 0.03),
            f"luxtape Drive clicked: jump={max_jump:.4f}, steady={steady:.4f}",
        )


if __name__ == "__main__":
    unittest.main()
