"""Regression tests for `datdesk` (asymmetric Mix smoothing on dry_gain vs wet_gain)."""

from __future__ import annotations

import unittest

from tests.effects._helpers import measure_sweep_click_ratio


class TestDatDesk(unittest.TestCase):
    def test_mix_knob_smoothed_symmetrically(self) -> None:
        """Sweeping Mix 0 <-> 100 must not click on unsmoothed dry_gain."""
        max_jump, steady = measure_sweep_click_ratio(
            "datdesk",
            "Mix",
            0,
            100,
            base_params={"Trim": 0, "Low": 50, "Mid": 50, "High": 50, "DAT": 0, "Level": 80},
        )
        self.assertLess(
            max_jump,
            max(steady * 2.5, 0.03),
            f"datdesk Mix clicked (unsmoothed dry_gain): jump={max_jump:.4f}, steady={steady:.4f}",
        )


if __name__ == "__main__":
    unittest.main()
