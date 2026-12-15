"""Regression tests for `stutrtch` (LATCH transient detector & filter smoothing)."""

from __future__ import annotations

import unittest

from tests.c_harness import SH_FRAMES
from tests.effects._helpers import (
    make_sine,
    measure_sweep_click_ratio,
    open_effect,
    rms,
    run_signal,
)


class TestStutRtch(unittest.TestCase):
    def test_latch_mode_triggers_on_sharp_attack(self) -> None:
        """
        In LATCH (AUTO) mode, a sharp 0 -> 0.5 attack (4 kHz tone, no drop in level)
        must trigger stutter capture on the attack itself, so switching to a 200 Hz tone
        at the same amplitude 60 ms later still outputs the captured 4 kHz slice.
        """
        params = {
            "Slice": 5,
            "Ratch": 0,
            "RndMd": "STOMP",
            "SRR": 0,
            "BRR": 0,
            "LPF": 100,
            "HPF": 0,
            "Level": 80,
            "Mix": 100,
            "ON/OFF": "LATCH",
        }
        sil_pre = [0.0] * (550 * SH_FRAMES)
        # 4 kHz attack burst (half-period 0.125 ms so envelope stays flat at 0.5)
        hi_attack = make_sine(4000.0, 180 * SH_FRAMES, amp=0.5)
        # Immediately switch to 200 Hz at same amplitude (no release drop!)
        lo_sustain = make_sine(200.0, 220 * SH_FRAMES, amp=0.5)
        sig = sil_pre + hi_attack + lo_sustain

        with open_effect("stutrtch", params) as h:
            out_l, _ = run_signal(h, sig, sig)

        # Inspect during lo_sustain: if LATCH triggered on the attack, high-freq energy
        # from the frozen 4 kHz slice persists (large 1st-difference energy).
        s0 = len(sil_pre) + len(hi_attack) + 30 * SH_FRAMES
        s1 = s0 + 150 * SH_FRAMES
        seg = out_l[s0:s1]
        diff1_rms = rms([seg[i] - seg[i - 1] for i in range(1, len(seg))])
        seg_rms = rms(seg)
        # 200 Hz dry has diff1/rms ~ 0.028; 4 kHz frozen slice has diff1/rms ~ 0.56
        self.assertGreater(
            diff1_rms / max(seg_rms, 1e-6),
            0.25,
            f"LATCH failed to trigger on sharp attack (diff1/rms={diff1_rms/max(seg_rms,1e-6):.4f})",
        )

    def test_lpf_sweep_smooth(self) -> None:
        """Sweeping LPF must not produce hard zipper clicks."""
        max_jump, steady = measure_sweep_click_ratio(
            "stutrtch",
            "LPF",
            20,
            95,
            base_params={"ON/OFF": "UNLATCH", "SRR": 0, "BRR": 0, "HPF": 0, "Mix": 100},
            freq_hz=880.0,
        )
        self.assertLess(
            max_jump,
            max(steady * 2.2, 0.04),
            f"LPF sweep clicked: max_jump={max_jump:.4f}, steady={steady:.4f}",
        )


if __name__ == "__main__":
    unittest.main()
