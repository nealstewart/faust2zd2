"""API & engine tests for Zoom Faust FX Studio v2 (Phases 1-3)."""

from __future__ import annotations

import base64
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from zoom_faust_fx.server import kernel_cache, project_store
from zoom_faust_fx.server.app import create_app


GAIN_DSP = """declare name "StudioTestGain";
declare filename "XXSTGAIN";
declare description "Test gain";

import("stdfaust.lib");

gain = hslider("Gain", 75, 0, 100, 1) : /(50.0) : si.smoo;
process = *(gain), *(gain);
"""

BAD_SYNTAX_DSP = """import("stdfaust.lib");
process = +( ;
"""

BAD_ALLOWLIST_DSP = """import("stdfaust.lib");
process = re.stereo_freeverb(0.5, 0.5, 0.5, 0.5);
"""


class TestStudioApi(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.app = create_app()
        cls.client = TestClient(cls.app)

    def test_capabilities_reports_toolchain(self) -> None:
        resp = self.client.get("/api/capabilities")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        for key in ("faust_available", "zig_available", "ti_cgt_available", "direct_midi_available", "midi_ports"):
            self.assertIn(key, data)

    def test_templates_and_samples_and_effects_list(self) -> None:
        r_tpl = self.client.get("/api/templates")
        self.assertEqual(r_tpl.status_code, 200)
        tpls = r_tpl.json()["templates"]
        self.assertGreaterEqual(len(tpls), 5)

        r_eff = self.client.get("/api/effects")
        self.assertEqual(r_eff.status_code, 200)
        effs = r_eff.json()["effects"]
        self.assertGreater(len(effs), 0)

        r_smp = self.client.get("/api/samples")
        self.assertEqual(r_smp.status_code, 200)
        self.assertIn("samples", r_smp.json())

    def test_project_store_save_and_load_roundtrip(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            eff_root = Path(td)
            bmp = [[1 if (x == y) else 0 for x in range(32)] for y in range(32)]
            saved = project_store.save_effect(
                "my_test_fx",
                dsp_code=GAIN_DSP,
                manifest={"name": "MyTestFX", "filename": "XXMYTEST", "id": "07001099"},
                icon_bitmap=bmp,
                effects_dir=eff_root,
            )
            self.assertEqual(saved["slug"], "my_test_fx")
            loaded = project_store.load_effect("my_test_fx", effects_dir=eff_root)
            self.assertEqual(loaded["dsp_code"], GAIN_DSP)
            self.assertEqual(loaded["manifest"]["name"], "MyTestFX")
            self.assertEqual(len(loaded["icon_bitmap"]), 32)

    def test_transport_mode_switch_and_ports(self) -> None:
        r_ports = self.client.get("/api/pedal/ports")
        self.assertEqual(r_ports.status_code, 200)
        self.assertIn("inputs", r_ports.json())

        for mode in ("direct", "webmidi", "auto"):
            r = self.client.post("/api/pedal/transport", json={"mode": mode})
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.json()["transport_mode"], mode)

    def test_preview_wasm_valid_and_cached(self) -> None:
        r1 = self.client.post(
            "/api/preview/wasm",
            json={"dsp_code": GAIN_DSP, "name": "StudioTestGain"},
        )
        self.assertEqual(r1.status_code, 200)
        d1 = r1.json()
        self.assertTrue(d1["ok"], f"Preview failed: {d1}")
        wasm_bytes = base64.b64decode(d1["wasm_base64"])
        self.assertTrue(wasm_bytes.startswith(b"\x00asm"), "Invalid WASM magic header")
        self.assertGreater(len(d1["params"]), 0)
        self.assertIn("SH_AUDIO_FN", d1["kernel_c"])

        # Second identical call should hit cache
        r2 = self.client.post(
            "/api/preview/wasm",
            json={"dsp_code": GAIN_DSP, "name": "StudioTestGain"},
        )
        self.assertEqual(r2.status_code, 200)
        self.assertTrue(r2.json()["cached"])

    def test_preview_wasm_allowlist_and_syntax_diagnostics(self) -> None:
        r_allow = self.client.post(
            "/api/preview/wasm",
            json={"dsp_code": BAD_ALLOWLIST_DSP, "name": "BadAllow"},
        )
        self.assertEqual(r_allow.status_code, 200)
        d_allow = r_allow.json()
        self.assertFalse(d_allow["ok"])
        self.assertEqual(d_allow["stage"], "allowlist")
        self.assertTrue(d_allow.get("suggestion"))

        r_syn = self.client.post(
            "/api/preview/wasm",
            json={"dsp_code": BAD_SYNTAX_DSP, "name": "BadSyntax"},
        )
        self.assertEqual(r_syn.status_code, 200)
        d_syn = r_syn.json()
        self.assertFalse(d_syn["ok"])
        self.assertEqual(d_syn["stage"], "faust_codegen")

    def test_native_kernel_test_suite_endpoint(self) -> None:
        resp = self.client.post(
            "/api/debug/test",
            json={"dsp_code": GAIN_DSP, "name": "StudioTestGain"},
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertTrue(data["ok"], f"Test suite error: {data}")
        self.assertTrue(data["passed"], f"Expected gain DSP to pass: {data}")
        check_ids = {c["id"] for c in data["checks"]}
        self.assertEqual(
            check_ids,
            {"silence_stability", "gain_staging", "dry_wet_delta", "param_fuzz"},
        )
        self.assertIn("gain_db", data["gain_staging"])

    def test_all_templates_compile_to_wasm_and_pass_native_tests(self) -> None:
        templates = project_store.list_templates()
        self.assertGreaterEqual(len(templates), 6)
        for tpl in templates:
            with self.subTest(template=tpl["id"]):
                rw = self.client.post(
                    "/api/preview/wasm",
                    json={"dsp_code": tpl["dsp_code"], "name": tpl["name"]},
                )
                self.assertEqual(rw.status_code, 200)
                dw = rw.json()
                self.assertTrue(dw["ok"], f"Template {tpl['id']} WASM failed: {dw}")

                rt = self.client.post(
                    "/api/debug/test",
                    json={"dsp_code": tpl["dsp_code"], "name": tpl["name"]},
                )
                self.assertEqual(rt.status_code, 200)
                dt = rt.json()
                self.assertTrue(dt["ok"] and dt["passed"], f"Template {tpl['id']} native test failed: {dt}")

    def test_kernel_cache_cosmetic_declare_hash_invariance(self) -> None:
        h1 = kernel_cache.compute_dsp_body_hash(GAIN_DSP)
        relabeled = (
            'declare name "RenamedGain";\n'
            'declare zd2_filename "XXRENAME";\n'
            'declare zd2_id "07001999";\n'
            'declare zd2_display "REN GAIN";\n'
            'declare zd2_badge "RG";\n'
            'declare description "Updated label only";\n'
            'declare zd2_intentional_aliasing "true";\n'
            'import("stdfaust.lib");\n'
            'gain = hslider("Gain", 75, 0, 100, 1) : /(50.0) : si.smoo;\n'
            'process = *(gain), *(gain);\n'
        )
        h2 = kernel_cache.compute_dsp_body_hash(relabeled)
        self.assertEqual(h1, h2, "Cosmetic declare edits must not invalidate DSP kernel cache hash")

        changed_math = relabeled.replace("*(gain), *(gain)", "*(gain * 0.5), *(gain * 0.5)")
        self.assertNotEqual(h1, kernel_cache.compute_dsp_body_hash(changed_math))

    def test_verify_endpoint_json_and_sse_streaming(self) -> None:
        # 1. Batch JSON mode
        r_json = self.client.post(
            "/api/verify",
            json={"dsp_code": GAIN_DSP, "name": "StudioTestGain", "stream": False},
        )
        self.assertEqual(r_json.status_code, 200)
        d = r_json.json()
        self.assertTrue(d["ok"], f"Verify JSON failed: {d}")
        self.assertTrue(d["passed"], f"Expected GAIN_DSP to pass verify: {d}")
        self.assertIn(d["audio"]["status"], ("pass", "warn"))
        self.assertEqual(d["audio"]["gain_staging"]["status"], "HOT")  # default 75/50 = +3.5 dB
        self.assertTrue(d["aliasing"]["available"])
        self.assertIn("CLEAN", d["aliasing"]["statuses"])
        self.assertIn("SH_AUDIO_FN", d["kernel_c"])

        # 2. SSE streaming mode
        import json as _json

        r_sse = self.client.post(
            "/api/verify",
            json={"dsp_code": GAIN_DSP, "name": "StudioTestGain", "stream": True},
        )
        self.assertEqual(r_sse.status_code, 200)
        self.assertIn("text/event-stream", r_sse.headers.get("content-type", ""))
        events = [
            _json.loads(line[len("data: ") :])
            for line in r_sse.text.splitlines()
            if line.startswith("data: ")
        ]
        event_types = [ev["type"] for ev in events]
        self.assertEqual(event_types, ["kernel", "audio", "benchmark", "aliasing", "complete"])
        self.assertTrue(events[-1]["passed"])

    def test_verify_catches_aliasing_and_respects_intentional_declare(self) -> None:
        raw_clip_dsp = (
            'declare name "RawClip";\n'
            'import("stdfaust.lib");\n'
            'd = hslider("Drive", 85, 0, 100, 1);\n'
            'process = ma.tanh(*(1.0 + d * 0.2)), ma.tanh(*(1.0 + d * 0.2));\n'
        )
        r_fail = self.client.post("/api/verify", json={"dsp_code": raw_clip_dsp, "name": "RawClip"})
        self.assertEqual(r_fail.status_code, 200)
        d_fail = r_fail.json()
        self.assertTrue(d_fail["ok"])
        self.assertEqual(d_fail["aliasing"]["status"], "fail")
        self.assertIn("ALIAS", d_fail["aliasing"]["statuses"])

        lofi_dsp = 'declare zd2_intentional_aliasing "true";\n' + raw_clip_dsp
        r_intent = self.client.post("/api/verify", json={"dsp_code": lofi_dsp, "name": "RawClip"})
        self.assertEqual(r_intent.status_code, 200)
        d_intent = r_intent.json()
        self.assertTrue(d_intent["ok"])
        self.assertEqual(d_intent["aliasing"]["status"], "pass")
        self.assertIn("INTENTIONAL", d_intent["aliasing"]["statuses"])

    def test_verify_unscaled_time_blocks_aliasing_computation(self) -> None:
        unscaled_delay_dsp = (
            'declare name "UnscaledComb";\n'
            'import("stdfaust.lib");\n'
            'mix = hslider("Mix", 50, 0, 100, 1) * 0.01;\n'
            'comb = _ <: (_ + de.delay(256, 75)) * 0.5;\n'
            'process = ef.dryWetMixer(mix, (comb, comb));\n'
        )
        r = self.client.post("/api/verify", json={"dsp_code": unscaled_delay_dsp, "name": "UnscaledComb"})
        self.assertEqual(r.status_code, 200)
        d = r.json()
        self.assertTrue(d["ok"])
        alias = d["aliasing"]
        self.assertEqual(alias["status"], "fail")
        self.assertFalse(alias["aliasing_computed"])
        self.assertIsNone(alias["mean_alias_db"])
        self.assertIn("Not able to compute aliasing due to unscaled time-dependent constants", alias["suggestion"])


if __name__ == "__main__":
    unittest.main()
