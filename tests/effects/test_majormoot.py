"""Regression tests for `majormoot` (Mix & Mids knob smoothing)."""

from __future__ import annotations

import unittest

from tests.effects._helpers import measure_sweep_click_ratio


class TestBigMuff(unittest.TestCase):
    def test_mix_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio(
            "majormoot", "Mix", 0, 100, base_params={"Sust": 20, "Tone": 50, "Level": 80}
        )
        self.assertLess(max_jump, max(steady * 2.5, 0.04), f"Mix zipper: jump={max_jump:.4f}, steady={steady:.4f}")


if __name__ == "__main__":
    unittest.main()
