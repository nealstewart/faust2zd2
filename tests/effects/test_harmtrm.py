"""Regression tests for `harmtrm` (Xover knob smoothing)."""
from __future__ import annotations
import unittest
from tests.effects._helpers import measure_sweep_click_ratio

class TestHarmTrm(unittest.TestCase):
    def test_xover_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio("harmtrm", "Xover", 0, 100, base_params={"Mode": "HARM", "Depth": 100, "Spread": 0}, freq_hz=600.0)
        self.assertLess(max_jump, max(steady * 2.5, 0.03), f"harmtrm Xover clicked: jump={max_jump:.4f}, steady={steady:.4f}")

if __name__ == "__main__":
    unittest.main()
