"""Fast kernel-exact WASM preview compiler, host DSP test suite, and unified Stage-2 verifier."""

from __future__ import annotations

import base64
from collections import OrderedDict
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any, Iterator

from .. import benchmark, faust_bridge
from ..input_loader import _deep_merge_manifest
from ..postprocess import build_manifest_dict, parse_faust_dsp_metadata
from ..target_resolver import default_effects_dir
from . import kernel_cache

ROOT = Path(__file__).resolve().parent.parent.parent
EFFECTS_DIR = default_effects_dir()
ZIG_CACHE_DIR = ROOT / ".zig-cache"

_CACHE_LOCK = threading.Lock()
_WASM_CACHE: OrderedDict[str, dict[str, Any]] = OrderedDict()
_WASM_CACHE_MAX = 32

_BUILD_WASM_MOD: Any = None


def _get_build_wasm_mod() -> Any:
    global _BUILD_WASM_MOD
    if _BUILD_WASM_MOD is None:
        mod_path = ROOT / "web" / "build_wasm.py"
        spec = importlib.util.spec_from_file_location("zoom_web_build_wasm", str(mod_path))
        if spec is None or spec.loader is None:
            raise RuntimeError(f"Cannot load {mod_path}")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        _BUILD_WASM_MOD = mod
    return _BUILD_WASM_MOD


def _zig_env() -> dict[str, str]:
    env = dict(os.environ)
    cache_str = str(ZIG_CACHE_DIR)
    env.setdefault("ZIG_GLOBAL_CACHE_DIR", cache_str)
    env.setdefault("ZIG_LOCAL_CACHE_DIR", cache_str)
    ZIG_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    return env


def parse_dsp_error(exc: Exception, stage: str) -> dict[str, Any]:
    """Extract structured {stage, message, line, column, suggestion} from an exception."""
    raw = str(exc).strip()
    line: int | None = None
    col: int | None = None
    suggestion: str | None = None

    m_faust = re.search(r"\.dsp\s*:\s*(\d+)\s*:\s*(?:(\d+)\s*:\s*)?(?:ERROR|WARNING)\s*:\s*(.*)", raw, re.IGNORECASE)
    if m_faust:
        line = int(m_faust.group(1))
        if m_faust.group(2):
            col = int(m_faust.group(2))
    else:
        m_generic = re.search(r":(\d+):(\d+):\s*(?:error|warning)?:?\s*(.*)", raw, re.IGNORECASE)
        if m_generic:
            line = int(m_generic.group(1))
            col = int(m_generic.group(2))

    m_alt = re.search(r"Alternative:\s*([^\n]+)", raw)
    if m_alt:
        suggestion = m_alt.group(1).strip()
    elif "power of two" in raw.lower():
        suggestion = "Replace the delay max size with the next power of two (e.g. 1024, 2048, 4096, 8192, 16384, 32768)."

    return {
        "ok": False,
        "stage": stage,
        "message": raw,
        "line": line,
        "column": col,
        "suggestion": suggestion,
    }


def _merge_manifest(
    entry: kernel_cache.KernelCacheEntry,
    dsp_code: str,
    manifest_override: dict[str, Any] | None,
    name: str,
) -> tuple[dict[str, Any], str]:
    """Re-derive `manifest` from fresh `declare` headers in `dsp_code` + `manifest_override`."""
    meta, _ = parse_faust_dsp_metadata(dsp_code)
    k_fname = entry.faust_out.manifest.get("kernel", f"{name or 'custom_fx'}.c")
    manifest = build_manifest_dict(meta, entry.faust_out.params, k_fname, entry.state_bytes)
    if manifest_override:
        clean_ov = dict(manifest_override)
        if isinstance(clean_ov.get("id"), str) and clean_ov["id"].lower().startswith("0x"):
            clean_ov["id"] = clean_ov["id"][2:]
        manifest = _deep_merge_manifest(manifest, clean_ov)

    manifest.setdefault("name", name or "CustomFX")
    sym = re.sub(r"[^A-Za-z0-9]", "", manifest["name"]) or "CustomFX"
    kernel_c = re.sub(r"\bFx_SFX_[A-Za-z0-9_]+\s*\(", f"Fx_SFX_{sym}(", entry.faust_out.kernel_c, count=1)
    return manifest, kernel_c


def compile_preview_wasm(
    dsp_code: str,
    *,
    manifest_override: dict[str, Any] | None = None,
    name: str = "custom_fx",
) -> dict[str, Any]:
    """
    Compile Faust DSP through the real C674x postprocessor (`KernelCache`) and Zig
    wasm32-freestanding so Studio previews the exact Zoom MS Plus C kernel in 16-sample blocks.
    """
    t0 = time.perf_counter()

    try:
        entry = kernel_cache.get_or_compile_kernel(dsp_code, name=name)
        manifest, kernel_src = _merge_manifest(entry, dsp_code, manifest_override, name)
    except Exception as exc:
        stage = (
            "allowlist"
            if "Disallowed" in str(exc) or "Unsupported" in str(exc) or "power-of-two" in str(exc)
            else "faust_codegen"
        )
        return parse_dsp_error(exc, stage)

    cache_key = f"{entry.dsp_hash}:{json.dumps(manifest.get('params', []), sort_keys=True)}"
    with _CACHE_LOCK:
        cached = _WASM_CACHE.get(cache_key)
        if cached is not None:
            _WASM_CACHE.move_to_end(cache_key)
            out = dict(cached)
            out["cached"] = True
            out["manifest"] = manifest
            out["kernel_c"] = kernel_src
            out["audio_dis_text"] = entry.audio_dis_text or ""
            out["compile_ms"] = round((time.perf_counter() - t0) * 1000.0, 1)
            return out

    try:
        bw = _get_build_wasm_mod()
        zig_exe = bw.find_zig_exe()
        sym = re.sub(r"[^A-Za-z0-9]", "", manifest["name"]) or "CustomFX"
        fn_name = f"Fx_SFX_{sym}"
        sh_params_h, enriched_params = bw.synthesize_sh_params_h(manifest)
        needs_sdram = ("instance[3]" in kernel_src) or ("dd[0]" in kernel_src)

        patched_src = kernel_src.replace('#include "sh_params.h"', sh_params_h)
        patched_src += bw.make_wasm_shim(fn_name, enriched_params, needs_sdram)

        zig_real = zig_exe.resolve()
        zig_inc_candidates = [
            zig_real.parent / "lib" / "include",
            zig_real.parent / "lib" / "zig" / "include",
            zig_real.parent.parent / "lib" / "zig" / "include",
            zig_exe.parent.parent / "lib" / "zig" / "include",
        ]
        zig_inc = next((p for p in zig_inc_candidates if p.is_dir()), None)

        env = _zig_env()
        with tempfile.TemporaryDirectory(prefix="zfx_wasm_") as td:
            c_file = Path(td) / "kernel.c"
            obj_file = Path(td) / "kernel.o"
            wasm_file = Path(td) / "kernel.wasm"
            c_file.write_text(patched_src, encoding="utf-8")

            cmd_cc = [
                str(zig_exe),
                "clang",
                "-target",
                "wasm32-freestanding",
                "-ffreestanding",
                "-fno-builtin",
                "-O2",
                "-c",
                "-Wno-unused-value",
                "-Wno-parentheses-equality",
                "-Wno-unused-variable",
            ]
            if zig_inc is not None:
                cmd_cc.extend(["-isystem", str(zig_inc)])
            cmd_cc.extend([str(c_file), "-o", str(obj_file)])

            res_cc = subprocess.run(cmd_cc, capture_output=True, text=True, env=env)
            if res_cc.returncode != 0:
                raise RuntimeError(f"zig clang wasm32 failed:\n{res_cc.stderr}\n{res_cc.stdout}")

            cmd_ld = [
                str(zig_exe),
                "wasm-ld",
                "--no-entry",
                "--export-dynamic",
                "--strip-all",
                str(obj_file),
                "-o",
                str(wasm_file),
            ]
            res_ld = subprocess.run(cmd_ld, capture_output=True, text=True, env=env)
            if res_ld.returncode != 0:
                raise RuntimeError(f"zig wasm-ld failed:\n{res_ld.stderr}\n{res_ld.stdout}")

            wasm_bytes = wasm_file.read_bytes()
    except Exception as exc:
        return parse_dsp_error(exc, "wasm_compile")

    compile_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    mem_rep = {
        "state_bytes": entry.state_bytes,
        "sdram_bytes": entry.sdram_bytes,
        "l2_bytes": entry.l2_bytes,
        "warnings": list(entry.memory_warnings),
    }

    result = {
        "ok": True,
        "cached": False,
        "dsp_hash": entry.dsp_hash,
        "compile_ms": compile_ms,
        "wasm_base64": base64.b64encode(wasm_bytes).decode("ascii"),
        "wasm_size_bytes": len(wasm_bytes),
        "manifest": manifest,
        "params": enriched_params,
        "state_bytes": entry.state_bytes,
        "sdram_bytes": entry.sdram_bytes,
        "needs_sdram": needs_sdram,
        "mode_used": entry.faust_out.mode_used,
        "kernel_c": kernel_src,
        "audio_dis_text": entry.audio_dis_text or "",
        "memory_report": mem_rep,
        "warnings": [],
    }

    with _CACHE_LOCK:
        _WASM_CACHE[cache_key] = dict(result)
        if len(_WASM_CACHE) > _WASM_CACHE_MAX:
            _WASM_CACHE.popitem(last=False)

    return result


def _run_host_checks_on_entry(
    entry: kernel_cache.KernelCacheEntry,
    manifest: dict[str, Any],
    kernel_src: str,
) -> dict[str, Any]:
    """Execute host native checks (Silence, `benchmark.try_gain_staging`, Audibility, Param Sweep)."""
    if entry.host_tests is not None:
        return entry.host_tests

    t0 = time.perf_counter()
    os.environ.setdefault("ZIG_GLOBAL_CACHE_DIR", str(ZIG_CACHE_DIR))
    os.environ.setdefault("ZIG_LOCAL_CACHE_DIR", str(ZIG_CACHE_DIR))
    ZIG_CACHE_DIR.mkdir(parents=True, exist_ok=True)

    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))

    try:
        from tests.c_harness import KernelHarness, SH_FRAMES, SH_STATE_GUARD
    except Exception as exc:
        return parse_dsp_error(exc, "harness_import")

    checks: list[dict[str, Any]] = []
    gain_staging: dict[str, Any] = {}

    try:
        # 1. Unified Guitar-Bus Gain Staging via benchmark.try_gain_staging (single source of truth)
        with tempfile.TemporaryDirectory(prefix="zfx_gs_") as td:
            c_path = Path(td) / "kernel.c"
            c_path.write_text(kernel_src, encoding="utf-8")
            gs = benchmark.try_gain_staging(c_path, manifest)

        with KernelHarness(kernel_src, manifest) as h:
            # --- Check 1: Silence Stability ---
            sil_non_finite = 0
            sil_peak = 0.0
            sil_sum_l = 0.0
            sil_sum_r = 0.0
            sil_blocks = 120
            zeros = [0.0] * SH_FRAMES
            h.reset()
            h.set_bypass_fade(1.0)
            for _ in range(sil_blocks):
                ol, or_ = h.run_block(zeros, zeros)
                for vl, vr in zip(ol, or_):
                    if not (math.isfinite(vl) and math.isfinite(vr)):
                        sil_non_finite += 1
                    else:
                        sil_peak = max(sil_peak, abs(vl), abs(vr))
                        sil_sum_l += vl
                        sil_sum_r += vr
            sil_n = sil_blocks * SH_FRAMES
            sil_dc = max(abs(sil_sum_l / sil_n), abs(sil_sum_r / sil_n))
            sil_status = "fail" if sil_non_finite > 0 else ("warn" if sil_peak > 1e-2 or sil_dc > 5e-3 else "pass")
            checks.append(
                {
                    "id": "silence_stability",
                    "name": "Silence Stability",
                    "status": sil_status,
                    "detail": (
                        f"non_finite={sil_non_finite}, peak={sil_peak:.5f}, dc={sil_dc:.5f}"
                        if sil_status != "pass"
                        else f"Clean silence (peak={sil_peak:.6f}, dc={sil_dc:.6f})"
                    ),
                }
            )

            # --- Check 2: Gain Staging & Headroom (from benchmark.try_gain_staging) ---
            if gs is not None:
                gain_staging = gs.to_dict()
                if gs.clamp_hits > 0:
                    gs_status = "fail"
                    gs_detail = f"clamp/NaN hits={gs.clamp_hits}, peak={gs.peak_out:.3f}"
                elif gs.status != "OK":
                    gs_status = "warn"
                    notes_s = ", ".join(gs.notes) if gs.notes else gs.status
                    gs_detail = (
                        f"gain={gs.gain_db:+.1f} dB, peak={gs.peak_out:.2f} (hot={gs.hot_peak_out:.2f}), "
                        f"clip={gs.dac_clip_pct:.1f}% [{notes_s}]"
                    )
                else:
                    gs_status = "pass"
                    gs_detail = (
                        f"gain={gs.gain_db:+.1f} dB, peak={gs.peak_out:.2f} ({gs.peak_out_dbfs:.1f} dBFS), "
                        f"hot={gs.hot_peak_out:.2f}, bypass={gs.bypass_gain_db:+.2f} dB"
                    )
            else:
                gs_status = "fail"
                gs_detail = "Gain-staging probe failed to compile or execute."
            checks.append(
                {
                    "id": "gain_staging",
                    "name": "Gain Staging & Headroom",
                    "status": gs_status,
                    "detail": gs_detail,
                }
            )

            # --- Check 3: Signal Processing & Audibility + Check 4: Parameter Sweep ---
            is_unlatch = any(
                (p.get("footswitch_toggle") or p.get("footswitchToggle")) and p.get("default", 0) == 1
                for p in manifest.get("params", [])
            )
            n_blocks = 240
            sr = 44100.0
            in_l: list[float] = []
            in_r: list[float] = []
            for i in range(n_blocks * SH_FRAMES):
                t = i / sr
                sl = 0.22 * math.sin(2.0 * math.pi * 220.0 * t) + 0.14 * math.sin(2.0 * math.pi * 329.63 * t)
                sr_s = 0.22 * math.sin(2.0 * math.pi * 220.0 * t + 0.25) + 0.14 * math.sin(2.0 * math.pi * 329.63 * t + 0.1)
                in_l.append(sl)
                in_r.append(sr_s)

            h.reset()
            out_l: list[float] = []
            out_r: list[float] = []
            split_blk = n_blocks // 3
            for b in range(n_blocks):
                h.set_bypass_fade(0.0 if (is_unlatch and b < split_blk) else 1.0)
                s0 = b * SH_FRAMES
                ol, or_ = h.run_block(in_l[s0 : s0 + SH_FRAMES], in_r[s0 : s0 + SH_FRAMES])
                out_l.extend(ol)
                out_r.extend(or_)

            tail = min(2048, len(out_l))
            ol_t, or_t = out_l[-tail:], out_r[-tail:]
            il_t, ir_t = in_l[-tail:], in_r[-tail:]
            rms_out = math.sqrt(sum(x * x + y * y for x, y in zip(ol_t, or_t)) / (2.0 * tail))
            diff_rms = math.sqrt(
                sum((ol - il) ** 2 + (or_ - ir) ** 2 for ol, or_, il, ir in zip(ol_t, or_t, il_t, ir_t))
                / (2.0 * tail)
            )
            if rms_out < 1e-4:
                dw_status = "fail"
                dw_detail = f"Output is silent (rms={rms_out:.6f}). Check routing or default parameter values."
            elif diff_rms < 1e-5:
                dw_status = "warn"
                dw_detail = f"Output matches dry input at default settings (diff_rms={diff_rms:.6f})."
            else:
                dw_status = "pass"
                dw_detail = f"Effect alters signal cleanly (rms_out={rms_out:.4f}, diff_rms={diff_rms:.4f})"
            checks.append(
                {
                    "id": "dry_wet_delta",
                    "name": "Signal Processing & Audibility",
                    "status": dw_status,
                    "detail": dw_detail,
                }
            )

            # --- Check 4: Parameter Sweep Fuzz & Guard Word Integrity ---
            h.reset()
            h.set_bypass_fade(1.0)
            fuzz_non_finite = 0
            fuzz_max_peak = 0.0
            param_list = list(h.param_slots.items())
            test_vals = [0.0, 0.25, 0.5, 0.75, 1.0, 0.0, 1.0]
            blk_idx = 0
            for _pname, slot in param_list:
                for v in test_vals:
                    h.coef[slot] = v
                    for _ in range(8):
                        s0 = (blk_idx % n_blocks) * SH_FRAMES
                        ol, or_ = h.run_block(in_l[s0 : s0 + SH_FRAMES], in_r[s0 : s0 + SH_FRAMES])
                        blk_idx += 1
                        for vl, vr in zip(ol, or_):
                            if not (math.isfinite(vl) and math.isfinite(vr)):
                                fuzz_non_finite += 1
                            else:
                                fuzz_max_peak = max(fuzz_max_peak, abs(vl), abs(vr))
            for corner in (0.0, 1.0):
                for _pname, slot in param_list:
                    h.coef[slot] = corner
                for _ in range(16):
                    s0 = (blk_idx % n_blocks) * SH_FRAMES
                    ol, or_ = h.run_block(in_l[s0 : s0 + SH_FRAMES], in_r[s0 : s0 + SH_FRAMES])
                    blk_idx += 1
                    for vl, vr in zip(ol, or_):
                        if not (math.isfinite(vl) and math.isfinite(vr)):
                            fuzz_non_finite += 1
                        else:
                            fuzz_max_peak = max(fuzz_max_peak, abs(vl), abs(vr))

            guard_ok = int(h.state_words[h.guard_word]) == SH_STATE_GUARD
            if not guard_ok:
                fuzz_status = "fail"
                fuzz_detail = (
                    f"SH_STATE_GUARD corrupted (expected 0x{SH_STATE_GUARD:08X}, "
                    f"got 0x{int(h.state_words[h.guard_word]):08X}) — state buffer overrun!"
                )
            elif fuzz_non_finite > 0 or fuzz_max_peak > 8.0:
                fuzz_status = "fail"
                fuzz_detail = f"Parameter sweep unstable: non_finite={fuzz_non_finite}, max_peak={fuzz_max_peak:.3f}"
            else:
                fuzz_status = "pass"
                fuzz_detail = f"Tested {len(param_list)} param(s) across full range + corners (max_peak={fuzz_max_peak:.3f}, guard OK)"
            checks.append(
                {
                    "id": "param_fuzz",
                    "name": "Parameter Sweep & Memory Guard",
                    "status": fuzz_status,
                    "detail": fuzz_detail,
                }
            )
    except Exception as exc:
        return parse_dsp_error(exc, "native_test")

    has_fail = any(c["status"] == "fail" for c in checks)
    has_warn = any(c["status"] == "warn" for c in checks)
    summary = "FAIL" if has_fail else ("PASS (with warnings)" if has_warn else "PASS")
    duration_ms = round((time.perf_counter() - t0) * 1000.0, 1)

    res = {
        "ok": True,
        "passed": not has_fail,
        "status": "fail" if has_fail else ("warn" if has_warn else "pass"),
        "summary": summary,
        "checks": checks,
        "gain_staging": gain_staging,
        "state_bytes": entry.state_bytes,
        "sdram_bytes": entry.sdram_bytes,
        "duration_ms": duration_ms,
    }
    entry.host_tests = res
    return res


def run_kernel_test_suite(
    dsp_code: str,
    *,
    manifest_override: dict[str, Any] | None = None,
    name: str = "custom_fx",
) -> dict[str, Any]:
    """Backwards-compatible host test suite entrypoint (`/api/debug/test`)."""
    try:
        entry = kernel_cache.get_or_compile_kernel(dsp_code, name=name)
        manifest, kernel_src = _merge_manifest(entry, dsp_code, manifest_override, name)
    except Exception as exc:
        stage = "allowlist" if "Disallowed" in str(exc) or "Unsupported" in str(exc) else "faust_codegen"
        return parse_dsp_error(exc, stage)
    return _run_host_checks_on_entry(entry, manifest, kernel_src)


def iter_verification_events(
    dsp_code: str,
    *,
    manifest_override: dict[str, Any] | None = None,
    name: str = "custom_fx",
    include_heavy_aliasing: bool = False,
    stomphacks_dir: Path | None = None,
) -> Iterator[dict[str, Any]]:
    """
    Stream unified Stage-2 verification sub-stages:
      1. `kernel`    — Faust + C674x postprocess (`state_bytes`, `sdram_bytes`, `kernel_c`)
      2. `audio`     — Host audio checks & unified `benchmark.try_gain_staging`
      3. `benchmark` — TI `cl6x` + `dis6x` VLIW cycles, `% DSP` budget, `SAFE-DSP`, `audio_dis_text`
      4. `aliasing`  — Multi-rate 1x/2x `SR_DRIFT` and 1x/8x oversampled chirp aliasing
      5. `complete`  — Combined verification summary
    """
    t0 = time.perf_counter()

    try:
        entry = kernel_cache.get_or_compile_kernel(dsp_code, name=name)
        manifest, kernel_src = _merge_manifest(entry, dsp_code, manifest_override, name)
    except Exception as exc:
        stage = "allowlist" if "Disallowed" in str(exc) or "Unsupported" in str(exc) else "faust_codegen"
        err = parse_dsp_error(exc, stage)
        yield {"type": "error", **err}
        return

    yield {
        "type": "kernel",
        "dsp_hash": entry.dsp_hash,
        "state_bytes": entry.state_bytes,
        "sdram_bytes": entry.sdram_bytes,
        "l2_bytes": entry.l2_bytes,
        "memory_warnings": list(entry.memory_warnings),
        "kernel_c": kernel_src,
        "manifest": manifest,
    }

    audio_res = _run_host_checks_on_entry(entry, manifest, kernel_src)
    yield {"type": "audio", "audio": audio_res}

    try:
        bench_res = kernel_cache.get_or_run_c674x_benchmark(
            entry,
            manifest,
            stomphacks_dir=stomphacks_dir,
        )
    except Exception as exc:
        bench_res = {"available": True, "passed": False, "status": "fail", "error": str(exc)}
    yield {"type": "benchmark", "benchmark": bench_res}

    try:
        alias_res = kernel_cache.get_or_run_aliasing(
            entry,
            dsp_code,
            name=manifest.get("name") or name,
            heavy=include_heavy_aliasing,
        )
    except Exception as exc:
        alias_res = {"available": False, "reason": str(exc)}
    yield {"type": "aliasing", "aliasing": alias_res}

    try:
        from ..postprocess.sr_taint import analyze_dsp_sr_taint

        sr_rep = analyze_dsp_sr_taint(dsp_code, name=manifest.get("name") or name)
        sr_taint_res: dict[str, Any] = {"available": True, **sr_rep.to_dict()}
    except Exception as exc:
        sr_taint_res = {"available": False, "reason": str(exc)}
    yield {"type": "sr_taint", "sr_taint": sr_taint_res}

    # Aggregate overall status
    sub_statuses = [audio_res.get("status", "fail") if audio_res.get("ok") else "fail"]
    if bench_res.get("available"):
        sub_statuses.append(bench_res.get("status", "fail"))
    if alias_res.get("available"):
        sub_statuses.append(alias_res.get("status", "fail"))
    if sr_taint_res.get("available") and not sr_taint_res.get("passed", True):
        sub_statuses.append("warn")

    overall = "fail" if "fail" in sub_statuses else ("warn" if "warn" in sub_statuses else "pass")
    duration_ms = round((time.perf_counter() - t0) * 1000.0, 1)

    yield {
        "type": "complete",
        "ok": True,
        "dsp_hash": entry.dsp_hash,
        "passed": overall != "fail",
        "status": overall,
        "duration_ms": duration_ms,
        "state_bytes": entry.state_bytes,
        "sdram_bytes": entry.sdram_bytes,
        "audio": audio_res,
        "benchmark": bench_res,
        "aliasing": alias_res,
        "sr_taint": sr_taint_res,
        "kernel_c": kernel_src,
        "audio_dis_text": entry.audio_dis_text or "",
        "manifest": manifest,
    }


def run_verification_suite(
    dsp_code: str,
    *,
    manifest_override: dict[str, Any] | None = None,
    name: str = "custom_fx",
    include_heavy_aliasing: bool = False,
    stomphacks_dir: Path | None = None,
) -> dict[str, Any]:
    """Run all Stage-2 verification engines and return the final combined JSON payload."""
    last: dict[str, Any] = {"ok": False, "stage": "verify", "message": "Verification produced no result."}
    for ev in iter_verification_events(
        dsp_code,
        manifest_override=manifest_override,
        name=name,
        include_heavy_aliasing=include_heavy_aliasing,
        stomphacks_dir=stomphacks_dir,
    ):
        if ev.get("type") == "error":
            out = dict(ev)
            out.pop("type", None)
            return out
        if ev.get("type") == "complete":
            out = dict(ev)
            out.pop("type", None)
            last = out
    return last
