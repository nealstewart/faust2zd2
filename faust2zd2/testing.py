"""Reusable native-kernel testing helpers for faust2zd2 effect packs.

Provides a clean API for per-effect DSP regression tests (e.g. in `hverv_effects/tests/`)
and powers `faust2zd2 check audio --check-knobs --check-idle`.
"""

from __future__ import annotations

from contextlib import contextmanager
import ctypes
import json
import math
from pathlib import Path
from typing import Dict, Iterator, List, Optional, Tuple, Union

from .c_harness import KernelHarness, SH_FRAMES
from .faust_bridge import compile_dsp_to_kernel
from .target_resolver import default_effects_dir

SR = 44100.0

_KERNEL_CACHE: Dict[Tuple[str, str], Tuple[str, dict]] = {}


def load_effect(
    slug: str,
    *,
    effects_dir: Optional[Path] = None,
    generate_if_missing: bool = True,
) -> Tuple[str, dict]:
    """Load `(kernel_c, manifest)` for *slug*, compiling `<slug>.dsp` on the fly if `gen/` is absent."""
    base = (effects_dir or default_effects_dir()).resolve()
    key = (str(base), slug)
    if key in _KERNEL_CACHE:
        return _KERNEL_CACHE[key]

    d = base / slug
    c_path = d / "gen" / f"{slug}.c"
    m_path = d / "gen" / "manifest.json"
    if c_path.is_file() and m_path.is_file():
        res = (c_path.read_text(encoding="utf-8"), json.loads(m_path.read_text(encoding="utf-8-sig")))
    elif generate_if_missing and (d / f"{slug}.dsp").is_file():
        compiled = compile_dsp_to_kernel(d / f"{slug}.dsp")
        res = (compiled.kernel_c, compiled.manifest)
    else:
        raise FileNotFoundError(f"Missing generated kernel or .dsp for '{slug}' in {d}")

    _KERNEL_CACHE[key] = res
    return res


def _find_param(manifest: dict, name: str) -> dict:
    for p in manifest.get("params", []):
        if p["name"] == name:
            return p
    raise KeyError(f"Parameter {name!r} not found in {manifest.get('name')}")


def param_max(p: dict) -> float:
    """Return the maximum click value for a manifest parameter entry."""
    if "max" in p:
        return float(p["max"])
    if "values" in p:
        return float(len(p["values"]) - 1)
    if p.get("time") or p.get("time_sync"):
        ts = p.get("time") or p["time_sync"]
        step = int(ts.get("step_ms", 1))
        notes = ts.get("notes", []) if p.get("bpm_sync") else []
        return float((int(ts["max_ms"]) - int(ts["min_ms"])) // step + len(notes))
    if p.get("rate") or p.get("lfo_sync"):
        ls = p.get("rate") or p["lfo_sync"]
        step = int(ls.get("step_dhz", 1))
        notes = ls.get("notes", []) if p.get("bpm_sync") else []
        return float((int(ls["max_dhz"]) - int(ls["min_dhz"])) // step + len(notes))
    return 100.0


def set_param(h: KernelHarness, name: str, value: Union[str, int, float]) -> None:
    """Set a parameter by display label (e.g. 'MS20', 'HP') or click value."""
    p = _find_param(h.manifest, name)
    slot = h.param_slots[name]
    if isinstance(value, str):
        vals = p.get("values") or []
        if value not in vals:
            raise ValueError(f"{name!r}: {value!r} not in {vals}")
        click = float(vals.index(value))
    else:
        click = float(value)

    p_max = param_max(p)
    rate_cfg = p.get("rate") or p.get("lfo_sync")
    if rate_cfg:
        min_dhz = int(rate_cfg["min_dhz"])
        max_dhz = int(rate_cfg["max_dhz"])
        step_dhz = int(rate_cfg.get("step_dhz", 1))
        hz_max_click = (max_dhz - min_dhz) // step_dhz
        hz = (min_dhz + click * step_dhz) * 0.1 if click <= hz_max_click else 2.0
        icoef = ctypes.cast(h.coef, ctypes.POINTER(ctypes.c_int32))
        icoef[slot] = int(round(hz * 97391.548))
    elif p.get("coeff_type") == "int32":
        icoef = ctypes.cast(h.coef, ctypes.POINTER(ctypes.c_int32))
        icoef[slot] = int(round(click))
    elif p.get("curve") == "stock_vol":
        val = (click / 80.0) if click <= 80.0 else (1.0 + (click - 80.0) / 40.0)
        h.coef[slot] = val
    else:
        h.coef[slot] = (click / p_max) if p_max > 0.0 else 0.0


@contextmanager
def open_effect(
    slug: str,
    params: Optional[Dict[str, Union[str, int, float]]] = None,
    *,
    effects_dir: Optional[Path] = None,
) -> Iterator[KernelHarness]:
    """Context manager yielding an initialized `KernelHarness` with optional parameter overrides."""
    c_src, manifest = load_effect(slug, effects_dir=effects_dir)
    with KernelHarness(c_src, manifest) as h:
        h.set_bypass_fade(1.0)
        if params:
            for k, v in params.items():
                set_param(h, k, v)
        yield h


def make_sine(freq_hz: float, n_samples: int, amp: float = 0.2, sr: float = SR) -> List[float]:
    w = 2.0 * math.pi * freq_hz / sr
    return [amp * math.sin(w * i) for i in range(n_samples)]


def run_signal(
    h: KernelHarness,
    in_l: List[float],
    in_r: Optional[List[float]] = None,
) -> Tuple[List[float], List[float]]:
    if in_r is None:
        in_r = in_l
    n_blocks = len(in_l) // SH_FRAMES
    out_l: List[float] = []
    out_r: List[float] = []
    for b in range(n_blocks):
        s0 = b * SH_FRAMES
        s1 = s0 + SH_FRAMES
        ol, or_ = h.run_block(in_l[s0:s1], in_r[s0:s1])
        out_l.extend(ol)
        out_r.extend(or_)
    return out_l, out_r


def rms(samples: List[float]) -> float:
    if not samples:
        return 0.0
    return math.sqrt(sum(x * x for x in samples) / len(samples))


def db(val: float, floor_db: float = -120.0) -> float:
    if val <= 1e-12:
        return floor_db
    return 20.0 * math.log10(val)


def measure_tone_gain_db(
    slug: str,
    params: Dict[str, Union[str, int, float]],
    freq_hz: float,
    *,
    amp: float = 0.12,
    warmup_blocks: int = 250,
    measure_blocks: int = 250,
    effects_dir: Optional[Path] = None,
) -> float:
    total = (warmup_blocks + measure_blocks) * SH_FRAMES
    sig = make_sine(freq_hz, total, amp=amp)
    with open_effect(slug, params, effects_dir=effects_dir) as h:
        out_l, _ = run_signal(h, sig, sig)
    tail = measure_blocks * SH_FRAMES
    in_rms = rms(sig[-tail:])
    out_rms = rms(out_l[-tail:])
    return db(out_rms / max(in_rms, 1e-12))


def measure_sweep_click_ratio(
    slug: str,
    param_name: str,
    v_lo: Union[int, float],
    v_hi: Union[int, float],
    *,
    base_params: Optional[Dict[str, Union[str, int, float]]] = None,
    freq_hz: float = 220.0,
    amp: float = 0.25,
    warmup_blocks: int = 200,
    step_blocks: int = 32,
    effects_dir: Optional[Path] = None,
) -> Tuple[float, float]:
    """Step *param_name* between *v_lo* and *v_hi* at block boundaries on a sine wave.

    Returns ``(max_boundary_jump, steady_max_diff)``. Unsmoothed knobs produce sharp
    step discontinuities at block boundaries (ratio >> 2.0), whereas smoothed knobs
    stay close to the steady-state sample-to-sample slope.
    """
    params = dict(base_params or {})
    params[param_name] = v_lo
    total_blocks = warmup_blocks + step_blocks * 4
    sig = make_sine(freq_hz, total_blocks * SH_FRAMES, amp=amp)

    out_l: List[float] = []
    boundary_indices: List[int] = []
    with open_effect(slug, params, effects_dir=effects_dir) as h:
        for b in range(total_blocks):
            if b == warmup_blocks:
                set_param(h, param_name, v_hi)
                boundary_indices.append(b * SH_FRAMES)
            elif b == warmup_blocks + step_blocks:
                set_param(h, param_name, v_lo)
                boundary_indices.append(b * SH_FRAMES)
            elif b == warmup_blocks + step_blocks * 2:
                set_param(h, param_name, v_hi)
                boundary_indices.append(b * SH_FRAMES)
            elif b == warmup_blocks + step_blocks * 3:
                set_param(h, param_name, v_lo)
                boundary_indices.append(b * SH_FRAMES)
            s0 = b * SH_FRAMES
            s1 = s0 + SH_FRAMES
            ol, _ = h.run_block(sig[s0:s1], sig[s0:s1])
            out_l.extend(ol)

    w0 = (warmup_blocks - 50) * SH_FRAMES
    w1 = warmup_blocks * SH_FRAMES
    steady_max_diff = max(abs(out_l[i] - out_l[i - 1]) for i in range(w0 + 1, w1))

    max_jump = 0.0
    for idx in boundary_indices:
        for k in range(idx, min(idx + 4, len(out_l))):
            d = abs(out_l[k] - out_l[k - 1])
            if d > max_jump:
                max_jump = d

    return max_jump, steady_max_diff


def measure_idle_rms(
    slug: str,
    *,
    params: Optional[Dict[str, Union[str, int, float]]] = None,
    warmup_blocks: int = 150,
    measure_blocks: int = 150,
    effects_dir: Optional[Path] = None,
) -> float:
    """Measure output RMS (max of L/R) when fed digital silence."""
    total = (warmup_blocks + measure_blocks) * SH_FRAMES
    zeros = [0.0] * total
    with open_effect(slug, params, effects_dir=effects_dir) as h:
        out_l, out_r = run_signal(h, zeros, zeros)
    tail = measure_blocks * SH_FRAMES
    return max(rms(out_l[-tail:]), rms(out_r[-tail:]))
