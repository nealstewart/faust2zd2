"""Regression tests for `firecho` (smoothed delay Time without step clicks)."""

from __future__ import annotations

import unittest

from tests.effects._helpers import measure_sweep_click_ratio


class TestFirEcho(unittest.TestCase):
    def test_time_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio(
            "firecho",
            "Time",
            20,
            133,
            base_params={"FIR": "RAW", "Fdbk": 0, "SatWrap": 0, "HPF": 0, "Mix": 100, "Level": 80},
            freq_hz=233.0,
            warmup_blocks=300,
        )
        self.assertLess(
            max_jump,
            max(steady * 2.5, 0.03),
            f"firecho Time clicked: jump={max_jump:.4f}, steady={steady:.4f}",
        )


if __name__ == "__main__":
    unittest.main()
