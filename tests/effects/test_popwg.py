"""Regression tests for `popwg` (onset detector & Metal-mode decay stability)."""

from __future__ import annotations

import unittest

from tests.c_harness import SH_FRAMES
from tests.effects._helpers import make_sine, open_effect, rms, run_signal


class TestSophWg(unittest.TestCase):
    def test_onset_triggers_pitch_envelope_on_attack(self) -> None:
        """
        A sharp 0 -> 0.5 attack (4 kHz tone so envelope stays flat without waveform-trough
        misfires) must trigger P.Env immediately on attack so P.Env=+max differs strongly
        from P.Env=0 during the first 60 ms.
        """
        sil = [0.0] * (400 * SH_FRAMES)
        burst = make_sine(4000.0, 200 * SH_FRAMES, amp=0.5)
        sig = sil + burst

        base = {"Matrl": 0, "Pitch": 24, "Decay": 60, "Bite": 70, "Mix": 100, "Level": 80}
        with open_effect("popwg", {**base, "P.Env": 100}) as h0:
            out_zero, _ = run_signal(h0, sig, sig)
        with open_effect("popwg", {**base, "P.Env": 200}) as h1:
            out_pos, _ = run_signal(h1, sig, sig)

        s0 = len(sil)
        s1 = s0 + 160 * SH_FRAMES
        diff_rms = rms([a - b for a, b in zip(out_pos[s0:s1], out_zero[s0:s1])])
        sig_rms = rms(out_zero[s0:s1])
        self.assertGreater(
            diff_rms / max(sig_rms, 1e-6),
            0.25,
            f"Onset P.Env failed to trigger on attack (diff/sig={diff_rms/max(sig_rms,1e-6):.4f})",
        )

    def test_metal_mode_max_decay_does_not_self_oscillate_infinitely(self) -> None:
        """Metal mode at Decay=100, Bite=100 must decay after input stops (no runaway loop gain > 1)."""
        params = {"Matrl": 100, "Pitch": 6, "P.Env": 100, "Decay": 100, "Bite": 100, "Mix": 100, "Level": 80}
        burst = make_sine(110.0, 200 * SH_FRAMES, amp=0.4)
        sil = [0.0] * (5500 * SH_FRAMES)  # ~2.0 seconds of silence
        sig = burst + sil

        with open_effect("popwg", params) as h:
            out_l, _ = run_signal(h, sig, sig)

        early_rms = rms(out_l[len(burst) + 500 * SH_FRAMES : len(burst) + 1000 * SH_FRAMES])
        late_rms = rms(out_l[-500 * SH_FRAMES :])
        self.assertLess(
            late_rms,
            early_rms * 0.5,
            f"Metal mode latched into self-oscillation: early_rms={early_rms:.4f}, late_rms={late_rms:.4f}",
        )


if __name__ == "__main__":
    unittest.main()
