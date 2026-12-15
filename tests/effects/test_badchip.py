"""Regression tests for `badchip` (audio-path Mix knob smoothing)."""
from __future__ import annotations
import unittest
from tests.effects._helpers import measure_sweep_click_ratio

class TestBadXa(unittest.TestCase):
    def test_mix_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio(
            "badchip", "Mix", 0, 100, base_params={"Header": 20, "Gauss": 20, "Clock": 0, "Fault": 0, "Sag": 0}
        )
        self.assertLess(max_jump, max(steady * 2.5, 0.03), f"badchip Mix clicked: jump={max_jump:.4f}, steady={steady:.4f}")

if __name__ == "__main__":
    unittest.main()
