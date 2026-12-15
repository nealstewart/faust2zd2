"""Regression tests for `cdskip` (delay read bounds at max Slice/Skip & LPF click)."""

from __future__ import annotations

import unittest

from tests.c_harness import SH_FRAMES
from tests.effects._helpers import (
    load_effect,
    make_sine,
    measure_sweep_click_ratio,
    open_effect,
    run_signal,
)


class TestCdSkip(unittest.TestCase):
    def test_delay_read_index_bounded_in_dsp(self) -> None:
        """
        Verify `cdskip` clamps `next_rd` / `rd_r` within the 65536-sample ring buffer
        so long Slice + high Skip cannot read out of bounds into stale SDRAM.
        """
        c_src, _ = load_effect("cdskip")
        # Check runtime stability at max Slice + max Skip
        params = {
            "Slice": 1000,
            "Skip": 100,
            "Error": 0,
            "RndMd": "BOTH",
            "Click": 0,
            "Width": 100,
            "LPF": 100,
            "Level": 80,
            "Mix": 100,
            "ON/OFF": "LATCH",
        }
        sig = make_sine(220.0, 4000 * SH_FRAMES, amp=0.3)
        with open_effect("cdskip", params) as h:
            out_l, out_r = run_signal(h, sig, sig)
        self.assertTrue(all(abs(v) <= 8.0 for v in out_l + out_r))

        # Verify source-level wrap/clamp protection exists (prevents single-subtraction > 65536 overflow)
        from pathlib import Path
        dsp = (Path(__file__).resolve().parent.parent.parent / "effects" / "cdskip" / "cdskip.dsp").read_text(
            encoding="utf-8"
        )
        self.assertIn("rd_mod", dsp, "cdskip.dsp still uses single-subtraction wrap that can exceed 65536 samples")
        self.assertIn("aa.clip(1.0, 64000.0", dsp, "cdskip.dsp must clamp wrapped read index inside 65536 ring")

    def test_lpf_bypass_toggle_smooth(self) -> None:
        """Toggling LPF across 99 <-> 100 must not produce a hard bypass click."""
        max_jump, steady = measure_sweep_click_ratio(
            "cdskip",
            "LPF",
            40,
            100,
            base_params={"ON/OFF": "UNLATCH", "Error": 0, "Skip": 0, "Mix": 100},
        )
        self.assertLess(
            max_jump,
            max(steady * 3.5, 0.04),
            f"LPF bypass/sweep clicked: max_jump={max_jump:.4f}, steady={steady:.4f}",
        )


if __name__ == "__main__":
    unittest.main()
