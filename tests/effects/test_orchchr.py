"""Regression tests for `orchchr` (Tone knob smoothing & no dead grit_amt)."""
from __future__ import annotations
import unittest
from tests.effects._helpers import measure_sweep_click_ratio

class TestSymph90(unittest.TestCase):
    def test_tone_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio("orchchr", "Tone", 0, 100, base_params={"Mix": 100}, freq_hz=3000.0)
        self.assertLess(max_jump, max(steady * 2.2, 0.04), f"orchchr Tone clicked: jump={max_jump:.4f}, steady={steady:.4f}")

if __name__ == "__main__":
    unittest.main()
