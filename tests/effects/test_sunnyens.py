"""Regression tests for `sunnyens` (Tone knob smoothing)."""
from __future__ import annotations
import unittest
from tests.effects._helpers import measure_sweep_click_ratio

class TestSolina(unittest.TestCase):
    def test_tone_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio("sunnyens", "Tone", 0, 100, base_params={"Mix": 100}, freq_hz=2500.0)
        self.assertLess(max_jump, max(steady * 2.2, 0.04), f"sunnyens Tone clicked: jump={max_jump:.4f}, steady={steady:.4f}")

if __name__ == "__main__":
    unittest.main()
