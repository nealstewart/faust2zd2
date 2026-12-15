"""Regression tests for `baddesk` (idle white-noise leak & Level/Mix smoothing)."""

from __future__ import annotations

import unittest

from tests.c_harness import SH_FRAMES
from tests.effects._helpers import (
    db,
    measure_sweep_click_ratio,
    open_effect,
    rms,
    run_signal,
)


class TestBadDesk(unittest.TestCase):
    def test_idle_silence_has_no_loud_white_noise_leak(self) -> None:
        """With zero input even at high Gain/High EQ, idle noise must stay below -75 dBFS."""
        sil = [0.0] * (800 * SH_FRAMES)
        with open_effect("baddesk", {"Gain": 100, "High": 100, "Fault": 0, "Sag": 0, "Mix": 100, "Level": 80}) as h:
            out_l, _ = run_signal(h, sil, sil)
        idle_db = db(rms(out_l[-400 * SH_FRAMES :]))
        self.assertLess(idle_db, -75.0, f"baddesk leaks loud idle hiss: {idle_db:.2f} dBFS")

    def test_level_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio(
            "baddesk", "Level", 20, 90, base_params={"Fault": 0, "Sag": 0, "Gain": 10}
        )
        self.assertLess(max_jump, max(steady * 2.5, 0.03), f"Level zipper: jump={max_jump:.4f}, steady={steady:.4f}")

    def test_mix_knob_smoothed(self) -> None:
        max_jump, steady = measure_sweep_click_ratio(
            "baddesk", "Mix", 0, 100, base_params={"Fault": 0, "Sag": 0, "Gain": 30}
        )
        self.assertLess(max_jump, max(steady * 2.5, 0.03), f"Mix zipper: jump={max_jump:.4f}, steady={steady:.4f}")


if __name__ == "__main__":
    unittest.main()
