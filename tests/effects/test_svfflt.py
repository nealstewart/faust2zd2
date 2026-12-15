"""Regression tests for `svfflt` (MS-20 HP resonance & Diode Ladder HP slope)."""

from __future__ import annotations

import unittest

from tests.effects._helpers import measure_tone_gain_db


class TestSvfFlt(unittest.TestCase):
    def test_ms20_hp_has_resonant_peak(self) -> None:
        """MS-20 HP at high Res must show a resonant peak near cutoff, not a flat 6 dB/oct HPF."""
        # Freq=10 (~1.27 kHz): probe passband (6 kHz) vs near-cutoff tones (900..1600 Hz)
        params = {"Type": "MS20", "Mode": "HP", "Freq": 10, "Res": 85, "Drive": 0, "Level": 80}
        passband_db = measure_tone_gain_db("svfflt", params, 6000.0, amp=0.05)
        peak_db = max(
            measure_tone_gain_db("svfflt", params, f, amp=0.05)
            for f in (900.0, 1100.0, 1270.0, 1450.0, 1650.0)
        )
        self.assertGreater(
            peak_db - passband_db,
            6.0,
            f"MS-20 HP lacks resonance: peak={peak_db:.2f} dB, passband={passband_db:.2f} dB",
        )

    def test_diode_hp_attenuates_bass_below_passband(self) -> None:
        """Diode Ladder HP must attenuate 100 Hz well below the 6 kHz passband (not +12 dB boost)."""
        params = {"Type": "DIODE", "Mode": "HP", "Freq": 10, "Res": 10, "Drive": 0, "Level": 80}
        low_db = measure_tone_gain_db("svfflt", params, 100.0, amp=0.05)
        high_db = measure_tone_gain_db("svfflt", params, 6000.0, amp=0.05)
        self.assertGreater(
            high_db - low_db,
            12.0,
            f"Diode HP fails to high-pass: 100 Hz={low_db:.2f} dB, 6 kHz={high_db:.2f} dB",
        )


if __name__ == "__main__":
    unittest.main()
