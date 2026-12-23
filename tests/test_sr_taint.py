"""Unit tests for static sample-rate (SR) taint / provenance analysis (`sr_taint.py`)."""

from __future__ import annotations

from pathlib import Path
import unittest

from faust2zd2.postprocess.sr_taint import analyze_dsp_sr_taint

ROOT = Path(__file__).resolve().parent.parent


class TestSRTaintPositiveCatches(unittest.TestCase):
    def test_catches_hardcoded_pd_ema(self) -> None:
        dsp = """
        import("stdfaust.lib");
        import("pedal.lib");
        process(xL, xR) = xL - pd_ema(0.0113, xL), xR;
        """
        rep = analyze_dsp_sr_taint(dsp, name="bad_ema")
        self.assertFalse(rep.passed)
        self.assertTrue(any(f.kind == "state_recurrence" for f in rep.findings), rep.findings)

    def test_catches_indirect_unscaled_viir(self) -> None:
        dsp = """
        import("stdfaust.lib");
        import("pedal.lib");
        damp = hslider("Damp", 50, 0, 100, 1) * 0.01;
        vIir = max(0.18, 0.88 - damp * 0.66);
        process(xL, xR) = pd_ema(vIir, xL), pd_ema(vIir, xR);
        """
        rep = analyze_dsp_sr_taint(dsp, name="bad_viir")
        self.assertFalse(rep.passed)
        self.assertTrue(any(f.kind == "state_recurrence" for f in rep.findings), rep.findings)

    def test_catches_hardcoded_si_smooth(self) -> None:
        dsp = """
        import("stdfaust.lib");
        import("pedal.lib");
        gain = hslider("Gain", 50, 0, 100, 1) * 0.01 : si.smooth(0.9995);
        process(xL, xR) = xL * gain, xR * gain;
        """
        rep = analyze_dsp_sr_taint(dsp, name="bad_smooth")
        self.assertFalse(rep.passed)
        self.assertTrue(any(f.kind == "state_recurrence" for f in rep.findings), rep.findings)

    def test_catches_fi_dcblocker(self) -> None:
        dsp = """
        import("stdfaust.lib");
        import("pedal.lib");
        process(xL, xR) = fi.dcblocker(xL), fi.dcblocker(xR);
        """
        rep = analyze_dsp_sr_taint(dsp, name="bad_dcblocker")
        self.assertFalse(rep.passed)
        self.assertTrue(any(f.kind == "state_recurrence" for f in rep.findings), rep.findings)

    def test_catches_hardcoded_sample_delay_and_smoothed_knob_delay(self) -> None:
        dsp = """
        import("stdfaust.lib");
        import("pedal.lib");
        depth = hslider("Depth", 50, 0, 100, 1) * 0.01 : si.smoo;
        d = 242.0 + depth * 92.0 * pd_osc(0.6);
        process(xL, xR) = pd_fdelay3_n(1024, d, xL), pd_fdelay3_n(1024, 242.0, xR);
        """
        rep = analyze_dsp_sr_taint(dsp, name="bad_delay")
        self.assertFalse(rep.passed)
        delay_findings = [f for f in rep.findings if f.kind == "delay_read_index"]
        self.assertGreaterEqual(len(delay_findings), 2, rep.findings)

    def test_catches_unscaled_constant_in_non_default_mode_branch(self) -> None:
        dsp = """
        import("stdfaust.lib");
        import("pedal.lib");
        mode = hslider("Mode[values:A|B]", 0, 0, 1, 1);
        d = ba.if(mode < 0.5, pd_ms2samp(5.5), 242.0);
        a = ba.if(mode < 0.5, 1.0 - exp(-2.0 * ma.PI * 3000.0 / ma.SR), 0.35);
        process(xL, xR) = pd_ema(a, pd_fdelay3_n(1024, d, xL)), xR;
        """
        rep = analyze_dsp_sr_taint(dsp, name="bad_mode_branch")
        self.assertFalse(rep.passed)
        kinds = {f.kind for f in rep.findings}
        self.assertIn("delay_read_index", kinds, rep.findings)
        self.assertIn("state_recurrence", kinds, rep.findings)
        self.assertTrue(any(f.partial_branch for f in rep.findings), rep.findings)

    def test_catches_unscaled_phase_accumulator(self) -> None:
        dsp = """
        import("stdfaust.lib");
        import("pedal.lib");
        ph = (+(0.0006667) : \\(p).(p - floor(p))) ~ _;
        process(xL, xR) = xL * sin(2.0 * ma.PI * ph), xR;
        """
        rep = analyze_dsp_sr_taint(dsp, name="bad_phase")
        self.assertFalse(rep.passed)
        self.assertTrue(any(f.kind == "state_recurrence" for f in rep.findings), rep.findings)

    def test_catches_arbitrary_modulus_phasor_and_sample_counter(self) -> None:
        dsp = """
        import("stdfaust.lib");
        import("pedal.lib");
        wt_ph = (\\(p).(ba.if(p + 1.0 >= 256.0, p + 1.0 - 256.0, p + 1.0))) ~ _;
        cnt = (\\(c).(ba.if(c >= 16384.0, 0.0, c + 1.0))) ~ _;
        process(xL, xR) = xL * sin(wt_ph * 0.02454) + xL * (cnt * 1e-5), xR;
        """
        rep = analyze_dsp_sr_taint(dsp, name="bad_counter_phasor")
        self.assertFalse(rep.passed)
        recs = [f for f in rep.findings if f.kind == "state_recurrence"]
        self.assertGreaterEqual(len(recs), 2, rep.findings)

    def test_catches_nonlinear_slew_limiter_and_unscaled_ema_after_svf(self) -> None:
        dsp = """
        import("stdfaust.lib");
        import("pedal.lib");
        slew(x) = (\\(prev).(prev + pd_soft_clip((x - prev) * 2.2) * 0.4545)) ~ _;
        svf_then_bad_ema(x) = fi.svf.lp(1000.0, 0.7, x) : pd_ema(0.0113);
        process(xL, xR) = slew(xL), svf_then_bad_ema(xR);
        """
        rep = analyze_dsp_sr_taint(dsp, name="bad_slew_and_post_svf")
        self.assertFalse(rep.passed)
        recs = [f for f in rep.findings if f.kind == "state_recurrence"]
        self.assertGreaterEqual(len(recs), 2, rep.findings)

    def test_catches_slew_limiter_inside_feedback_delay_and_hardcoded_upper_delay_clamp(self) -> None:
        dsp = """
        import("stdfaust.lib");
        import("pedal.lib");
        t_s = pd_ms2samp(hslider("Time", 80, 10, 200, 1)) : si.smoo;
        slew(x) = (\\(prev).(prev + pd_soft_clip((x - prev) * 2.2) * 0.4545)) ~ _;
        dly_fb(x) = (\\(fb).(pd_soft_clip(x + 0.4 * slew(pd_fdelay2_n(32768, aa.clip(4.0, 2000.0, t_s), fb))))) ~ _;
        process(xL, xR) = dly_fb(xL), xR;
        """
        rep = analyze_dsp_sr_taint(dsp, name="bad_slew_in_fb_and_cap")
        self.assertFalse(rep.passed)
        kinds = {f.kind for f in rep.findings}
        self.assertIn("state_recurrence", kinds, rep.findings)
        self.assertIn("delay_read_index", kinds, rep.findings)


class TestSRTaintCleanPasses(unittest.TestCase):
    def test_clean_sr_scaled_primitives_pass(self) -> None:
        dsp = """
        import("stdfaust.lib");
        import("pedal.lib");
        t_ms = hslider("Time", 25, 1, 80, 1);
        d = pd_ms2samp(t_ms) : si.smooth(ba.tau2pole(0.045));
        depth = hslider("Depth", 50, 0, 100, 1) * 0.01 : si.smoo;
        lfo = pd_osc(0.6) * pd_ms2samp(2.0) * depth;
        ch(x) = x : (_ <: _ - pd_ema_hz(80.0, _))
                  : pd_ema_ms(0.25)
                  : pd_soft_clip_adaa
                  : pd_allpass1(0.58)
                  : pd_fdelay3_n(4096, d + lfo);
        process(xL, xR) = ch(xL), ch(xR);
        """
        rep = analyze_dsp_sr_taint(dsp, name="clean_fx")
        self.assertTrue(rep.passed, rep.findings)

    def test_pd_sr_exempt_propagates_across_sinks_and_reports_exemptions(self) -> None:
        dsp = """
        import("stdfaust.lib");
        import("pedal.lib");
        mode = hslider("Mode[values:A|B]", 0, 0, 1, 1);
        a = ba.if(mode < 0.5, 1.0 - exp(-2.0 * ma.PI * 80.0 / ma.SR), pd_sr_exempt(0.0113));
        d = pd_sr_exempt(242.0);
        ph = (+(pd_sr_exempt(0.0006667)) : \\(p).(p - floor(p))) ~ _;
        process(xL, xR) = pd_ema(a, pd_fdelay3_n(1024, d, xL)) * sin(2.0 * ma.PI * ph), xR;
        """
        rep = analyze_dsp_sr_taint(dsp, name="exempt_fx")
        self.assertTrue(rep.passed, rep.findings)
        ex_kinds = {e.kind for e in rep.exemptions}
        self.assertIn("delay_read_index", ex_kinds, rep.exemptions)
        self.assertIn("state_recurrence", ex_kinds, rep.exemptions)
        self.assertTrue(all(e.exempt for e in rep.exemptions))

    def test_opt_out_declaration_skips(self) -> None:
        dsp = """
        declare zd2_host_sr_only "true";
        import("stdfaust.lib");
        import("pedal.lib");
        process(xL, xR) = pd_ema(0.5, xL), xR;
        """
        rep = analyze_dsp_sr_taint(dsp, name="opt_out_fx")
        self.assertTrue(rep.passed)
        self.assertTrue(rep.opt_out)
        self.assertEqual(rep.status, "skipped")

    def test_all_sdk_examples_pass_sr_taint(self) -> None:
        examples = sorted((ROOT / "examples").glob("*/*.dsp"))
        self.assertGreaterEqual(len(examples), 4)
        for p in examples:
            with self.subTest(example=p.stem):
                rep = analyze_dsp_sr_taint(p)
                self.assertTrue(rep.passed, f"{p.stem} failed SR-taint: {rep.findings}")


if __name__ == "__main__":
    unittest.main()
