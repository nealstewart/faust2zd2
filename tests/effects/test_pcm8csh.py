"""Regression tests for `pcm8csh` (smoothed Time/Mix & safe Bits=0 divide)."""

from __future__ import annotations

import unittest

from tests.effects._helpers import measure_sweep_click_ratio


class TestRf5cCrsh(unittest.TestCase):
    def test_time_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio(
            "pcm8csh",
            "Time",
            80,
            90,
            base_params={"Mode": "MONO", "Wrap": 0, "Bits": 0, "ClkJit": 0, "Tone": 80, "Mix": 100, "Level": 80},
            warmup_blocks=700,
        )
        self.assertLess(
            max_jump,
            max(steady * 3.0, 0.04),
            f"pcm8csh Time clicked: jump={max_jump:.4f}, steady={steady:.4f}",
        )

    def test_mix_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio(
            "pcm8csh",
            "Mix",
            0,
            100,
            base_params={"Mode": "MONO", "Time": 60, "Wrap": 0, "Bits": 0, "ClkJit": 0, "Tone": 80, "Level": 80},
            warmup_blocks=700,
        )
        self.assertLess(
            max_jump,
            max(steady * 3.0, 0.04),
            f"pcm8csh Mix clicked: jump={max_jump:.4f}, steady={steady:.4f}",
        )


if __name__ == "__main__":
    unittest.main()
