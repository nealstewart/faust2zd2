"""Regression tests for `rotsaw` (Level/Mix knob smoothing)."""
from __future__ import annotations
import unittest
from tests.effects._helpers import measure_sweep_click_ratio

class TestRotSaw(unittest.TestCase):
    def test_level_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio("rotsaw", "Level", 20, 90, base_params={"Dist": 30, "Fault": 0, "Sag": 0})
        self.assertLess(max_jump, max(steady * 2.5, 0.03), f"rotsaw Level clicked: jump={max_jump:.4f}, steady={steady:.4f}")

if __name__ == "__main__":
    unittest.main()
