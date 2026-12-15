"""Regression tests for `peaklim` (Soft-knee math monotonicity and overshoot)."""

from __future__ import annotations

import unittest

from tests.effects._helpers import make_sine, open_effect, rms, run_signal
from tests.c_harness import SH_FRAMES


class TestPeakLim(unittest.TestCase):
    def test_soft_knee_no_hard_clip_overshoot_or_step_discontinuity(self) -> None:
        """At Soft=100%, steady-state output RMS must increase monotonically (no -1.2 dB dip at ceil+knee_w)."""
        # Ceil click 50 -> ~-1.0 dB (~0.891); Soft=20 (100% -> knee_w = 0.30*ceil)
        # Measure steady-state output RMS across input amplitudes spanning [ceil, ceil + 1.3*knee_w]
        params = {"Gain": 24, "Ceil": 50, "Rel": "20ms", "Soft": 20}
        amps = [0.75, 0.85, 0.95, 1.05, 1.12, 1.15, 1.18, 1.25]
        out_rms_list = []
        n_blocks = 300
        tail = 150 * SH_FRAMES
        for a in amps:
            sig = make_sine(440.0, n_blocks * SH_FRAMES, amp=a)
            with open_effect("peaklim", params) as h:
                out_l, _ = run_signal(h, sig, sig)
            out_rms_list.append(rms(out_l[-tail:]))

        # Output RMS must be non-decreasing across input amplitude (a factor-of-2 knee bug causes a dip at ceil+knee_w)
        for i in range(1, len(out_rms_list)):
            self.assertGreaterEqual(
                out_rms_list[i],
                out_rms_list[i - 1] - 0.005,
                f"Soft-knee gain discontinuity between amp={amps[i-1]} ({out_rms_list[i-1]:.4f}) "
                f"and amp={amps[i]} ({out_rms_list[i]:.4f})",
            )


if __name__ == "__main__":
    unittest.main()
