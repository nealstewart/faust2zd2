"""Unit tests for upgraded multi-rate (1x/2x/4x) SR-invariance and intentional-imaging preservation."""

from __future__ import annotations

import os
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
os.environ.setdefault("ZIG_GLOBAL_CACHE_DIR", str(ROOT / ".zig-cache"))
os.environ.setdefault("ZIG_LOCAL_CACHE_DIR", str(ROOT / ".zig-cache"))

from faust2zd2.aliasing import check_dsp_aliasing  # noqa: E402


class TestAliasingAndSRInvariance(unittest.TestCase):
    def test_sr_scaled_intentional_zoh_passes_invariance_and_imaging_preservation(self) -> None:
        dsp = """
        declare name "Test ZOH";
        declare zd2_intentional_aliasing "true";
        import("stdfaust.lib");
        import("pedal.lib");
        // SR-scaled 11.025 kHz ZOH clock + 8-bit quantizer
        inc = 11025.0 / ma.SR;
        ph = (+(inc) : \\(p).(p - floor(p))) ~ _;
        trig = ph < inc;
        zoh(x) = ba.latch(trig, floor(x * 128.0 + 0.5) / 128.0);
        process(xL, xR) = zoh(xL), zoh(xR);
        """
        rep = check_dsp_aliasing(dsp, name="test_zoh_ok")
        self.assertTrue(rep.passed, rep)
        self.assertTrue(rep.is_intentional)
        self.assertIn("INTENTIONAL", rep.statuses)
        self.assertLessEqual(rep.sr_drift_2x_db, -20.0, rep)
        self.assertLessEqual(rep.sr_drift_4x_db, -20.0, rep)
        self.assertIsNotNone(rep.imaging_1x_db)
        self.assertIsNotNone(rep.imaging_2x_db)
        self.assertIsNotNone(rep.imaging_4x_db)
        self.assertIsNotNone(rep.imaging_drift_db)
        assert rep.imaging_drift_db is not None
        self.assertLessEqual(rep.imaging_drift_db, 2.0, rep)

    def test_unscaled_slew_limiter_fails_sr_invariance_on_hot_transient(self) -> None:
        dsp = """
        declare name "Bad Slew";
        import("stdfaust.lib");
        import("pedal.lib");
        // Unscaled adm_slew-style nonlinear slew limiter (unity on gentle tones, saturates on hot transients)
        slew(x) = (\\(prev).(prev + pd_soft_clip((x - prev) * 2.2) * 0.45454545)) ~ _;
        process(xL, xR) = slew(xL * 1.15), slew(xR * 1.15);
        """
        rep = check_dsp_aliasing(dsp, name="test_bad_slew")
        self.assertFalse(rep.passed, rep)
        self.assertIn("SR_DRIFT", rep.statuses)
        self.assertGreater(max(rep.sr_drift_2x_db, rep.sr_drift_4x_db), -20.0, rep)

    def test_hardcoded_2000_delay_clamp_passes_2x_but_fails_4x(self) -> None:
        dsp = """
        declare name "Bad Cap";
        import("stdfaust.lib");
        import("pedal.lib");
        // 15 ms = 661.5 samp @ 1x, 1323 @ 2x (fits <= 2000), 2646 @ 4x (clipped to 2000!)
        d = aa.clip(4.0, 2000.0, pd_ms2samp(15.0));
        process(xL, xR) = 0.5 * (xL + pd_fdelay3(d, xL)), 0.5 * (xR + pd_fdelay3(d, xR));
        """
        rep = check_dsp_aliasing(dsp, name="test_bad_cap_4x")
        self.assertFalse(rep.passed, rep)
        self.assertIn("SR_DRIFT", rep.statuses)
        self.assertLessEqual(rep.sr_drift_2x_db, -20.0, f"Expected 1x/2x pass, got {rep}")
        self.assertGreater(rep.sr_drift_4x_db, -20.0, f"Expected 1x/4x fail, got {rep}")

    def test_all_modes_catches_unscaled_non_default_mode(self) -> None:
        dsp = """
        declare name "Mode Bug";
        import("stdfaust.lib");
        import("pedal.lib");
        mode = hslider("Mode[values:CLEAN|BUG]", 0, 0, 1, 1);
        ch(x) = ba.if(mode < 0.5, pd_ema_hz(2500.0, x), pd_ema(0.25, x));
        process(xL, xR) = ch(xL), ch(xR);
        """
        rep_def = check_dsp_aliasing(dsp, name="test_mode_def", all_modes=False)
        self.assertTrue(rep_def.passed, rep_def)
        rep_all = check_dsp_aliasing(dsp, name="test_mode_all", all_modes=True)
        self.assertFalse(rep_all.passed, rep_all)
        self.assertIn("SR_DRIFT", rep_all.statuses)
        self.assertEqual(rep_all.worst_mode, "Mode=BUG")

    def test_sr_scaled_18khz_noninteger_zoh_passes(self) -> None:
        dsp = """
        declare name "Test ZOH 18k";
        declare zd2_intentional_aliasing "true";
        import("stdfaust.lib");
        import("pedal.lib");
        inc = 18000.0 / ma.SR;
        ph = (+(inc) : \\(p).(p - floor(p))) ~ _;
        trig = ph < inc;
        zoh(x) = ba.latch(trig, floor(x * 128.0 + 0.5) / 128.0);
        process(xL, xR) = zoh(xL), zoh(xR);
        """
        rep = check_dsp_aliasing(dsp, name="test_zoh_18k")
        self.assertTrue(rep.passed, rep)
        self.assertTrue(rep.is_intentional)
        self.assertLessEqual(rep.sr_drift_2x_db, -20.0, rep)
        self.assertLessEqual(rep.sr_drift_4x_db, -20.0, rep)

    def test_sr_scaled_10khz_lpf_passes_while_unscaled_5khz_fails(self) -> None:
        dsp_ok = """
        declare name "Scaled 10k LPF";
        import("stdfaust.lib");
        import("pedal.lib");
        process(xL, xR) = pd_ema_hz(10000.0, xL), pd_ema_hz(10000.0, xR);
        """
        rep_ok = check_dsp_aliasing(dsp_ok, name="test_lpf_10k_ok")
        self.assertTrue(rep_ok.passed, rep_ok)
        self.assertLessEqual(rep_ok.sr_drift_4x_db, -20.0, rep_ok)

        dsp_bad = """
        declare name "Unscaled 5k LPF";
        import("stdfaust.lib");
        import("pedal.lib");
        process(xL, xR) = pd_ema(0.50, xL), pd_ema(0.50, xR);
        """
        rep_bad = check_dsp_aliasing(dsp_bad, name="test_lpf_5k_bad")
        self.assertFalse(rep_bad.passed, rep_bad)
        self.assertIn("SR_DRIFT", rep_bad.statuses)
        self.assertGreater(rep_bad.sr_drift_4x_db, -20.0, rep_bad)

    def test_sr_drift_only_cli_honors_intentional_decl(self) -> None:
        from faust2zd2 import aliasing_cli as pkg_cli
        from tools import check_aliasing as cli_mod

        dsp = """
        declare name "Test ZOH 18k CLI";
        declare zd2_intentional_aliasing "true";
        import("stdfaust.lib");
        import("pedal.lib");
        inc = 18000.0 / ma.SR;
        ph = (+(inc) : \\(p).(p - floor(p))) ~ _;
        trig = ph < inc;
        zoh(x) = ba.latch(trig, floor(x * 128.0 + 0.5) / 128.0);
        process(xL, xR) = zoh(xL), zoh(xR);
        """
        with tempfile.TemporaryDirectory() as tmp:
            dsp_path = Path(tmp) / "zoh18k.dsp"
            dsp_path.write_text(dsp, encoding="utf-8")
            rc_pkg = pkg_cli.main(["--sr-drift-only", str(dsp_path)])
            rc_tool = cli_mod.main(["--sr-drift-only", str(dsp_path)])
        self.assertEqual(rc_pkg, 0)
        self.assertEqual(rc_tool, 0)


if __name__ == "__main__":
    unittest.main()
