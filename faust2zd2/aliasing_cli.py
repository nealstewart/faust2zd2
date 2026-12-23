#!/usr/bin/env python3
"""tools/check_aliasing.py — Thin CLI wrapper around `faust2zd2.aliasing`."""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

_CACHE_BASE = ROOT if (ROOT / "pyproject.toml").is_file() else Path.cwd()
os.environ.setdefault("ZIG_GLOBAL_CACHE_DIR", str(_CACHE_BASE / ".zig-cache"))
os.environ.setdefault("ZIG_LOCAL_CACHE_DIR", str(_CACHE_BASE / ".zig-cache"))

from faust2zd2.target_resolver import default_effects_dir  # noqa: E402
from faust2zd2.aliasing import (  # noqa: E402
    AMP,
    CHIRP_SAMPLES,
    DRIFT_SAMPLES,
    DRIVE_KNOB_NAMES,
    FIR_HALF_BASE,
    FS,
    FS_INT,
    F_END,
    F_START,
    HOP,
    N_FFT,
    WARMUP_SAMPLES,
    AliasingReport,
    analyze_1x_vs_8x,
    check_dsp_aliasing,
    compile_dsp_aliasing_runner,
    compile_slug_aliasing_runner,
    has_intentional_aliasing_decl,
    measure_effect,
    measure_sr_drift_db,
)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="1x-vs-8x oversampled-reference aliasing & SR-drift checker")
    ap.add_argument("slugs", nargs="*", help="Effect slugs to test (default: all Faust effects)")
    ap.add_argument("--heavy", action="store_true", help="Also run with primary drive knob at 85%%")
    ap.add_argument(
        "--intentional",
        action="store_true",
        help="Treat all tested effects as intentional-aliasing (overrides .dsp declaration)",
    )
    ap.add_argument("--threshold", type=float, default=-40.0, help="Max mean alias/sig dB for clean effects (default: -40)")
    ap.add_argument(
        "--min-intentional-alias",
        type=float,
        default=-40.0,
        help="Min mean alias/sig dB required for intentional-aliasing effects (default: -40)",
    )
    ap.add_argument("--max-sr-drift", type=float, default=-20.0, help="Max 1x-vs-2x SR drift in dB (default: -20)")
    ap.add_argument("--no-sr-drift", action="store_true", help="Report SR_DRIFT without failing exit status")
    ap.add_argument(
        "--sr-drift-only",
        action="store_true",
        help="Run only the fast 1x-vs-2x multi-band stereo SR-drift check (skip 8x chirp aliasing)",
    )
    args = ap.parse_args(argv)

    slugs = args.slugs or sorted(
        d.name
        for d in default_effects_dir().iterdir()
        if d.is_dir() and (d / f"{d.name}.dsp").is_file()
    )

    if args.sr_drift_only:
        hdr = f"{'Effect':<14s} | {'1x/2x Drift':>11s} | Status"
        print(hdr)
        print("-" * len(hdr))
        drift_failures: list[str] = []
        for slug in slugs:
            eff_dir = default_effects_dir() / slug
            dsp_path = eff_dir / f"{slug}.dsp"
            dsp_src = dsp_path.read_text("utf-8")
            helper_h = (eff_dir / "helpers.h").read_text("utf-8") if (eff_dir / "helpers.h").is_file() else ""
            is_intent = True if args.intentional else has_intentional_aliasing_decl(dsp_src)
            fn = compile_dsp_aliasing_runner(
                dsp_src,
                name=slug,
                search_dirs=[eff_dir, eff_dir.parent],
                helper_h=helper_h,
            )
            d0 = measure_sr_drift_db(fn, heavy=False)
            d_hvy = measure_sr_drift_db(fn, heavy=True) if args.heavy else None
            worst = max(d0, d_hvy) if d_hvy is not None else d0
            if not is_intent and worst > args.max_sr_drift:
                if not args.no_sr_drift:
                    drift_failures.append(slug)
                st = "SR_DRIFT"
            elif is_intent:
                st = "INTENT"
            else:
                st = "PASS"
            print(f"{slug:<14s} | {worst:+8.1f} dB | {st}", flush=True)
        if drift_failures:
            print(
                f"\nFAIL (SR_DRIFT): {', '.join(drift_failures)} exceeded {args.max_sr_drift:.1f} dB 1x-vs-2x drift."
            )
            return 1
        print(f"\nPASS: all clean effects <= {args.max_sr_drift:.1f} dB 1x-vs-2x SR drift.")
        return 0

    hdr = f"{'Effect':<11s} | {'1x/2x Drift':>11s} | {'Mean (1x-8x)':>12s} | {'Peak (1x-8x)':>17s}"
    if args.heavy:
        hdr += f" | {'Mean (85%)':>10s} | {'Peak (85%)':>17s}"
    hdr += " | Status"
    print(hdr)
    print("-" * len(hdr))

    alias_failures: list[str] = []
    too_clean_failures: list[str] = []
    drift_failures: list[str] = []

    for slug in slugs:
        eff_dir = default_effects_dir() / slug
        dsp_path = eff_dir / f"{slug}.dsp"
        dsp_src = dsp_path.read_text("utf-8")
        helper_h = (eff_dir / "helpers.h").read_text("utf-8") if (eff_dir / "helpers.h").is_file() else ""
        rep = check_dsp_aliasing(
            dsp_src,
            name=slug,
            search_dirs=[eff_dir, eff_dir.parent],
            helper_h=helper_h,
            heavy=args.heavy,
            intentional=True if args.intentional else None,
            threshold=args.threshold,
            min_intentional_alias=args.min_intentional_alias,
            max_sr_drift=args.max_sr_drift,
            no_sr_drift=args.no_sr_drift,
        )

        if "SR_DRIFT" in rep.statuses and not args.no_sr_drift:
            drift_failures.append(slug)
        if "ALIAS" in rep.statuses or "WARN" in rep.statuses:
            alias_failures.append(slug)
        if "TOO_CLEAN" in rep.statuses:
            too_clean_failures.append(slug)

        if not rep.aliasing_computed or rep.mean_alias_db is None or rep.peak_alias_db is None:
            row = f"{slug:<11s} | {rep.sr_drift_db:+8.1f} dB | {'N/A':>12s} | {'N/A':>17s}"
            if args.heavy:
                row += f" | {'N/A':>10s} | {'N/A':>17s}"
            status_str = "SR_DRIFT (not able to compute aliasing: unscaled time constants)"
        else:
            p_f0 = (rep.peak_freq_hz or 0.0) / 1000.0
            row = (
                f"{slug:<11s} | {rep.sr_drift_db:+8.1f} dB | {rep.mean_alias_db:+9.1f} dB | "
                f"{rep.peak_alias_db:+6.1f} dB @{p_f0:4.1f}k"
            )
            if args.heavy and rep.heavy_mean_alias_db is not None and rep.heavy_peak_alias_db is not None:
                h_f0 = (rep.heavy_peak_freq_hz or 0.0) / 1000.0
                row += f" | {rep.heavy_mean_alias_db:+7.1f} dB | {rep.heavy_peak_alias_db:+6.1f} dB @{h_f0:4.1f}k"
            status_str = "+".join(rep.statuses)
        print(f"{row} | {status_str}", flush=True)

    if drift_failures:
        print(
            f"\nFAIL (SR_DRIFT): {', '.join(drift_failures)} — not able to compute aliasing due to "
            f"unscaled time-dependent constants (exceeded {args.max_sr_drift:.1f} dB 1x-vs-2x drift)."
        )
    if alias_failures:
        print(f"\nFAIL (ALIAS): {', '.join(alias_failures)} exceeded {args.threshold:.1f} dB.")
    if too_clean_failures:
        print(
            f"\nFAIL (TOO_CLEAN): {', '.join(too_clean_failures)} fell below "
            f"{args.min_intentional_alias:.1f} dB minimum intentional aliasing."
        )
    if drift_failures or alias_failures or too_clean_failures:
        return 1

    print(
        f"\nPASS: clean effects <= {args.threshold:.1f} dB aliasing and <= {args.max_sr_drift:.1f} dB SR drift; "
        f"intentional effects >= {args.min_intentional_alias:.1f} dB aliasing."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
