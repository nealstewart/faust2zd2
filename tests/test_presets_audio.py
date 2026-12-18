"""
Generic validation and end-to-end audio tests for all web auditioner `PRESETS`
in `web/js/core/constants.js`:

  1. Static parameter bounds audit: every preset slot slug exists and every
     parameter override is an integer within its manifest `[min, max]` range.
  2. End-to-end chain audio test: every serial preset chain is compiled and
     executed through `KernelHarness` on both a normal plucked riff (0.15 peak)
     and a quiet plucked riff (0.05 peak), verifying finite, bounded, audible
     output with no silent dropout.
"""

from __future__ import annotations

import json
import math
import re
import unittest
from pathlib import Path
from typing import Any, Dict, List, Tuple

from faust2zd2.target_resolver import default_effects_dir
from tests.c_harness import KernelHarness, SH_FRAMES

ROOT = Path(__file__).resolve().parent.parent
EFFECTS_DIR = default_effects_dir()
CONSTANTS_JS = ROOT / "web" / "js" / "core" / "constants.js"
AUX_BUS_SLUGS = {"wfsplit", "wfswap", "wfmerge"}


def _find_effect_files(slug: str) -> Tuple[Path, Path]:
    for c_path, m_path in (
        (EFFECTS_DIR / slug / "gen" / f"{slug}.c", EFFECTS_DIR / slug / "gen" / "manifest.json"),
        (EFFECTS_DIR / slug / f"{slug}.c", EFFECTS_DIR / slug / "manifest.json"),
    ):
        if c_path.is_file() and m_path.is_file():
            return c_path, m_path
    raise FileNotFoundError(f"Could not locate C kernel & manifest for effect '{slug}'")


def _param_bounds(p: Dict[str, Any]) -> Tuple[int, int]:
    pmin = int(p.get("min", 0))
    if "values" in p:
        return pmin, len(p["values"]) - 1
    rate_cfg = p.get("rate") or p.get("lfo_sync")
    if rate_cfg:
        hz_clicks = (int(rate_cfg["max_dhz"]) - int(rate_cfg["min_dhz"])) // int(rate_cfg.get("step_dhz", 1))
        return pmin, hz_clicks + len(rate_cfg.get("notes", []))
    if p.get("bpm_sync") and p.get("max") is None:
        return pmin, int(p.get("max_ms", 2000)) + 20
    return pmin, int(p.get("max", 100))


def _parse_presets_js(txt: str) -> Dict[str, List[Tuple[str, Dict[str, float]]]]:
    m = re.search(r"export const PRESETS = Object\.freeze\((\{.*?\n\})\);", txt, re.S)
    if not m:
        raise AssertionError("Could not locate PRESETS in web/js/core/constants.js")
    body = m.group(1)

    presets: Dict[str, List[Tuple[str, Dict[str, float]]]] = {}
    for pm in re.finditer(r"^\s*(\w+):\s*\[(.*?)\],", body, re.M | re.S):
        preset_id, arr_body = pm.group(1), pm.group(2)
        slots: List[Tuple[str, Dict[str, float]]] = []
        # Match either 'slug' string entries or { slug: '...', params: { ... } } objects
        token_re = re.compile(
            r"\{\s*slug:\s*'([^']+)'(?:,\s*params:\s*\{([^}]*)\})?[^}]*\}|'([^']+)'",
            re.S,
        )
        for tm in token_re.finditer(arr_body):
            if tm.group(3):
                slots.append((tm.group(3), {}))
            else:
                slug = tm.group(1)
                params: Dict[str, float] = {}
                if tm.group(2):
                    for kv in re.finditer(r"(\w+):\s*(-?[0-9.]+)", tm.group(2)):
                        params[kv.group(1)] = float(kv.group(2))
                slots.append((slug, params))
        presets[preset_id] = slots
    return presets


def _apply_preset_params(h: KernelHarness, manifest: Dict[str, Any], overrides: Dict[str, float]) -> None:
    import ctypes

    icoef_view = ctypes.cast(h.coef, ctypes.POINTER(ctypes.c_int32))
    pmap = {p["name"]: p for p in manifest.get("params", []) if not p.get("footswitch_toggle")}
    for name, raw_val in overrides.items():
        p = pmap[name]
        slot = h.param_slots[name]
        pmin, pmax = _param_bounds(p)
        val = max(pmin, min(pmax, int(round(raw_val))))
        rate_cfg = p.get("rate") or p.get("lfo_sync")
        if rate_cfg:
            min_dhz = int(rate_cfg["min_dhz"])
            max_dhz = int(rate_cfg["max_dhz"])
            step_dhz = int(rate_cfg.get("step_dhz", 1))
            hz_max_click = (max_dhz - min_dhz) // step_dhz
            hz = (min_dhz + val * step_dhz) * 0.1 if val <= hz_max_click else 2.0
            icoef_view[slot] = int(round(hz * 97391.548))
        elif p.get("coeff_type") == "int32":
            icoef_view[slot] = int(val)
        elif p.get("curve") == "stock_vol":
            h.coef[slot] = (val / 80.0) if val <= 80 else (1.0 + (val - 80.0) / 40.0)
        else:
            h.coef[slot] = (val / float(pmax)) if pmax > 0 else 0.0


def _make_plucked_signal(num_samples: int, amp: float, period_s: float = 0.35, tau_s: float = 0.18) -> Tuple[List[float], List[float]]:
    sr = 44100.0
    period_n = int(sr * period_s)
    in_l: List[float] = []
    in_r: List[float] = []
    for i in range(num_samples):
        t_note = (i % period_n) / sr
        env = amp * math.exp(-t_note / tau_s)
        t = i / sr
        in_l.append(env * (0.72 * math.sin(2.0 * math.pi * 220.0 * t) + 0.28 * math.sin(2.0 * math.pi * 554.37 * t)))
        in_r.append(env * (0.72 * math.sin(2.0 * math.pi * 220.0 * t + 0.25) + 0.28 * math.sin(2.0 * math.pi * 659.25 * t)))
    return in_l, in_r


def _is_unlatch_default(manifest: Dict[str, Any]) -> bool:
    return any(
        (p.get("footswitch_toggle") or p.get("footswitchToggle")) and p.get("default", 0) == 1
        for p in manifest.get("params", [])
    )


class TestPresetsAudio(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        if not (EFFECTS_DIR / "jnglcmp").is_dir():
            raise unittest.SkipTest(
                f"Preset effect pack not present in {EFFECTS_DIR} (set FAUST2ZD2_EFFECTS_DIR to test full presets)"
            )

    def test_all_web_presets_have_valid_param_ranges(self) -> None:
        presets = _parse_presets_js(CONSTANTS_JS.read_text(encoding="utf-8"))
        self.assertGreater(len(presets), 10, "Expected >10 presets in constants.js")

        checked_params = 0
        for preset_id, slots in presets.items():
            self.assertGreater(len(slots), 0, f"Preset '{preset_id}' has no slots")
            for slug, params in slots:
                if slug in AUX_BUS_SLUGS:
                    continue
                _, m_path = _find_effect_files(slug)
                manifest = json.loads(m_path.read_text(encoding="utf-8-sig"))
                pmap = {p["name"]: p for p in manifest.get("params", []) if not p.get("footswitch_toggle")}
                for name, raw_val in params.items():
                    checked_params += 1
                    with self.subTest(preset=preset_id, slug=slug, param=name, value=raw_val):
                        self.assertIn(name, pmap, f"{preset_id}: unknown param {slug}.{name}")
                        self.assertEqual(
                            raw_val,
                            int(raw_val),
                            f"{preset_id}: {slug}.{name}={raw_val} must be an integer raw param index",
                        )
                        pmin, pmax = _param_bounds(pmap[name])
                        self.assertGreaterEqual(raw_val, pmin, f"{preset_id}: {slug}.{name}={raw_val} < min {pmin}")
                        self.assertLessEqual(raw_val, pmax, f"{preset_id}: {slug}.{name}={raw_val} > max {pmax}")

        self.assertGreater(checked_params, 50, "Expected to audit >50 preset param overrides")

    def test_all_web_preset_chains_audible_on_dynamic_input(self) -> None:
        presets = _parse_presets_js(CONSTANTS_JS.read_text(encoding="utf-8"))
        n_blocks = int(44100 * 2.0) // SH_FRAMES
        n_samples = n_blocks * SH_FRAMES

        signals = [
            ("normal_pluck", _make_plucked_signal(n_samples, amp=0.15), -14.0, 6.0),
            ("quiet_pluck", _make_plucked_signal(n_samples, amp=0.05), -18.0, 10.0),
        ]

        # Cache compiled harnesses across presets that share effects
        manifest_cache: Dict[str, Dict[str, Any]] = {}
        c_src_cache: Dict[str, str] = {}

        for preset_id, slots in presets.items():
            if any(slug in AUX_BUS_SLUGS for slug, _ in slots):
                continue

            harnesses: List[Tuple[str, KernelHarness, Dict[str, Any], Dict[str, float]]] = []
            try:
                for slug, params in slots:
                    if slug not in manifest_cache:
                        c_path, m_path = _find_effect_files(slug)
                        c_src_cache[slug] = c_path.read_text(encoding="utf-8")
                        manifest_cache[slug] = json.loads(m_path.read_text(encoding="utf-8-sig"))
                    m = manifest_cache[slug]
                    h = KernelHarness(c_src_cache[slug], m)
                    harnesses.append((slug, h, m, params))

                for sig_name, (in_l, in_r), min_gain_db, max_gain_db in signals:
                    with self.subTest(preset=preset_id, signal=sig_name):
                        unlatch_flags = [_is_unlatch_default(m) for _, _, m, _ in harnesses]
                        for _, h, m, params in harnesses:
                            h.reset()
                            _apply_preset_params(h, m, params)

                        split_blk = n_blocks // 2
                        in_sq = 0.0
                        out_sq = 0.0
                        eval_samples = 0
                        for b in range(n_blocks):
                            s0 = b * SH_FRAMES
                            s1 = s0 + SH_FRAMES
                            blk_l = in_l[s0:s1]
                            blk_r = in_r[s0:s1]
                            if b >= split_blk:
                                in_sq += sum(x * x + y * y for x, y in zip(blk_l, blk_r))
                            for (_, h, _, _), is_unlatch in zip(harnesses, unlatch_flags):
                                h.set_bypass_fade(0.0 if (is_unlatch and b < split_blk) else 1.0)
                                blk_l, blk_r = h.run_block(blk_l, blk_r)
                            for v in blk_l + blk_r:
                                self.assertTrue(math.isfinite(v), f"{preset_id} ({sig_name}): non-finite sample {v}")
                                self.assertLessEqual(abs(v), 8.0, f"{preset_id} ({sig_name}): sample {v} exceeds +-8.0")
                            if b >= split_blk:
                                out_sq += sum(x * x + y * y for x, y in zip(blk_l, blk_r))
                                eval_samples += SH_FRAMES

                        in_rms = math.sqrt(in_sq / (2.0 * eval_samples))
                        out_rms = math.sqrt(out_sq / (2.0 * eval_samples))
                        gain_db = 20.0 * math.log10(max(1e-9, out_rms) / max(1e-9, in_rms))
                        self.assertGreater(
                            gain_db,
                            min_gain_db,
                            f"{preset_id} ({sig_name}): chain output too quiet ({gain_db:+.1f} dB, out_rms={out_rms:.5f})",
                        )
                        self.assertLess(
                            gain_db,
                            max_gain_db,
                            f"{preset_id} ({sig_name}): chain output too loud ({gain_db:+.1f} dB, out_rms={out_rms:.5f})",
                        )
            finally:
                for _, h, _, _ in harnesses:
                    h.close()


if __name__ == "__main__":
    unittest.main()
