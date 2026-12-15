"""Regression tests for `badsamp` (audio-path Mix knob smoothing)."""
from __future__ import annotations
import unittest
from tests.effects._helpers import measure_sweep_click_ratio

class TestBadSamp(unittest.TestCase):
    def test_mix_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio(
            "badsamp", "Mix", 0, 100, base_params={"Drive": 50, "Corrupt": 0, "Pins": 0, "Fault": 0, "Sag": 0}
        )
        self.assertLess(max_jump, max(steady * 2.5, 0.03), f"badsamp Mix clicked: jump={max_jump:.4f}, steady={steady:.4f}")

if __name__ == "__main__":
    unittest.main()
