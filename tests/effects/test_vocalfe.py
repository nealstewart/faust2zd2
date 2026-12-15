"""Regression tests for `vocalfe` (De-Esser flat response at DeEss=0)."""

from __future__ import annotations

import unittest

from tests.effects._helpers import measure_tone_gain_db


class TestVocalFe(unittest.TestCase):
    def test_deesser_zero_is_flat_across_highs(self) -> None:
        """With DeEss=0, HPF=0, Gate=0, Drive=0, 5.2 kHz and 12 kHz must stay within +-0.5 dB of 1 kHz."""
        params = {"HPF": 0, "Gate": 0, "Floor": 0, "DeEss": 0, "Drive": 0, "Level": 80}
        ref_db = measure_tone_gain_db("vocalfe", params, 1000.0, amp=0.1)
        mid_hi_db = measure_tone_gain_db("vocalfe", params, 5200.0, amp=0.1)
        hi_db = measure_tone_gain_db("vocalfe", params, 12000.0, amp=0.1)
        self.assertAlmostEqual(
            mid_hi_db,
            ref_db,
            delta=0.5,
            msg=f"DeEss=0 cuts 5.2 kHz: 1k={ref_db:.2f} dB, 5.2k={mid_hi_db:.2f} dB",
        )
        self.assertAlmostEqual(
            hi_db,
            ref_db,
            delta=0.5,
            msg=f"DeEss=0 cuts 12 kHz: 1k={ref_db:.2f} dB, 12k={hi_db:.2f} dB",
        )


if __name__ == "__main__":
    unittest.main()
