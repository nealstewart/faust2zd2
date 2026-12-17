"""Regression tests for `playgold` (D2 Lv wet_norm smoothing & SPU drv_pre/drv_post)."""

from __future__ import annotations

import unittest

from tests.effects._helpers import measure_sweep_click_ratio


class TestPlayGold(unittest.TestCase):
    def test_d2_lv_wet_norm_smoothed(self) -> None:
        """Sweeping D2 Lv must not click on unsmoothed wet_norm in burrow.lib."""
        max_jump, steady = measure_sweep_click_ratio(
            "playgold",
            "D2 Lv",
            0,
            100,
            base_params={"Route": "PAR", "Time": 30, "Fdbk": 0, "SPU": 50, "Mix": 100, "Level": 80},
            freq_hz=440.0,
            warmup_blocks=300,
        )
        self.assertLess(
            max_jump,
            max(steady * 2.2, 0.03),
            f"playgold D2 Lv clicked (unsmoothed wet_norm): jump={max_jump:.4f}, steady={steady:.4f}",
        )


if __name__ == "__main__":
    unittest.main()
