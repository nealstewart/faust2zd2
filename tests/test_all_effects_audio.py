"""
Integration test that compiles and executes every effect in `effects/*`
natively via `KernelHarness` (`zig clang`) and verifies:
  1. It produces finite, non-silent audio within hardware bounds `[-8, 8]`.
  2. Its processed audio differs from the dry input signal.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import List, Tuple
import unittest

from faust2zd2.target_resolver import default_effects_dir
from tests.c_harness import KernelHarness, SH_FRAMES

ROOT = Path(__file__).resolve().parent.parent
EFFECTS_DIR = default_effects_dir()


def _discover_effect_kernels() -> List[Tuple[str, Path, Path]]:
    found: List[Tuple[str, Path, Path]] = []
    for d in sorted(EFFECTS_DIR.iterdir()):
        if not d.is_dir():
            continue
        slug = d.name
        candidates = [
            (d / "gen" / f"{slug}.c", d / "gen" / "manifest.json"),
            (d / f"{slug}.c", d / "manifest.json"),
        ]
        for c_path, m_path in candidates:
            if c_path.is_file() and m_path.is_file():
                found.append((slug, c_path, m_path))
                break
    return found


def _make_test_signal(num_samples: int) -> Tuple[List[float], List[float]]:
    in_l: List[float] = []
    in_r: List[float] = []
    sr = 44100.0
    for i in range(num_samples):
        t = i / sr
        # Multi-tone chord at ~-15 dBFS with slight L/R stereo difference
        s_l = 0.14 * math.sin(2.0 * math.pi * 220.0 * t) + 0.08 * math.sin(2.0 * math.pi * 554.37 * t)
        s_r = 0.14 * math.sin(2.0 * math.pi * 220.0 * t + 0.3) + 0.08 * math.sin(2.0 * math.pi * 659.25 * t)
        in_l.append(s_l)
        in_r.append(s_r)
    return in_l, in_r


PRIMARY_MODE_NAMES = {"Mode", "Voice", "Type", "Model", "Format", "FIR", "Pred"}


def _make_plucked_signal(num_samples: int, amp: float = 0.12) -> Tuple[List[float], List[float]]:
    in_l: List[float] = []
    in_r: List[float] = []
    sr = 44100.0
    period_n = int(sr * 0.35)
    for i in range(num_samples):
        t_note = (i % period_n) / sr
        env = amp * math.exp(-t_note / 0.18)
        t = i / sr
        in_l.append(env * (0.72 * math.sin(2.0 * math.pi * 220.0 * t) + 0.28 * math.sin(2.0 * math.pi * 554.37 * t)))
        in_r.append(env * (0.72 * math.sin(2.0 * math.pi * 220.0 * t + 0.25) + 0.28 * math.sin(2.0 * math.pi * 659.25 * t)))
    return in_l, in_r


class TestAllEffectsAudio(unittest.TestCase):
    def test_all_effects_produce_distinct_audio(self) -> None:
        effects = _discover_effect_kernels()
        self.assertGreater(len(effects), 0, "No effect kernels found in effects/*")

        n_blocks = 1400  # ~0.51 s @ 44.1 kHz
        in_l, in_r = _make_test_signal(n_blocks * SH_FRAMES)

        for slug, c_path, m_path in effects:
            with self.subTest(effect=slug):
                c_src = c_path.read_text(encoding="utf-8")
                manifest = json.loads(m_path.read_text(encoding="utf-8"))
                is_unlatch_default = any(
                    (p.get("footswitch_toggle") or p.get("footswitchToggle")) and p.get("default", 0) == 1
                    for p in manifest.get("params", [])
                )

                with KernelHarness(c_src, manifest) as h:
                    out_l: List[float] = []
                    out_r: List[float] = []
                    split_blk = n_blocks // 2

                    for b in range(n_blocks):
                        if is_unlatch_default:
                            h.set_bypass_fade(0.0 if b < split_blk else 1.0)
                        else:
                            h.set_bypass_fade(1.0)
                        s0 = b * SH_FRAMES
                        s1 = s0 + SH_FRAMES
                        ol, or_ = h.run_block(in_l[s0:s1], in_r[s0:s1])
                        out_l.extend(ol)
                        out_r.extend(or_)

                # Evaluate the last 0.20 s (8,820 samples) after warmup / engage
                tail = 8820
                ol_tail = out_l[-tail:]
                or_tail = out_r[-tail:]
                il_tail = in_l[-tail:]
                ir_tail = in_r[-tail:]

                for v in ol_tail + or_tail:
                    self.assertTrue(math.isfinite(v), f"{slug}: non-finite output sample {v}")
                    self.assertLessEqual(abs(v), 8.0, f"{slug}: output sample {v} exceeds +-8.0")

                rms_out = math.sqrt(
                    sum(x * x + y * y for x, y in zip(ol_tail, or_tail)) / (2.0 * tail)
                )
                diff_rms = math.sqrt(
                    sum((ol - il) ** 2 + (or_ - ir) ** 2 for ol, or_, il, ir in zip(ol_tail, or_tail, il_tail, ir_tail))
                    / (2.0 * tail)
                )

                self.assertGreater(rms_out, 1e-3, f"{slug}: produced near-silent audio (rms={rms_out:.6f})")
                self.assertGreater(diff_rms, 1e-4, f"{slug}: output matches dry input (diff_rms={diff_rms:.6f})")

    def test_all_effect_modes_audible_on_plucked_input(self) -> None:
        effects = _discover_effect_kernels()
        n_blocks = int(44100 * 1.4) // SH_FRAMES
        n_samples = n_blocks * SH_FRAMES
        in_l, in_r = _make_plucked_signal(n_samples, amp=0.12)
        in_rms = math.sqrt(sum(x * x + y * y for x, y in zip(in_l, in_r)) / (2.0 * n_samples))

        for slug, c_path, m_path in effects:
            manifest = json.loads(m_path.read_text(encoding="utf-8-sig"))
            mode_param = next(
                (
                    p
                    for p in manifest.get("params", [])
                    if not p.get("footswitch_toggle")
                    and p.get("name") in PRIMARY_MODE_NAMES
                    and isinstance(p.get("values"), list)
                    and len(p["values"]) >= 2
                ),
                None,
            )
            if mode_param is None:
                continue

            c_src = c_path.read_text(encoding="utf-8")
            values = mode_param["values"]
            max_idx = len(values) - 1

            with KernelHarness(c_src, manifest) as h:
                for idx, label in enumerate(values):
                    with self.subTest(effect=slug, param=mode_param["name"], mode=label):
                        h.reset()
                        h.set_bypass_fade(1.0)
                        h.set_param_norm(mode_param["name"], idx / float(max_idx))

                        out_sq = 0.0
                        for b in range(n_blocks):
                            s0 = b * SH_FRAMES
                            s1 = s0 + SH_FRAMES
                            ol, or_ = h.run_block(in_l[s0:s1], in_r[s0:s1])
                            for v in ol + or_:
                                self.assertTrue(
                                    math.isfinite(v),
                                    f"{slug} [{mode_param['name']}={label}]: non-finite sample {v}",
                                )
                                self.assertLessEqual(
                                    abs(v),
                                    8.0,
                                    f"{slug} [{mode_param['name']}={label}]: sample {v} exceeds +-8.0",
                                )
                            out_sq += sum(x * x + y * y for x, y in zip(ol, or_))

                        out_rms = math.sqrt(out_sq / (2.0 * n_samples))
                        gain_db = 20.0 * math.log10(max(1e-9, out_rms) / max(1e-9, in_rms))
                        self.assertGreater(
                            gain_db,
                            -24.0,
                            f"{slug} [{mode_param['name']}={label}]: near-silent on plucked input ({gain_db:+.1f} dB, rms={out_rms:.5f})",
                        )


if __name__ == "__main__":
    unittest.main()
