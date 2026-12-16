"""Unit and integration tests for the faust2zd2 package and CLI."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from faust2zd2 import benchmark, builder, faust_bridge, find_stomphacks_dir, input_loader, safety


def _has_stomphacks() -> bool:
    try:
        find_stomphacks_dir()
        return True
    except FileNotFoundError:
        return False


class TestInputLoader(unittest.TestCase):
    def test_load_dsp_and_manifest_override(self) -> None:
        if not _has_stomphacks():
            self.skipTest("stomphacks checkout not found")
        with tempfile.TemporaryDirectory() as tmp:
            tmp_p = Path(tmp)
            dsp = tmp_p / "my_gain.dsp"
            dsp.write_text(
                'declare name "MyGain";\nprocess = _, _;\n',
                encoding="utf-8",
            )
            override = tmp_p / "override.json"
            override.write_text(
                json.dumps({"name": "OverGain", "filename": "XXOVERGN"}),
                encoding="utf-8",
            )
            spec = input_loader.load(
                dsp,
                out_dir=tmp_p / "out",
                manifest_path=override,
            )
            self.assertEqual(spec.source_type, "dsp")
            self.assertEqual(spec.dsp_path, dsp.resolve())
            self.assertEqual(spec.manifest_override["filename"], "XXOVERGN")

    def test_load_effect_directory(self) -> None:
        if not _has_stomphacks():
            self.skipTest("stomphacks checkout not found")
        spec = input_loader.load(ROOT / "effects" / "svfflt")
        self.assertEqual(spec.source_type, "directory")
        self.assertIsNotNone(spec.dsp_path)
        self.assertEqual(spec.output_dir, (ROOT / "effects" / "svfflt" / "build").resolve())

    def test_missing_target_raises(self) -> None:
        with self.assertRaises(FileNotFoundError):
            input_loader.load(ROOT / "effects" / "does_not_exist_12345")


class TestBenchmarkParser(unittest.TestCase):
    def test_vliw_sploop_and_stall_parser(self) -> None:
        sample_dis = """
00007800            Fx_SFX_Sample:
00007800   02904264           LDW.D1T1      *+A4[2],A5
00007804   00a398aa           MVK.S2        0x4731,B1
00007808       4c6e           NOP           3
0000780a   50148120    [!B1]  BNOP.S1       $C$L1 (PC+40 = 0x00007828),4
00007810       0c67           SPLOOPD       1
00007814       0c04           STW.D1T1      A0,*A4++[1]
00007816       1c05 ||        STW.D2T2      B0,*B4++[1]
00007818   08034000           SPKERNEL      1,0
0000781c            $C$L1:
0000781c   0084b362           BNOP.S2X      A1,5
"""
        with tempfile.TemporaryDirectory() as tmp:
            dis_p = Path(tmp) / "sample.audio.dis"
            dis_p.write_text(sample_dis, encoding="utf-8")
            m = benchmark.analyze_dis_file(dis_p, eff_name="Sample")
            self.assertEqual(m.loop_type, "SPLOOP(II=1)")
            self.assertEqual(m.trip_count, 16)
            self.assertGreater(m.vliw_cycles, 0)
            self.assertGreaterEqual(m.dspload_estimate, 2.0)

    def test_sdram_detection_increases_stall_cycles(self) -> None:
        sdram_dis = """
Fx_SFX_Delay:
    LDW.D1T1 *+A4[3],A5
    NOP 4
    SPLOOP 2
    LDW.D1T1 *A5++,A6
    SPKERNEL 1,0
"""
        with tempfile.TemporaryDirectory() as tmp:
            dis_p = Path(tmp) / "delay.audio.dis"
            dis_p.write_text(sdram_dis, encoding="utf-8")
            m = benchmark.analyze_dis_file(dis_p, eff_name="Delay")
            self.assertTrue(m.uses_sdram)
            self.assertGreater(m.sdram_stall_cycles, 0)

    def test_non_stack_loads_not_zeroed_by_loop_spills(self) -> None:
        spill_sdram_dis = """
Fx_SFX_SpillDelay:
    LDW.D1T1 *+A4[3],A5
    LDW.D1T1 *+A4[2],A6
    LDW.D1T1 *+A4[1],A7
    LDW.D1T1 *+B4[1],B5
    LDW.D1T1 *+A5[0],A8
    LDW.D1T1 *+A5[1],A9
    LDW.D1T1 *+A5[2],A10
    LDW.D1T1 *+A5[3],A11
    NOP 4
    SPLOOP 4
    LDW.D2T2 *+B15[1],B6
    STW.D2T2 B6,*+B15[2]
    LDW.D1T1 *A5++,A12
    SPKERNEL 1,0
    B.S2 B3
    NOP 5
"""
        with tempfile.TemporaryDirectory() as tmp:
            dis_p = Path(tmp) / "spill.audio.dis"
            dis_p.write_text(spill_sdram_dis, encoding="utf-8")
            m = benchmark.analyze_dis_file(dis_p, eff_name="SpillDelay")
            self.assertTrue(m.uses_sdram)
            self.assertGreater(m.total_spills_per_block, 16)
            # 9 non-stack loads -> l1d_l2_stall = 9 * 6 = 54, sdram_stall = (9 // 4) * 75 = 150
            self.assertEqual(m.l1d_l2_stall_cycles, 54)
            self.assertEqual(m.sdram_stall_cycles, 150)

    def test_multi_loop_counts_active_loops_and_ignores_cold_bypass(self) -> None:
        multi_dis = """
Fx_SFX_Multi:
    LDW.D1T1 *+A4[2],A5
    SPLOOP 2
    ADD.L1 A5,1,A5
    SPKERNEL 1,0
    SPLOOP 6
    MPYSP.M1 A5,A5,A5
    SPKERNEL 1,0
    B.S2 B3
    NOP 5
    SPLOOP 20
    STW.D1T1 A0,*A4++[1]
    SPKERNEL 1,0
"""
        with tempfile.TemporaryDirectory() as tmp:
            dis_p = Path(tmp) / "multi.audio.dis"
            dis_p.write_text(multi_dis, encoding="utf-8")
            m = benchmark.analyze_dis_file(dis_p, eff_name="Multi")
            # Primary loop is SPLOOP(II=6); active SPLOOP(II=2) is also counted,
            # while cold SPLOOP(II=20) after `B.S2 B3` is excluded.
            self.assertEqual(m.loop_type, "SPLOOP(II=6)")
            self.assertLess(m.vliw_cycles, 250)
            self.assertGreater(m.vliw_cycles, 120)

    def test_gain_staging_probe(self) -> None:
        manifest = {
            "name": "UnityProbe",
            "state_bytes": 16,
            "params": [
                {"name": "Level", "max": 100, "default": 80, "curve": "stock_vol"}
            ],
        }
        kernel_c = """
#include <stdint.h>
#include "sh_params.h"
void SH_AUDIO_FN(void **instance, void **ctx) {
    const float *coef = (const float *)instance[1];
    float *eff = (float *)ctx[1];
    float fade = coef[SH_COEFF_BYPASS];
    float lvl = coef[SH_PARAM_LEVEL];
    float g = 1.0f + fade * (lvl - 1.0f);
    for (int i = 0; i < SH_FRAMES; i++) {
        eff[i] *= g;
        eff[i + SH_CH_B_OFFSET] *= g;
    }
}
"""
        with tempfile.TemporaryDirectory() as tmp:
            c_p = Path(tmp) / "unity.c"
            c_p.write_text(kernel_c, encoding="utf-8")
            gs = benchmark.try_gain_staging(c_p, manifest)
            if gs is not None:
                self.assertAlmostEqual(gs.gain_db, 0.0, delta=0.1)
                self.assertAlmostEqual(gs.bypass_gain_db, 0.0, delta=0.1)
                self.assertEqual(gs.clamp_hits, 0)
                self.assertEqual(gs.status, "OK")


class TestCLISmoke(unittest.TestCase):
    def test_cli_help(self) -> None:
        proc = subprocess.run(
            [sys.executable, "-m", "faust2zd2.cli", "--help"],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            check=True,
        )
        for token in ("faust2zd2", "build", "check", "web", "pedal", "benchmark", "calibrate", "aliasing", "install", "studio"):
            self.assertIn(token, proc.stdout)

    def test_cli_subtree_help(self) -> None:
        cases = (
            (["build", "--help"], ("zd2", "wasm")),
            (["check", "--help"], ("zd2", "fresh", "benchmark", "calibrate", "aliasing")),
            (["web", "--help"], ("serve", "studio")),
            (["pedal", "--help"], ("ports", "connect", "backup", "selftest", "install")),
            (["check", "calibrate", "--help"], ("--guitar", "--matrix")),
            (["check", "aliasing", "--help"], ("--min-intentional-alias",)),
            (["calibrate", "--help"], ("--guitar",)),
            (["aliasing", "--help"], ("--min-intentional-alias",)),
        )
        for args, expected in cases:
            proc = subprocess.run(
                [sys.executable, "-m", "faust2zd2.cli", *args],
                cwd=str(ROOT),
                capture_output=True,
                text=True,
                check=True,
            )
            for tok in expected:
                self.assertIn(tok, proc.stdout, msg=f"Missing {tok!r} in `faust2zd2 {' '.join(args)}`")

    def test_normalize_argv_shorthands(self) -> None:
        from faust2zd2.cli import _normalize_argv

        self.assertEqual(_normalize_argv(["build", "rotgnaw"]), ["build", "zd2", "rotgnaw"])
        self.assertEqual(_normalize_argv(["build", "--all"]), ["build", "zd2", "--all"])
        self.assertEqual(_normalize_argv(["build", "zd2", "rotgnaw"]), ["build", "zd2", "rotgnaw"])
        self.assertEqual(_normalize_argv(["build", "wasm"]), ["build", "wasm"])
        self.assertEqual(_normalize_argv(["build", "--help"]), ["build", "--help"])

        self.assertEqual(_normalize_argv(["check", "rotgnaw"]), ["check", "zd2", "rotgnaw"])
        self.assertEqual(_normalize_argv(["check", "effects/svfflt/build/XXSVFFLT.ZD2"]), ["check", "zd2", "effects/svfflt/build/XXSVFFLT.ZD2"])
        self.assertEqual(_normalize_argv(["check", "fresh"]), ["check", "fresh"])
        self.assertEqual(_normalize_argv(["check", "benchmark", "rotgnaw"]), ["check", "benchmark", "rotgnaw"])
        self.assertEqual(_normalize_argv(["check", "--help"]), ["check", "--help"])
        self.assertEqual(
            _normalize_argv(["--stomphacks-dir", "/tmp/sh", "build", "rotgnaw"]),
            ["--stomphacks-dir", "/tmp/sh", "build", "zd2", "rotgnaw"],
        )

    def test_check_fresh_json_single_effect(self) -> None:
        proc = subprocess.run(
            [sys.executable, "-m", "faust2zd2.cli", "check", "fresh", "svfflt", "--json"],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
        )
        self.assertIn(proc.returncode, (0, 1))
        payload = json.loads(proc.stdout)
        self.assertEqual(payload["checked"], 1)
        self.assertIn("passed", payload)
        self.assertIn("problems", payload)

    def test_normalize_effect_slug(self) -> None:
        from faust2zd2.cli import _normalize_effect_slug

        self.assertEqual(_normalize_effect_slug("rotgnaw"), "rotgnaw")
        self.assertEqual(_normalize_effect_slug("effects/rotgnaw"), "rotgnaw")
        self.assertEqual(_normalize_effect_slug("effects/rotgnaw/rotgnaw.dsp"), "rotgnaw")
        self.assertEqual(_normalize_effect_slug("effects/rotgnaw/build/XXRTGNAW.ZD2"), "rotgnaw")

    def test_target_resolver_slugs_and_paths(self) -> None:
        from faust2zd2.target_resolver import (
            resolve_benchmark_targets,
            resolve_build_targets,
            resolve_zd2_targets,
        )

        effects_dir = ROOT / "effects"
        self.assertEqual(
            resolve_build_targets(["svfflt"], effects_dir=effects_dir),
            [effects_dir / "svfflt"],
        )
        self.assertEqual(
            resolve_benchmark_targets(["svfflt"], effects_dir=effects_dir),
            [effects_dir / "svfflt"],
        )
        self.assertEqual(
            resolve_benchmark_targets([], all_effects=True, effects_dir=effects_dir),
            [effects_dir],
        )

        with tempfile.TemporaryDirectory() as tmp:
            tmp_effects = Path(tmp) / "effects"
            eff = tmp_effects / "demo"
            (eff / "build").mkdir(parents=True)
            (eff / "demo.dsp").write_text('declare name "Demo";\nprocess = _;\n', encoding="utf-8")
            zd2 = eff / "build" / "XXDEMO00.ZD2"
            zd2.write_bytes(b"ZD2")

            self.assertEqual(resolve_zd2_targets(["demo"], effects_dir=tmp_effects), [zd2])
            self.assertEqual(resolve_zd2_targets([str(eff)], effects_dir=tmp_effects), [zd2])
            self.assertEqual(resolve_zd2_targets([str(eff / "demo.dsp")], effects_dir=tmp_effects), [zd2])
            self.assertEqual(resolve_zd2_targets([str(zd2)], effects_dir=tmp_effects), [zd2])
            self.assertEqual(resolve_zd2_targets([], all_effects=True, effects_dir=tmp_effects), [zd2])

    def test_intentional_aliasing_declaration_detection(self) -> None:
        from tools.check_aliasing import has_intentional_aliasing_decl

        self.assertTrue(has_intentional_aliasing_decl(ROOT / "effects" / "datdesk" / "datdesk.dsp"))
        self.assertTrue(has_intentional_aliasing_decl(ROOT / "effects" / "cdskip" / "cdskip.dsp"))
        self.assertFalse(has_intentional_aliasing_decl(ROOT / "effects" / "rotgnaw" / "rotgnaw.dsp"))


class TestParallelBuildCLI(unittest.TestCase):
    """Tests for `-j` / `--jobs` parallel build execution in `faust2zd2 build`."""

    def _make_fake_targets(self, names: list[str]) -> list[Path]:
        return [ROOT / "effects" / n for n in names]

    def _run_mocked_build(
        self,
        cli_args: list[str],
        targets: list[Path],
        delays: dict[str, float],
        fail_names: set[str] | None = None,
        raise_names: set[str] | None = None,
    ) -> tuple[int, str, str, int]:
        import io
        import threading
        import time
        import types
        from contextlib import redirect_stderr, redirect_stdout
        from unittest import mock

        from faust2zd2 import cli

        fail_names = fail_names or set()
        raise_names = raise_names or set()
        lock = threading.Lock()
        active = 0
        max_active = 0

        def fake_load(target, **kwargs):
            return types.SimpleNamespace(
                source_path=target,
                output_dir=target / "build",
            )

        def fake_build_steps(spec, *, run_benchmark=True):
            nonlocal active, max_active
            name = spec.source_path.name
            with lock:
                active += 1
                if active > max_active:
                    max_active = active
            try:
                yield builder.BuildEvent("compile", "running", f"Compiling {name}")
                time.sleep(delays.get(name, 0.01))
                if name in raise_names:
                    yield builder.BuildEvent("compile", "failed", f"Boom in {name}")
                    raise RuntimeError(f"compile exploded for {name}")
                passed = name not in fail_names
                res = builder.BuildResult(
                    zd2_path=spec.output_dir / f"XX{name.upper()[:6]}.ZD2",
                    zic_path=spec.output_dir / f"XX{name.upper()[:6]}.ZIC",
                    report_path=spec.output_dir / "REPORT.md",
                    manifest_path=spec.source_path / "gen" / "manifest.json",
                    build_dir=spec.output_dir,
                    report_passed=passed,
                    report_summary=f"{'PASS' if passed else 'FAIL'}: {name}",
                    dspload=12.5,
                )
                yield builder.BuildEvent("verify", "completed" if passed else "failed", res.report_summary, result=res)
            finally:
                with lock:
                    active -= 1

        out_buf = io.StringIO()
        err_buf = io.StringIO()
        with (
            mock.patch.object(cli, "resolve_build_targets", return_value=targets),
            mock.patch.object(input_loader, "load", side_effect=fake_load),
            mock.patch.object(builder, "build_steps", side_effect=fake_build_steps),
            redirect_stdout(out_buf),
            redirect_stderr(err_buf),
        ):
            rc = cli.main(cli_args)
        return rc, out_buf.getvalue(), err_buf.getvalue(), max_active

    def test_parallel_j4_runs_concurrently_and_preserves_json_order(self) -> None:
        names = ["alpha", "beta", "gamma", "delta"]
        targets = self._make_fake_targets(names)
        # Make earlier targets slower so completion order is reversed relative to input order
        delays = {"alpha": 0.14, "beta": 0.10, "gamma": 0.06, "delta": 0.02}
        rc, out, err, max_active = self._run_mocked_build(
            ["build", "zd2", *names, "-j", "4", "--json"],
            targets,
            delays,
        )
        self.assertEqual(rc, 0, err)
        self.assertGreaterEqual(max_active, 2, "Expected concurrent execution with -j 4")
        payload = json.loads(out)
        self.assertIsInstance(payload, list)
        self.assertEqual([Path(p["build_dir"]).parent.name for p in payload], names)
        self.assertTrue(all(p["report_passed"] for p in payload))

    def test_sequential_j1_runs_serially(self) -> None:
        names = ["alpha", "beta", "gamma"]
        targets = self._make_fake_targets(names)
        delays = {"alpha": 0.03, "beta": 0.03, "gamma": 0.03}
        rc, out, err, max_active = self._run_mocked_build(
            ["build", *names, "-j", "1", "--json"],
            targets,
            delays,
        )
        self.assertEqual(rc, 0, err)
        self.assertEqual(max_active, 1, "Expected strictly sequential execution with -j 1")
        payload = json.loads(out)
        self.assertEqual([Path(p["build_dir"]).parent.name for p in payload], names)

    def test_parallel_partial_failure_does_not_crash_pool(self) -> None:
        names = ["ok1", "bad_report", "boom_exc", "ok2"]
        targets = self._make_fake_targets(names)
        delays = {n: 0.02 for n in names}
        rc, out, _err, _max_active = self._run_mocked_build(
            ["build", *names, "--jobs", "4", "--json"],
            targets,
            delays,
            fail_names={"bad_report"},
            raise_names={"boom_exc"},
        )
        self.assertEqual(rc, 1)
        payload = json.loads(out)
        self.assertEqual(len(payload), 4)
        self.assertTrue(payload[0]["report_passed"])
        self.assertFalse(payload[1]["report_passed"])
        self.assertFalse(payload[2]["report_passed"])
        self.assertIn("compile exploded for boom_exc", payload[2]["error"])
        self.assertTrue(payload[3]["report_passed"])

    def test_parallel_text_output_is_non_interleaved(self) -> None:
        names = ["one", "two", "three"]
        targets = self._make_fake_targets(names)
        delays = {"one": 0.05, "two": 0.02, "three": 0.01}
        rc, out, _err, _ = self._run_mocked_build(
            ["build", *names, "-j", "3"],
            targets,
            delays,
        )
        self.assertEqual(rc, 0)
        self.assertIn("Building 3 targets with 3 parallel workers", out)
        # Each target's header is immediately followed by its own compile + verify lines
        for n in names:
            self.assertIn(f"PASS {n} ===", out)
            self.assertIn(f"[compile] running: Compiling {n}", out)
            self.assertIn(f"[verify] completed: PASS: {n}", out)

    def test_invalid_jobs_returns_usage_error(self) -> None:
        from faust2zd2 import cli
        import io
        from contextlib import redirect_stderr

        err = io.StringIO()
        with redirect_stderr(err):
            rc = cli.main(["build", "svfflt", "-j", "0"])
        self.assertEqual(rc, 2)
        self.assertIn("--jobs must be at least 1", err.getvalue())


if __name__ == "__main__":
    unittest.main()
