"""Regression tests for `gnaw` (parallel Mix latency alignment & knob smoothing)."""

from __future__ import annotations

import unittest

from tests.effects._helpers import measure_sweep_click_ratio, measure_tone_gain_db


class TestGnaw(unittest.TestCase):
    def test_parallel_mix_has_no_hf_comb_notch(self) -> None:
        """At Mix=50 with Dist=0 and Fltr=0 (bright), HF tones must not suffer a 4x-halfband comb notch."""
        params = {"Dist": 0, "Fltr": 0, "Tight": 0, "Mix": 50, "Level": 80}
        ref_db = measure_tone_gain_db("gnaw", params, 1000.0, amp=0.03)
        hf_min = min(
            measure_tone_gain_db("gnaw", params, f, amp=0.03)
            for f in (7500.0, 8500.0, 9200.0, 10000.0)
        )
        self.assertGreater(
            hf_min - ref_db,
            -6.0,
            f"gnaw Mix=50 has HF comb notch: 1k={ref_db:.2f} dB, min_hf={hf_min:.2f} dB",
        )

    def test_mix_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio(
            "gnaw", "Mix", 0, 100, base_params={"Dist": 20, "Fltr": 20, "Level": 80}
        )
        self.assertLess(max_jump, max(steady * 2.5, 0.04), f"Mix zipper: jump={max_jump:.4f}, steady={steady:.4f}")


if __name__ == "__main__":
    unittest.main()
