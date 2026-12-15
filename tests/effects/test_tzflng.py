"""Regression tests for `tzflng` (exact through-zero alignment at ManMs=2.5 ms)."""

from __future__ import annotations

import unittest

from tests.effects._helpers import measure_tone_gain_db


class TestTzFlng(unittest.TestCase):
    def test_through_zero_deep_cancellation_at_2_5ms(self) -> None:
        """At ManMs=2.5ms (click 12? wait: 0..5.5ms, step 0.1 -> click 25), Depth=-100% (0), Env=0, Drift=0, Fdbk=0, 1 kHz must cancel deeply."""
        # ManMs: 0.5..6.0 ms in 0.1 ms steps -> 2.5 ms = click 20
        # Env: -100..+100 -> 0 = click 100
        # Fdbk: -75..+75 -> 0 = click 75
        # Depth: -100..+100 -> -100 = click 0 (inverted wet for through-zero null)
        params = {"ManMs": 20, "Env": 100, "Drift": 0, "Fdbk": 75, "Depth": 0, "Wide": "MONO", "Level": 80}
        null_db = measure_tone_gain_db("tzflng", params, 1000.0, amp=0.2)
        self.assertLess(
            null_db,
            -18.0,
            f"tzflng through-zero null at 2.5 ms is misaligned (1 kHz gain={null_db:.2f} dB)",
        )


if __name__ == "__main__":
    unittest.main()
