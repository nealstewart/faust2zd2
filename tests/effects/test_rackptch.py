"""Regression tests for `rackptch` (right-channel stereo input reaches pitch tank)."""

from __future__ import annotations

import unittest

from tests.c_harness import SH_FRAMES
from tests.effects._helpers import make_sine, open_effect, rms, run_signal


class TestRackPtch(unittest.TestCase):
    def test_right_only_stereo_input_reaches_pitch_tank(self) -> None:
        """Feeding audio only on inR with Dry=0 must produce wet pitch output (not silence)."""
        params = {"V1 Lv": 80, "V2 Lv": 60, "V3 Lv": 60, "Dry": 0, "Fdbk": 0, "Level": 80}
        n = 600 * SH_FRAMES
        zeros = [0.0] * n
        tone = make_sine(330.0, n, amp=0.3)
        with open_effect("rackptch", params) as h:
            out_l, out_r = run_signal(h, zeros, tone)
        wet_rms = rms(out_l[-300 * SH_FRAMES :] + out_r[-300 * SH_FRAMES :])
        self.assertGreater(
            wet_rms,
            0.02,
            f"rackptch ignores inR in pitch tank (wet_rms={wet_rms:.6f})",
        )


if __name__ == "__main__":
    unittest.main()
