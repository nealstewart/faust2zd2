#!/usr/bin/env python3
"""faust2zd2/aliasing_cli.py — CLI wrapper around `faust2zd2.aliasing`."""

from __future__ import annotations

import argparse
import json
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
    measure_sr_drift_all_modes,
    measure_sr_drift_db,
)


def _resolve_targets(raw_targets: list[str]) -> list[tuple[str, Path]]:
    eff_root = default_effects_dir()
    if raw_targets:
        out: list[tuple[str, Path]] = []
        for raw in raw_targets:
            p = Path(raw)
            if p.is_file():
                out.append((p.stem, p.resolve()))
            else:
                cand = eff_root / raw / f"{raw}.dsp"
                if not cand.is_file():
                    cand = ROOT / "effects" / raw / f"{raw}.dsp"
                if not cand.is_file():
                    raise FileNotFoundError(f"DSP file not found for {raw!r} (checked {eff_root / raw})")
                out.append((raw, cand.resolve()))
        return out
    return [
        (d.name, (d / f"{d.name}.dsp").resolve())
        for d in sorted(eff_root.iterdir())
        if d.is_dir() and (d / f"{d.name}.dsp").is_file()
    ]


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="1x/2x/4x SR-invariance, 1x/2x imaging preservation & 1x/8x aliasing checker")
    ap.add_argument("slugs", nargs="*", help="Effect slugs or .dsp paths to test (default: all Faust effects)")
    ap.add_argument("--heavy", action="store_true", help="Also run with primary drive knob at 85%%")
    ap.add_argument("--all-modes", action="store_true", help="Sweep all discrete [values:...] selector modes for SR-invariance")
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
        help="Min 1x imaging dB required for intentional-aliasing effects (default: -40)",
    )
    ap.add_argument("--max-sr-drift", type=float, default=-20.0, help="Max 1x/2x and 1x/4x SR drift in dB (default: -20)")
    ap.add_argument(
        "--max-imaging-drift",
        type=float,
        default=2.0,
        help="Max |imaging_4x_db - imaging_2x_db| in dB for intentional-aliasing effects (default: 2.0)",
    )
    ap.add_argument("--no-sr-drift", action="store_true", help="Report SR_DRIFT without failing exit status")
    ap.add_argument(
        "--sr-drift-only",
        action="store_true",
        help="Run only the 1x/2x/4x audible-band SR-invariance check (skip chirp aliasing/imaging)",
    )
    ap.add_argument("--json", action="store_true", dest="json_output", help="Emit structured JSON report")
    args = ap.parse_args(argv)

    targets = _resolve_targets(args.slugs)

    if args.sr_drift_only:
        reports_json: list[dict] = []
        drift_failures: list[str] = []
        if not args.json_output:
            hdr = f"{'Effect':<14s} | {'1x/2x Drift':>11s} | {'1x/4x Drift':>11s} | Status"
            print(hdr)
            print("-" * len(hdr))
        for slug, dsp_path in targets:
            eff_dir = dsp_path.parent
            dsp_src = dsp_path.read_text("utf-8")
            helper_h = (eff_dir / "helpers.h").read_text("utf-8") if (eff_dir / "helpers.h").is_file() else ""
            fn = compile_dsp_aliasing_runner(
                dsp_src, name=slug, search_dirs=[eff_dir, eff_dir.parent], helper_h=helper_h
            )
            is_intent = True if args.intentional else has_intentional_aliasing_decl(dsp_src)
            d2, d4, wmode = measure_sr_drift_all_modes(
                fn, heavy=args.heavy, all_modes=args.all_modes, is_intentional=is_intent
            )
            ok = max(d2, d4) <= args.max_sr_drift
            if not ok:
                drift_failures.append(slug)
            if args.json_output:
                reports_json.append(
                    {
                        "name": slug,
                        "passed": ok,
                        "sr_drift_2x_db": round(d2, 2),
                        "sr_drift_4x_db": round(d4, 2),
                        "worst_mode": wmode,
                    }
                )
            else:
                m_note = f" ({wmode})" if wmode and not ok else ""
                print(f"{slug:<14s} | {d2:+8.1f} dB | {d4:+8.1f} dB | {'PASS' if ok else 'SR_DRIFT'}{m_note}", flush=True)
        if args.json_output:
            print(json.dumps({"passed": not drift_failures, "results": reports_json}, indent=2))
        elif drift_failures:
            print(f"\nFAIL (SR_DRIFT): {', '.join(drift_failures)} exceeded {args.max_sr_drift:.1f} dB.")
            return 1
        else:
            print(f"\nPASS: all effects <= {args.max_sr_drift:.1f} dB 1x/2x and 1x/4x SR drift.")
        return 1 if drift_failures else 0

    if not args.json_output:
        hdr = (
            f"{'Effect':<12s} | {'2x Drift':>9s} | {'4x Drift':>9s} | "
            f"{'Img 1x':>8s} | {'Img 2x':>8s} | {'Img 4x':>8s} | {'Alias (1x-8x)':>13s}"
        )
        if args.heavy:
            hdr += f" | {'Alias (85%)':>11s}"
        hdr += " | Status"
        print(hdr)
        print("-" * len(hdr))

    reports: list[AliasingReport] = []
    alias_failures: list[str] = []
    too_clean_failures: list[str] = []
    imaging_failures: list[str] = []
    drift_failures: list[str] = []

    for slug, dsp_path in targets:
        eff_dir = dsp_path.parent
        dsp_src = dsp_path.read_text("utf-8")
        helper_h = (eff_dir / "helpers.h").read_text("utf-8") if (eff_dir / "helpers.h").is_file() else ""
        rep = check_dsp_aliasing(
            dsp_src,
            name=slug,
            search_dirs=[eff_dir, eff_dir.parent],
            helper_h=helper_h,
            heavy=args.heavy,
            all_modes=args.all_modes,
            intentional=True if args.intentional else None,
            threshold=args.threshold,
            min_intentional_alias=args.min_intentional_alias,
            max_sr_drift=args.max_sr_drift,
            max_imaging_drift=args.max_imaging_drift,
            no_sr_drift=args.no_sr_drift,
        )
        reports.append(rep)

        if "SR_DRIFT" in rep.statuses and not args.no_sr_drift:
            drift_failures.append(slug)
        if "ALIAS" in rep.statuses or "WARN" in rep.statuses:
            alias_failures.append(slug)
        if "IMAGING_DRIFT" in rep.statuses:
            imaging_failures.append(slug)
        if "TOO_CLEAN" in rep.statuses:
            too_clean_failures.append(slug)

        if not args.json_output:
            i1_s = f"{rep.imaging_1x_db:+5.1f} dB" if rep.imaging_1x_db is not None else f"{'N/A':>8s}"
            i2_s = f"{rep.imaging_2x_db:+5.1f} dB" if rep.imaging_2x_db is not None else f"{'N/A':>8s}"
            i4_s = f"{rep.imaging_4x_db:+5.1f} dB" if rep.imaging_4x_db is not None else f"{'N/A':>8s}"
            if rep.is_intentional:
                al_s = f"{'—':>13s}"
            elif not rep.aliasing_computed or rep.mean_alias_db is None:
                al_s = f"{'N/A':>13s}"
            else:
                al_s = f"{rep.mean_alias_db:+10.1f} dB"
            row = (
                f"{slug:<12s} | {rep.sr_drift_2x_db:+6.1f} dB | {rep.sr_drift_4x_db:+6.1f} dB | "
                f"{i1_s} | {i2_s} | {i4_s} | {al_s}"
            )
            if args.heavy:
                hv_s = f"{rep.heavy_mean_alias_db:+8.1f} dB" if rep.heavy_mean_alias_db is not None else f"{'N/A':>11s}"
                row += f" | {hv_s}"
            status_str = "+".join(rep.statuses)
            if rep.worst_mode and "SR_DRIFT" in rep.statuses:
                status_str += f" ({rep.worst_mode})"
            print(f"{row} | {status_str}", flush=True)

    failed = bool(drift_failures or alias_failures or imaging_failures or too_clean_failures)
    if args.json_output:
        print(
            json.dumps(
                {
                    "passed": not failed,
                    "results": [r.to_dict() for r in reports],
                },
                indent=2,
            )
        )
        return 1 if failed else 0

    if drift_failures:
        print(
            f"\nFAIL (SR_DRIFT): {', '.join(drift_failures)} exceeded "
            f"{args.max_sr_drift:.1f} dB 1x/2x or 1x/4x SR drift."
        )
    if imaging_failures:
        print(
            f"\nFAIL (IMAGING_DRIFT): {', '.join(imaging_failures)} shifted > "
            f"{args.max_imaging_drift:.1f} dB between 2x and 4x imaging."
        )
    if alias_failures:
        print(f"\nFAIL (ALIAS): {', '.join(alias_failures)} exceeded {args.threshold:.1f} dB.")
    if too_clean_failures:
        print(
            f"\nFAIL (TOO_CLEAN): {', '.join(too_clean_failures)} fell below "
            f"{args.min_intentional_alias:.1f} dB minimum intentional imaging."
        )
    if failed:
        return 1

    print(
        f"\nPASS: all effects <= {args.max_sr_drift:.1f} dB 1x/2x/4x SR drift; "
        f"clean <= {args.threshold:.1f} dB aliasing; intentional imaging drift <= {args.max_imaging_drift:.1f} dB."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
