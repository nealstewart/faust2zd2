"""Content-addressed Tier-1 DSP Kernel & Verification Cache for faust2zd2 Studio.

Hashes Faust `.dsp` code while ignoring cosmetic `declare` metadata (`name`, `zd2_filename`,
`zd2_id`, `version`, `zd2_display`, `zd2_badge`, `description`, `zd2_dspload`, `author`)
so Stage 1 (WASM preview), Stage 2 (Audio + Aliasing + C674x VLIW Benchmark), and Stage 3
(.ZD2/.ZIC packaging) share one compiled C674x kernel, disassembly, and `dspload` without
redundant Faust or double-`cl6x` passes.
"""

from __future__ import annotations

from collections import OrderedDict
from dataclasses import dataclass, field
import hashlib
from pathlib import Path
import re
import tempfile
import threading
from typing import Any

from .. import aliasing, benchmark, faust_bridge, find_stomphacks_dir, find_ti_cgt_dir
from ..target_resolver import default_effects_dir

ROOT = Path(__file__).resolve().parent.parent.parent
EFFECTS_DIR = default_effects_dir()

_COSMETIC_DECLARE_RE = re.compile(
    r'^\s*declare\s+(?:name|zd2_filename|filename|zd2_id|id|version|zd2_display|zd2_badge|description|zd2_dspload|author)\s+"[^"]*"\s*;\s*$',
    re.MULTILINE,
)

_CACHE_LOCK = threading.Lock()
_CACHE_MAX = 24


def _pedal_lib_digest() -> str:
    for cand in (EFFECTS_DIR / "pedal.lib", ROOT / "faust2zd2" / "lib_c674x" / "pedal.lib"):
        if cand.is_file():
            return hashlib.sha256(cand.read_bytes()).hexdigest()[:16]
    return "no-pedal-lib"


_PEDAL_LIB_HASH = _pedal_lib_digest()


def compute_dsp_body_hash(dsp_code: str) -> str:
    """Hash DSP math & control definitions, ignoring cosmetic `declare` metadata strings."""
    stripped = _COSMETIC_DECLARE_RE.sub("", str(dsp_code or ""))
    # Also strip `zd2_intentional_aliasing` from the kernel hash so toggling it only
    # re-evaluates aliasing thresholds without recompiling C/WASM/C674x objects.
    stripped = re.sub(
        r'^\s*declare\s+zd2_intentional_aliasing\s+"[^"]*"\s*;\s*$',
        "",
        stripped,
        flags=re.MULTILINE,
    )
    normalized = "\n".join(line.rstrip() for line in stripped.splitlines() if line.strip())
    payload = f"v1:{_PEDAL_LIB_HASH}\n{normalized}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()[:20]


@dataclass
class KernelCacheEntry:
    """Cached Tier-1 compilation & verification outputs for a single `dsp_hash`."""

    dsp_hash: str
    faust_out: faust_bridge.FaustCompileOutput
    state_bytes: int
    sdram_bytes: int
    l2_bytes: int
    memory_warnings: list[str] = field(default_factory=list)
    host_tests: dict[str, Any] | None = None
    c674x_benchmark: dict[str, Any] | None = None
    audio_dis_text: str | None = None
    dspload_estimate: float | None = None
    sr_drift_runs: dict[bool, float] = field(default_factory=dict)
    chirp_runs: dict[bool, tuple[float, float, float]] = field(default_factory=dict)


_KERNEL_CACHE: OrderedDict[str, KernelCacheEntry] = OrderedDict()


def get_cached_entry(dsp_hash: str) -> KernelCacheEntry | None:
    with _CACHE_LOCK:
        entry = _KERNEL_CACHE.get(dsp_hash)
        if entry is not None:
            _KERNEL_CACHE.move_to_end(dsp_hash)
        return entry


def get_or_compile_kernel(dsp_code: str, *, name: str = "custom_fx") -> KernelCacheEntry:
    """Return cached `KernelCacheEntry` for `dsp_code`, compiling via Faust once on miss."""
    dsp_hash = compute_dsp_body_hash(dsp_code)
    cached = get_cached_entry(dsp_hash)
    if cached is not None:
        return cached

    stem = re.sub(r"[^A-Za-z0-9_-]+", "_", (name or "custom_fx").strip()).strip("_") or "custom_fx"
    with tempfile.TemporaryDirectory(prefix="zfx_kcache_") as td:
        dsp_path = Path(td) / f"{stem}.dsp"
        dsp_path.write_text(dsp_code, encoding="utf-8")
        faust_out = faust_bridge.compile_dsp_to_kernel(
            dsp_path,
            search_dirs=[Path(td), EFFECTS_DIR],
        )

    mr = faust_out.memory_report
    sdram_bytes = (
        int(getattr(mr, "physical_sdram_bytes", 0) or getattr(mr, "logical_sdram_bytes", 0))
        if mr is not None
        else 0
    )
    if sdram_bytes == 0 and faust_out.kernel_c:
        m_sd = re.search(r"\bsz\s*<\s*(\d+)u\b", faust_out.kernel_c)
        if m_sd:
            sdram_bytes = int(m_sd.group(1))
    l2_bytes = int(getattr(mr, "sample_temp_bytes", 0)) if mr is not None else 0
    mem_warnings = list(getattr(mr, "warnings", [])) if mr is not None else []

    entry = KernelCacheEntry(
        dsp_hash=dsp_hash,
        faust_out=faust_out,
        state_bytes=faust_out.state_bytes,
        sdram_bytes=sdram_bytes,
        l2_bytes=l2_bytes,
        memory_warnings=mem_warnings,
    )

    with _CACHE_LOCK:
        existing = _KERNEL_CACHE.get(dsp_hash)
        if existing is not None:
            _KERNEL_CACHE.move_to_end(dsp_hash)
            return existing
        _KERNEL_CACHE[dsp_hash] = entry
        if len(_KERNEL_CACHE) > _CACHE_MAX:
            _KERNEL_CACHE.popitem(last=False)
    return entry


def inspect_c674x_safe_dsp(dis_text: str, state_bytes: int, sdram_bytes: int) -> dict[str, Any]:
    """Run early C674x assembly SAFE-DSP checks on `.audio.dis` before full `.ZD2` packaging."""
    errors: list[str] = []
    warnings: list[str] = []

    from faust2zd2.postprocess.models import MAX_STATE_BYTES

    if state_bytes > MAX_STATE_BYTES:
        errors.append(f"Instance state ({state_bytes} B) exceeds {MAX_STATE_BYTES} B hardware limit.")
    if sdram_bytes > 529200:
        errors.append(f"SDRAM delay memory ({sdram_bytes:,} B) exceeds 529,200 B hardware limit.")

    has_callp = False
    has_b14 = False
    has_double = False
    b15_ops = 0

    for raw in dis_text.splitlines():
        line = benchmark.clean_dis6x_line(raw)
        if not line or line.startswith(";") or line.startswith(".fphead") or line.endswith(":"):
            continue
        body = re.sub(r"^\|\|\^?\s*", "", line)
        if re.search(r"\bCALLP?\b", body):
            has_callp = True
        if re.search(r"\bB14\b", body):
            has_b14 = True
        if re.search(r"\b(?:MPYDP|ADDDP|SUBDP|SPDP|DPSP|MPYSPDP)\b", body):
            has_double = True
        if "B15" in body and ("LD" in body or "ST" in body):
            b15_ops += 1

    if has_callp:
        errors.append("External function call (CALL/CALLP) detected in audio kernel (must be call-free).")
    if has_b14:
        errors.append("Static data pointer (B14) referenced or spilled (exceeded 31 C674x registers or static global).")
    if has_double:
        errors.append("64-bit double-precision instruction emitted (all DSP literals/math must stay float32).")
    notes: list[str] = []
    if b15_ops > 0:
        notes.append(f"Uses stack frame ({b15_ops} B15 load/store ops; included in cycle estimate).")

    return {
        "passed": len(errors) == 0,
        "status": "fail" if errors else ("warn" if warnings else "pass"),
        "stack_ops": b15_ops,
        "registers_only": b15_ops == 0 and not errors,
        "errors": errors,
        "warnings": warnings,
        "notes": notes,
    }


def get_or_run_c674x_benchmark(
    entry: KernelCacheEntry,
    manifest: dict[str, Any],
    *,
    stomphacks_dir: Path | None = None,
) -> dict[str, Any]:
    """Compile `entry.faust_out.kernel_c` once with TI `cl6x` + `dis6x` and compute VLIW metrics."""
    if entry.c674x_benchmark is not None:
        return entry.c674x_benchmark

    try:
        sh_dir = stomphacks_dir or find_stomphacks_dir()
    except Exception:
        return {"available": False, "reason": "stomphacks checkout not found."}

    ti_cgt = find_ti_cgt_dir(sh_dir)
    if ti_cgt is None:
        return {"available": False, "reason": "TI C6000 CGT 8.5.0 LTS is not installed."}

    eff_name = manifest.get("name") or "CustomFX"
    # Rewrite kernel entry symbol to match `manifest["name"]` if `declare name` changed
    sym = re.sub(r"[^A-Za-z0-9]", "", eff_name) or "CustomFX"
    kernel_c = re.sub(r"\bFx_SFX_[A-Za-z0-9_]+\s*\(", f"Fx_SFX_{sym}(", entry.faust_out.kernel_c, count=1)
    bench_manifest = dict(manifest)
    bench_manifest["name"] = sym

    try:
        with tempfile.TemporaryDirectory(prefix="zfx_c6x_") as td:
            td_path = Path(td)
            c_path = td_path / f"{sym}.c"
            c_path.write_text(kernel_c, encoding="utf-8")
            dis_path = benchmark.compile_c_to_dis(c_path, bench_manifest, sh_dir, td_path)
            dis_text = dis_path.read_text(encoding="utf-8", errors="replace")
            metrics = benchmark.analyze_dis_file(dis_path, eff_name=sym, strict=False)
    except (PermissionError, FileNotFoundError) as exc:
        return {"available": False, "reason": f"TI C6000 CGT binary inaccessible ({exc})."}

    safe_dsp = inspect_c674x_safe_dsp(dis_text, entry.state_bytes, entry.sdram_bytes)
    pct = metrics.dspload_pct
    budget_status = "fail" if (not safe_dsp["passed"] or pct > 95.0) else ("warn" if (pct > 60.0 or safe_dsp["warnings"]) else "pass")

    payload = {
        "available": True,
        "status": budget_status,
        "passed": safe_dsp["passed"] and pct <= 100.0,
        "loop_type": metrics.loop_type,
        "is_pipelined": bool(re.match(r"^(?:SW-Pipelined|SPLOOP)", metrics.loop_type, re.IGNORECASE)),
        "trip_count": metrics.trip_count,
        "prologue_cyc": metrics.prologue_cyc,
        "iter_cyc": metrics.iter_cyc,
        "epilogue_cyc": metrics.epilogue_cyc,
        "vliw_cycles": metrics.vliw_cycles,
        "loop_insts": metrics.loop_insts,
        "loop_spills_per_iter": metrics.loop_spills_per_iter,
        "total_spills_per_block": metrics.total_spills_per_block,
        "sdram_stall_cycles": metrics.sdram_stall_cycles,
        "l1d_l2_stall_cycles": metrics.l1d_l2_stall_cycles,
        "total_estimated_cycles": metrics.total_estimated_cycles,
        "dspload": round(metrics.dspload_estimate, 2),
        "dspload_pct": round(metrics.dspload_pct, 1),
        "uses_sdram": metrics.uses_sdram,
        "safe_dsp": safe_dsp,
        "audio_dis_text": dis_text,
    }
    entry.c674x_benchmark = payload
    entry.audio_dis_text = dis_text
    entry.dspload_estimate = round(metrics.dspload_estimate, 2)
    return payload


def get_or_run_aliasing(
    entry: KernelCacheEntry,
    dsp_code: str,
    *,
    name: str = "draft",
    heavy: bool = False,
) -> dict[str, Any]:
    """Run (or reuse cached measurements for) 1x/2x time-constant drift and 1x/8x chirp aliasing."""
    is_intent = aliasing.has_intentional_aliasing_decl(dsp_code)
    max_sr_drift = -20.0
    fn = None

    def _ensure_fn():
        nonlocal fn
        if fn is None:
            fn = aliasing.compile_dsp_aliasing_runner(dsp_code, name=name)
        return fn

    if False not in entry.sr_drift_runs:
        entry.sr_drift_runs[False] = aliasing.measure_sr_drift_db(_ensure_fn(), heavy=False)
    if heavy and True not in entry.sr_drift_runs:
        entry.sr_drift_runs[True] = aliasing.measure_sr_drift_db(_ensure_fn(), heavy=True)

    d0 = entry.sr_drift_runs[False]
    d_hvy = entry.sr_drift_runs.get(True) if heavy else None
    worst_drift = max(d0, d_hvy) if d_hvy is not None else d0

    c0: tuple[float, float, float] | None = None
    c_hvy: tuple[float, float, float] | None = None
    if is_intent or worst_drift <= max_sr_drift:
        if False not in entry.chirp_runs:
            entry.chirp_runs[False] = aliasing.measure_chirp_aliasing(_ensure_fn(), heavy=False)
        if heavy and True not in entry.chirp_runs:
            entry.chirp_runs[True] = aliasing.measure_chirp_aliasing(_ensure_fn(), heavy=True)
        c0 = entry.chirp_runs[False]
        c_hvy = entry.chirp_runs.get(True) if heavy else None

    rep = aliasing.evaluate_aliasing_report(
        name=name,
        sr_drift_db=d0,
        chirp_default=c0,
        heavy_sr_drift_db=d_hvy,
        chirp_heavy=c_hvy,
        is_intentional=is_intent,
        max_sr_drift=max_sr_drift,
    )
    out = rep.to_dict()
    out["available"] = True
    return out
