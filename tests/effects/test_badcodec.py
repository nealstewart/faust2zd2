"""Regression tests for `badcodec` (frame-clocked stereo tilt vs sample-rate white-noise AM)."""

from __future__ import annotations

import math
import unittest

from tests.c_harness import SH_FRAMES
from tests.effects._helpers import make_sine, open_effect, rms, run_signal


class TestBadCodec(unittest.TestCase):
    def test_stereo_tilt_does_not_am_modulate_with_sample_rate_white_noise(self) -> None:
        """
        With BitRt=60, Fault=0, Sag=0 on a clean 440 Hz sine, output must remain tonal
        rather than broadband white-noise AM static (measured via high-frequency diff energy).
        """
        params = {
            "BitRt": 60,
            "Frame": 50,
            "Focus": 100,
            "Fault": 0,
            "Sag": 0,
            "Recov": 35,
            "Mix": 100,
            "Level": 80,
        }
        sig = make_sine(440.0, 1200 * SH_FRAMES, amp=0.25)
        with open_effect("badcodec", params) as h:
            out_l, _ = run_signal(h, sig, sig)

        tail = out_l[-400 * SH_FRAMES :]
        # High-pass (2nd difference y[n] - 2*y[n-1] + y[n-2]) isolates sample-rate white noise
        # relative to 440 Hz signal (440 Hz has |1 - e^-jw|^2 ~ 0.0039, white noise has sqrt(6)*sigma).
        hp2 = [tail[i] - 2.0 * tail[i - 1] + tail[i - 2] for i in range(2, len(tail))]
        ratio = rms(hp2) / max(rms(tail), 1e-6)
        self.assertLess(
            ratio,
            0.20,
            f"badcodec upper bands are AM-modulated by sample-rate white noise (hp2/rms={ratio:.4f})",
        )


if __name__ == "__main__":
    unittest.main()
