"""Reusable native C-kernel audio regression checks (`faust2zd2 check audio`)."""

from __future__ import annotations

import json
import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional, Tuple

from .c_harness import KernelHarness, SH_FRAMES
from .faust_bridge import compile_dsp_to_kernel
from .target_resolver import default_effects_dir, list_faust_effect_dirs
from .testing import measure_idle_rms, measure_sweep_click_ratio, param_max


@dataclass
class AudioCheckResult:
    slug: str
    passed: bool
    peak: float = 0.0
    max_diff: float = 0.0
    idle_rms: Optional[float] = None
    knob_failures: List[str] = field(default_factory=list)
    error: str = ""


def _make_test_signal(num_samples: int) -> Tuple[List[float], List[float]]:
    in_l: List[float] = []
    in_r: List[float] = []
    sr = 44100.0
    for i in range(num_samples):
        t = i / sr
        s_l = 0.14 * math.sin(2.0 * math.pi * 220.0 * t) + 0.08 * math.sin(2.0 * math.pi * 554.37 * t)
        s_r = 0.14 * math.sin(2.0 * math.pi * 220.0 * t + 0.3) + 0.08 * math.sin(2.0 * math.pi * 659.25 * t)
        in_l.append(s_l)
        in_r.append(s_r)
    return in_l, in_r


def check_effect_audio(
    effect_dir: Path,
    *,
    generate_if_missing: bool = True,
    check_knobs: bool = False,
    max_knob_click_ratio: float = 4.0,
    check_idle: bool = False,
    max_idle_rms: float = 0.02,
) -> AudioCheckResult:
    """Compile and run one effect natively via KernelHarness and check finite/bounds/distinct audio."""
    slug = effect_dir.name
    c_path = effect_dir / "gen" / f"{slug}.c"
    m_path = effect_dir / "gen" / "manifest.json"

    try:
        if c_path.is_file() and m_path.is_file():
            c_src = c_path.read_text(encoding="utf-8")
            manifest = json.loads(m_path.read_text(encoding="utf-8"))
        elif generate_if_missing and (effect_dir / f"{slug}.dsp").is_file():
            res = compile_dsp_to_kernel(effect_dir / f"{slug}.dsp")
            c_src = res.kernel_c
            manifest = res.manifest
        else:
            return AudioCheckResult(slug=slug, passed=False, error="Missing gen/<slug>.c or <slug>.dsp")

        n_blocks = 1400  # ~0.51 s @ 44.1 kHz
        in_l, in_r = _make_test_signal(n_blocks * SH_FRAMES)
        is_unlatch_default = any(
            (p.get("footswitch_toggle") or p.get("footswitchToggle")) and p.get("default", 0) == 1
            for p in manifest.get("params", [])
        )

        with KernelHarness(c_src, manifest) as h:
            out_l: List[float] = []
            out_r: List[float] = []
            split_blk = n_blocks // 2
            for b in range(n_blocks):
                if is_unlatch_default and b == split_blk:
                    h.set_bypass_fade(0.0)
                s0 = b * SH_FRAMES
                ol, or_ = h.run_block(in_l[s0 : s0 + SH_FRAMES], in_r[s0 : s0 + SH_FRAMES])
                out_l.extend(ol)
                out_r.extend(or_)

        peak = 0.0
        max_diff = 0.0
        for i in range(len(out_l)):
            ol, or_ = out_l[i], out_r[i]
            if not (math.isfinite(ol) and math.isfinite(or_)):
                return AudioCheckResult(slug=slug, passed=False, error=f"Non-finite output at sample {i}")
            ap = max(abs(ol), abs(or_))
            if ap > peak:
                peak = ap
            d = max(abs(ol - in_l[i]), abs(or_ - in_r[i]))
            if d > max_diff:
                max_diff = d

        if peak > 8.0:
            return AudioCheckResult(slug=slug, passed=False, peak=peak, max_diff=max_diff, error=f"Peak {peak:.2f} exceeds 8.0")
        if peak < 1e-4:
            return AudioCheckResult(slug=slug, passed=False, peak=peak, max_diff=max_diff, error="Silent output")
        if max_diff < 1e-4:
            return AudioCheckResult(slug=slug, passed=False, peak=peak, max_diff=max_diff, error="Output identical to dry input")

        idle_val: Optional[float] = None
        if check_idle:
            idle_val = measure_idle_rms(slug, effects_dir=effect_dir.parent)
            if idle_val > max_idle_rms:
                return AudioCheckResult(
                    slug=slug,
                    passed=False,
                    peak=peak,
                    max_diff=max_diff,
                    idle_rms=idle_val,
                    error=f"Idle RMS {idle_val:.4f} exceeds {max_idle_rms:.4f}",
                )

        knob_failures: List[str] = []
        if check_knobs:
            for p in manifest.get("params", []):
                if p.get("values") or p.get("footswitch_toggle") or p.get("footswitchToggle"):
                    continue
                if p.get("rate") or p.get("lfo_sync") or p.get("coeff_type") == "int32":
                    continue
                pmax = param_max(p)
                if pmax <= 1.0:
                    continue
                v_lo = round(0.2 * pmax)
                v_hi = round(0.8 * pmax)
                if v_lo == v_hi:
                    continue
                max_jump, steady = measure_sweep_click_ratio(
                    slug, p["name"], v_lo, v_hi, effects_dir=effect_dir.parent
                )
                ratio = max_jump / max(steady, 1e-4)
                if max_jump > 0.02 and ratio > max_knob_click_ratio:
                    knob_failures.append(f"{p['name']}({ratio:.1f}x)")

        if knob_failures:
            return AudioCheckResult(
                slug=slug,
                passed=False,
                peak=peak,
                max_diff=max_diff,
                idle_rms=idle_val,
                knob_failures=knob_failures,
                error="Knob click ratio exceeded: " + ", ".join(knob_failures),
            )

        return AudioCheckResult(slug=slug, passed=True, peak=peak, max_diff=max_diff, idle_rms=idle_val)
    except Exception as exc:
        return AudioCheckResult(slug=slug, passed=False, error=str(exc))


def run_audio_checks(
    targets: Optional[List[str]] = None,
    *,
    effects_dir: Optional[Path] = None,
    generate_if_missing: bool = True,
    check_knobs: bool = False,
    max_knob_click_ratio: float = 4.0,
    check_idle: bool = False,
    max_idle_rms: float = 0.02,
) -> List[AudioCheckResult]:
    base = effects_dir or default_effects_dir()
    all_dirs = list_faust_effect_dirs(base)
    if targets:
        want = {t.lower() for t in targets}
        dirs = [d for d in all_dirs if d.name.lower() in want]
    else:
        dirs = all_dirs

    results: List[AudioCheckResult] = []
    for d in dirs:
        results.append(
            check_effect_audio(
                d,
                generate_if_missing=generate_if_missing,
                check_knobs=check_knobs,
                max_knob_click_ratio=max_knob_click_ratio,
                check_idle=check_idle,
                max_idle_rms=max_idle_rms,
            )
        )
    return results
