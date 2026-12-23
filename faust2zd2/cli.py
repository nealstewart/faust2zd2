"""Unified 4-pillar CLI entrypoint for faust2zd2.

Command tree:
  faust2zd2 build {zd2, wasm}
  faust2zd2 check {zd2, fresh, audio, benchmark, calibrate, aliasing}
  faust2zd2 web   {serve, studio}
  faust2zd2 pedal {ports, connect, backup, selftest, install}

Shorthands & backwards-compatible root aliases:
  build <target>  -> build zd2 <target>
  check <target>  -> check zd2 <target>
  benchmark       -> check benchmark
  calibrate       -> check calibrate
  aliasing        -> check aliasing
  install         -> pedal install
  studio          -> web studio
"""

from __future__ import annotations

import argparse
import concurrent.futures
import importlib
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Sequence

from . import __version__, find_stomphacks_dir
from .source_hash import compute_source_hash
from .target_resolver import (
    default_effects_dir,
    list_faust_effect_dirs,
    normalize_effect_slug,
    repo_root,
    resolve_benchmark_targets,
    resolve_build_targets,
    resolve_zd2_targets,
)

# Backwards-compatible symbol used by existing tests
_normalize_effect_slug = normalize_effect_slug

_BUILD_SUBCOMMANDS = frozenset({"zd2", "wasm"})
_CHECK_SUBCOMMANDS = frozenset({"zd2", "fresh", "audio", "benchmark", "calibrate", "aliasing", "sr"})


_PACKAGED_TOOL_MODULES = {
    "analyze_calibration": "faust2zd2.calibrate_cli",
    "check_aliasing": "faust2zd2.aliasing_cli",
}


def _load_tool_module(module_name: str):
    """Import a packaged CLI tool module, falling back to ``tools/<module_name>.py``."""
    if module_name in _PACKAGED_TOOL_MODULES:
        return importlib.import_module(_PACKAGED_TOOL_MODULES[module_name])
    root = repo_root()
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))
    return importlib.import_module(f"tools.{module_name}")


def _normalize_argv(argv: Sequence[str]) -> list[str]:
    """Rewrite ergonomic shorthands (`build <target>`, `check <target>`) into canonical form."""
    tokens = list(argv)
    i = 0
    while i < len(tokens):
        tok = tokens[i]
        if tok in ("-h", "--help", "--version"):
            return tokens
        if tok == "--stomphacks-dir":
            i += 2
            continue
        if tok.startswith("--stomphacks-dir="):
            i += 1
            continue
        if tok.startswith("-"):
            i += 1
            continue
        break

    if i >= len(tokens):
        return tokens

    cmd = tokens[i]
    next_tok = tokens[i + 1] if i + 1 < len(tokens) else None
    if cmd == "build" and next_tok is not None and next_tok not in _BUILD_SUBCOMMANDS and next_tok not in ("-h", "--help"):
        return tokens[: i + 1] + ["zd2"] + tokens[i + 1 :]
    if cmd == "check" and next_tok is not None and next_tok not in _CHECK_SUBCOMMANDS and next_tok not in ("-h", "--help"):
        return tokens[: i + 1] + ["zd2"] + tokens[i + 1 :]
    return tokens


# ---- Shared Subparser Builders (for canonical subtrees + root aliases) ----


def _configure_build_zd2_parser(p: argparse.ArgumentParser) -> None:
    p.add_argument(
        "targets",
        nargs="*",
        help="Effect slug(s), directory(ies), or .dsp file(s) (e.g. rotgnaw, effects/rotgnaw)",
    )
    p.add_argument("--all", action="store_true", help="Build all Faust effects in effects/")
    p.add_argument("--out", type=Path, default=None, help="Override output directory (single target)")
    p.add_argument("--manifest", type=Path, default=None, help="Override or supply manifest.json (single target)")
    p.add_argument("--icon", type=Path, default=None, help="Optional PNG/ZIC icon override (single target)")
    p.add_argument("--no-strip", action="store_true", help="Preserve DWARF/symtab in ELF blob")
    p.add_argument("--no-benchmark", action="store_true", help="Skip C674x VLIW benchmark step")
    p.add_argument(
        "-j",
        "--jobs",
        type=int,
        default=None,
        help="Parallel build workers (default: min(8, CPU count) for multiple targets, 1 for single target)",
    )
    p.add_argument("--json", action="store_true", help="Emit machine-readable JSON summary")
    p.set_defaults(handler=_handle_build_zd2)


def _configure_build_wasm_parser(p: argparse.ArgumentParser) -> None:
    p.set_defaults(handler=_handle_build_wasm)


def _configure_check_zd2_parser(p: argparse.ArgumentParser) -> None:
    p.add_argument(
        "targets",
        nargs="*",
        help="Effect slug(s), directory(ies), or .ZD2 file(s)",
    )
    p.add_argument("--all", action="store_true", help="Check all built .ZD2 files in effects/*/build/")
    p.add_argument("--json", action="store_true", help="Emit machine-readable JSON summary")
    p.set_defaults(handler=_handle_check_zd2)


def _configure_check_fresh_parser(p: argparse.ArgumentParser) -> None:
    p.add_argument(
        "targets",
        nargs="*",
        help="Optional effect slug(s) or path(s) (default: all Faust effects)",
    )
    p.add_argument(
        "--stamp",
        action="store_true",
        help="Re-stamp source_sha256 in gen/manifest.json for the given target(s) without rebuilding",
    )
    p.add_argument("--json", action="store_true", help="Emit machine-readable JSON summary")
    p.set_defaults(handler=_handle_check_fresh)


def _configure_benchmark_parser(p: argparse.ArgumentParser) -> None:
    p.add_argument(
        "targets",
        nargs="*",
        help="Effect slug(s), .dsp, .audio.dis, effect dir(s), or effects/ dir (default: all effects)",
    )
    p.add_argument("--all", action="store_true", help="Benchmark all effects in effects/")
    p.add_argument(
        "--strict",
        action="store_true",
        help="Exit with code 1 if any effect reports a non-OK gain-staging status",
    )
    p.add_argument("--json", action="store_true", help="Emit machine-readable JSON summary")
    p.set_defaults(handler=_handle_check_benchmark)


def _configure_calibrate_parser(p: argparse.ArgumentParser) -> None:
    p.add_argument("--guitar", action="store_true", help="Run electric guitar calibration profile")
    p.add_argument(
        "--electronic",
        "--808",
        dest="electronic",
        action="store_true",
        help="Run 808+909+303 electronic calibration profile",
    )
    p.add_argument("--all", action="store_true", help="Analyze every effect with a generated C kernel")
    p.add_argument("--no-aliasing", action="store_true", help="Skip built-in single-tone FFT aliasing checks")
    p.add_argument(
        "--matrix",
        action="store_true",
        help="Run isolated 1D knob sweeps and 2D pairwise interaction grids",
    )
    p.add_argument(
        "effects",
        nargs="*",
        help="Effect slugs or paths (defaults to representative effects for the selected profile)",
    )
    p.set_defaults(handler=_handle_check_calibrate)


def _configure_audio_parser(p: argparse.ArgumentParser) -> None:
    p.add_argument("slugs", nargs="*", help="Effect slugs or paths (default: all Faust effects)")
    p.add_argument("--all", action="store_true", help="Check all Faust effects in the effects directory")
    p.add_argument(
        "--no-generate",
        action="store_true",
        help="Require existing gen/<slug>.c instead of compiling missing kernels on the fly",
    )
    p.add_argument(
        "--check-knobs",
        action="store_true",
        help="Sweep every continuous knob at block boundaries to detect zipper-noise clicks",
    )
    p.add_argument(
        "--max-knob-click-ratio",
        type=float,
        default=4.0,
        help="Max allowed boundary-jump / steady-slope ratio for --check-knobs (default: 4.0)",
    )
    p.add_argument(
        "--check-idle",
        action="store_true",
        help="Verify digital-silence input stays below --max-idle-rms",
    )
    p.add_argument(
        "--max-idle-rms",
        type=float,
        default=0.02,
        help="Max allowed idle output RMS for --check-idle (default: 0.02)",
    )
    p.set_defaults(handler=_handle_check_audio)


def _configure_aliasing_parser(p: argparse.ArgumentParser) -> None:
    p.add_argument("slugs", nargs="*", help="Effect slugs or paths (default: all Faust effects)")
    p.add_argument("--heavy", action="store_true", help="Also run with primary drive knob at 85%%")
    p.add_argument(
        "--intentional",
        action="store_true",
        help="Treat all tested effects as intentional-aliasing (overrides .dsp declaration)",
    )
    p.add_argument(
        "--threshold",
        type=float,
        default=-40.0,
        help="Max mean alias/sig dB for clean effects (default: -40)",
    )
    p.add_argument(
        "--min-intentional-alias",
        type=float,
        default=-40.0,
        help="Min mean alias/sig dB required for intentional-aliasing effects (default: -40)",
    )
    p.add_argument(
        "--max-sr-drift",
        type=float,
        default=-20.0,
        help="Max 1x/2x and 1x/4x SR drift in dB (default: -20)",
    )
    p.add_argument(
        "--max-imaging-drift",
        type=float,
        default=2.0,
        help="Max |imaging_2x_db - imaging_1x_db| in dB for intentional-aliasing effects (default: 2.0)",
    )
    p.add_argument("--all-modes", action="store_true", help="Sweep all discrete [values:...] selector modes")
    p.add_argument("--no-sr-drift", action="store_true", help="Report SR_DRIFT without failing exit status")
    p.add_argument(
        "--sr-drift-only",
        action="store_true",
        help="Run only the 1x/2x/4x audible-band SR-invariance check (skip chirp aliasing/imaging)",
    )
    p.add_argument("--json", action="store_true", dest="json_output", help="Emit structured JSON report")
    p.set_defaults(handler=_handle_check_aliasing)


def _configure_check_sr_parser(p: argparse.ArgumentParser) -> None:
    p.add_argument("slugs", nargs="*", help="Effect slugs or .dsp paths (default: all Faust effects)")
    p.add_argument("--json", action="store_true", dest="json_output", help="Emit structured JSON report")
    p.set_defaults(handler=_handle_check_sr)


def _configure_web_serve_parser(p: argparse.ArgumentParser) -> None:
    p.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    p.add_argument("--port", type=int, default=8765, help="Bind port (default: 8765)")
    p.add_argument("--rebuild", action="store_true", help="Rebuild all WASM modules before serving")
    p.add_argument("--open", action="store_true", help="Open the Auditioner in the default browser")
    p.set_defaults(handler=_handle_web_serve)


def _configure_web_studio_parser(p: argparse.ArgumentParser) -> None:
    p.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    p.add_argument("--port", type=int, default=8000, help="Bind port (default: 8000)")
    p.add_argument("--open", action="store_true", help="Open Studio in the default browser")
    p.set_defaults(handler=_handle_web_studio)


def _configure_pedal_install_parser(p: argparse.ArgumentParser) -> None:
    p.add_argument("target", help="Effect slug, directory, or path to .ZD2 file")
    p.add_argument("--dry-run", action="store_true", help="Run pre-flight checks without touching pedal")
    p.add_argument("--free-margin-kb", type=int, default=None, help="Override free space margin (KB)")
    p.set_defaults(handler=_handle_pedal_install)


def _build_parser() -> argparse.ArgumentParser:
    epilog = (
        "Shorthands & root aliases:\n"
        "  faust2zd2 build <target>     -> faust2zd2 build zd2 <target>\n"
        "  faust2zd2 check <target>     -> faust2zd2 check zd2 <target>\n"
        "  faust2zd2 benchmark ...      -> faust2zd2 check benchmark ...\n"
        "  faust2zd2 calibrate ...      -> faust2zd2 check calibrate ...\n"
        "  faust2zd2 aliasing ...       -> faust2zd2 check aliasing ...\n"
        "  faust2zd2 install ...        -> faust2zd2 pedal install ...\n"
        "  faust2zd2 studio ...         -> faust2zd2 web studio ...\n"
    )
    ap = argparse.ArgumentParser(
        prog="faust2zd2",
        description="Compile, verify, audit, audition, and install Faust DSP effects for Zoom MS Plus pedals.",
        epilog=epilog,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    ap.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    ap.add_argument(
        "--stomphacks-dir",
        type=Path,
        default=None,
        help="Path to checked-out stomphacks repository (overrides STOMPHACKS_DIR / auto-detect)",
    )

    sub = ap.add_subparsers(dest="command", required=True)

    # ---- 1. build subtree ----
    p_build = sub.add_parser(
        "build",
        help="Produce artifacts: zd2 (default shorthand: build <target>) or wasm",
    )
    build_sub = p_build.add_subparsers(dest="build_command", required=True)
    _configure_build_zd2_parser(
        build_sub.add_parser("zd2", help="Compile .dsp / effect dir(s) into gen/, .ZD2, .ZIC, and REPORT.md")
    )
    _configure_build_wasm_parser(
        build_sub.add_parser("wasm", help="Compile committed gen/*.c kernels into web/dist/ WASM catalog")
    )

    # ---- 2. check subtree ----
    p_check = sub.add_parser(
        "check",
        help="Verify & audit: zd2 (default shorthand: check <target>), fresh, audio, benchmark, calibrate, aliasing",
    )
    check_sub = p_check.add_subparsers(dest="check_command", required=True)
    _configure_check_zd2_parser(
        check_sub.add_parser("zd2", help="Run offline CRC32, round-trip, envelope, catalog, ZIC, and REPORT.md checks")
    )
    _configure_check_fresh_parser(
        check_sub.add_parser("fresh", help="Verify committed gen/*.c kernels match .dsp + pedal.lib (or --stamp)")
    )
    _configure_audio_parser(
        check_sub.add_parser("audio", help="Run native C-kernel audio checks (finite, bounded, non-silent, wet!=dry)")
    )
    _configure_benchmark_parser(
        check_sub.add_parser("benchmark", help="Run C674x VLIW cycle, memory-hierarchy & gain-staging benchmark")
    )
    _configure_calibrate_parser(
        check_sub.add_parser("calibrate", help="Run native C-kernel signal calibration (Guitar / 808+909+303)")
    )
    _configure_aliasing_parser(
        check_sub.add_parser("aliasing", help="Run 1x-vs-8x oversampled chirp aliasing & 1x-vs-2x SR-drift checks")
    )
    _configure_check_sr_parser(
        check_sub.add_parser("sr", help="Run static sample-rate (SR) taint / provenance analysis on Faust C")
    )

    # ---- 3. web subtree ----
    p_web = sub.add_parser("web", help="Launch browser surfaces: serve (Auditioner) or studio (IDE)")
    web_sub = p_web.add_subparsers(dest="web_command", required=True)
    _configure_web_serve_parser(
        web_sub.add_parser("serve", aliases=["audition"], help="Serve the WebAssembly Pedalboard Auditioner")
    )
    _configure_web_studio_parser(
        web_sub.add_parser("studio", help="Launch the interactive faust2zd2 Studio web IDE & server")
    )

    # ---- 4. pedal subtree (wraps stomphacks/tools-pedal/) ----
    p_pedal = sub.add_parser("pedal", help="Physical pedal operations via stomphacks (ports, connect, backup, selftest, install)")
    pedal_sub = p_pedal.add_subparsers(dest="pedal_command", required=True)

    p_ports = pedal_sub.add_parser("ports", help="List available USB-MIDI ports for Zoom pedals")
    p_ports.add_argument(
        "--probe",
        action="store_true",
        help="Open and immediately close pedal ports to test if another process holds them",
    )
    p_ports.set_defaults(handler=_handle_pedal_ports)

    p_conn = pedal_sub.add_parser("connect", help="Run safe read-only MIDI handshake & session capture")
    p_conn.add_argument("--out", type=Path, default=Path("session"), help="Session output directory (default: session)")
    p_conn.set_defaults(handler=_handle_pedal_connect)

    p_bak = pedal_sub.add_parser("backup", help="Back up all files and patches from a connected pedal")
    p_bak.add_argument("--out", type=Path, default=Path("backup"), help="Backup output directory (default: backup)")
    p_bak.add_argument("--selftest", action="store_true", help="Run backup script offline self-test")
    p_bak.set_defaults(handler=_handle_pedal_backup)

    p_st = pedal_sub.add_parser("selftest", help="Run stomphacks offline installer self-test")
    p_st.set_defaults(handler=_handle_pedal_selftest)

    _configure_pedal_install_parser(
        pedal_sub.add_parser("install", help="Safely install a .ZD2 effect via stomphacks pedal_diy.py")
    )

    # ---- Root aliases for backwards compatibility & ergonomics ----
    _configure_benchmark_parser(
        sub.add_parser("benchmark", help="Alias for `check benchmark`")
    )
    _configure_calibrate_parser(
        sub.add_parser("calibrate", help="Alias for `check calibrate`")
    )
    _configure_aliasing_parser(
        sub.add_parser("aliasing", help="Alias for `check aliasing`")
    )
    _configure_pedal_install_parser(
        sub.add_parser("install", help="Alias for `pedal install`")
    )
    _configure_web_studio_parser(
        sub.add_parser("studio", help="Alias for `web studio`")
    )

    return ap


# ---- Command Handlers ----


def _build_result_payload(result) -> dict:
    return {
        "zd2": str(result.zd2_path) if result.zd2_path else None,
        "zic": str(result.zic_path) if result.zic_path else None,
        "report": str(result.report_path) if result.report_path else None,
        "manifest": str(result.manifest_path),
        "build_dir": str(result.build_dir),
        "report_passed": result.report_passed,
        "report_summary": result.report_summary,
        "dspload": result.dspload,
        "gain_staging": result.gain_staging.to_dict() if result.gain_staging else None,
    }


def _build_one_target_buffered(
    target: Path,
    args: argparse.Namespace,
) -> tuple[dict, bool, list[str]]:
    """Run a single target build, buffering all stage messages for parallel execution."""
    from . import builder, input_loader

    lines: list[str] = []
    result = None
    try:
        spec = input_loader.load(
            target,
            stomphacks_dir=args.stomphacks_dir,
            out_dir=args.out,
            manifest_path=args.manifest,
            icon_path=args.icon,
            no_strip=args.no_strip,
        )
        for ev in builder.build_steps(spec, run_benchmark=not args.no_benchmark):
            lines.append(f"[{ev.stage}] {ev.status}: {ev.message}")
            if ev.result is not None:
                result = ev.result
    except Exception as exc:
        err_msg = str(exc)
        if not any(err_msg in ln for ln in lines):
            lines.append(f"[error] failed: {err_msg}")
        return {"target": str(target), "report_passed": False, "error": err_msg}, False, lines

    if result is None:
        return {"target": str(target), "report_passed": False}, False, lines

    return _build_result_payload(result), bool(result.report_passed), lines


def _handle_build_zd2(args: argparse.Namespace) -> int:
    from . import builder, input_loader

    if not args.targets and not args.all:
        print("Error: specify at least one target or pass --all.", file=sys.stderr)
        return 2
    if args.jobs is not None and args.jobs < 1:
        print("Error: --jobs must be at least 1.", file=sys.stderr)
        return 2
    try:
        targets = resolve_build_targets(args.targets, all_effects=args.all)
    except FileNotFoundError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2

    if len(targets) > 1 and (args.out or args.manifest or args.icon):
        print("Error: --out, --manifest, and --icon can only be used with a single target.", file=sys.stderr)
        return 2

    if len(targets) <= 1:
        jobs = 1
    elif args.jobs is not None:
        jobs = min(args.jobs, len(targets))
    else:
        jobs = min(8, os.cpu_count() or 1, len(targets))

    payloads: list[dict | None] = [None] * len(targets)
    all_passed = True

    if jobs == 1:
        for idx, target in enumerate(targets):
            if len(targets) > 1 and not args.json:
                print(f"\n=== Building {target.name} ===", flush=True)
            result = None
            try:
                spec = input_loader.load(
                    target,
                    stomphacks_dir=args.stomphacks_dir,
                    out_dir=args.out,
                    manifest_path=args.manifest,
                    icon_path=args.icon,
                    no_strip=args.no_strip,
                )
                for ev in builder.build_steps(spec, run_benchmark=not args.no_benchmark):
                    if not args.json:
                        print(f"[{ev.stage}] {ev.status}: {ev.message}", flush=True)
                    if ev.result is not None:
                        result = ev.result
            except Exception as exc:
                all_passed = False
                if not args.json:
                    print(f"[error] failed: {exc}", flush=True)
                payloads[idx] = {"target": str(target), "report_passed": False, "error": str(exc)}
                continue

            if result is None:
                all_passed = False
                payloads[idx] = {"target": str(target), "report_passed": False}
                continue

            if not result.report_passed:
                all_passed = False
            payloads[idx] = _build_result_payload(result)
    else:
        if not args.json:
            print(f"Building {len(targets)} targets with {jobs} parallel workers...", flush=True)
        done_count = 0
        with concurrent.futures.ThreadPoolExecutor(max_workers=jobs) as pool:
            future_to_idx = {
                pool.submit(_build_one_target_buffered, target, args): (idx, target)
                for idx, target in enumerate(targets)
            }
            for fut in concurrent.futures.as_completed(future_to_idx):
                idx, target = future_to_idx[fut]
                done_count += 1
                try:
                    payload, passed, lines = fut.result()
                except Exception as exc:  # defensive: _build_one_target_buffered catches exceptions
                    payload = {"target": str(target), "report_passed": False, "error": str(exc)}
                    passed = False
                    lines = [f"[error] failed: {exc}"]
                payloads[idx] = payload
                if not passed:
                    all_passed = False
                if not args.json:
                    status_tag = "PASS" if passed else "FAIL"
                    block = [f"\n=== [{done_count}/{len(targets)}] {status_tag} {target.name} ==="]
                    block.extend(lines)
                    print("\n".join(block), flush=True)

    if args.json:
        print(json.dumps(payloads[0] if len(payloads) == 1 else payloads, indent=2))
    return 0 if all_passed else 1


def _handle_build_wasm(args: argparse.Namespace) -> int:
    script = repo_root() / "web" / "build_wasm.py"
    env = os.environ.copy()
    if args.stomphacks_dir is not None:
        env["STOMPHACKS_DIR"] = str(args.stomphacks_dir.expanduser().resolve())
    proc = subprocess.run([sys.executable, str(script)], env=env)
    return proc.returncode


def _handle_check_zd2(args: argparse.Namespace) -> int:
    from . import safety

    if not args.targets and not args.all:
        print("Error: specify at least one target or pass --all.", file=sys.stderr)
        return 2
    try:
        zd2_paths = resolve_zd2_targets(args.targets, all_effects=args.all)
    except FileNotFoundError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2

    payloads: list[dict] = []
    all_passed = True

    for zd2 in zd2_paths:
        res = safety.check_zd2(zd2, stomphacks_dir=args.stomphacks_dir)
        if not res.passed:
            all_passed = False
        payloads.append({
            "zd2": str(zd2),
            "passed": res.passed,
            "summary": res.summary,
            "checks": res.checks,
            "errors": res.errors,
        })
        if not args.json:
            print(res.summary)
            for c in res.checks:
                print(f"  OK   {c}")
            for e in res.errors:
                print(f"  FAIL {e}")

    if args.json:
        out = payloads[0] if len(payloads) == 1 else payloads
        print(json.dumps(out, indent=2))
    return 0 if all_passed else 1


def _find_effect_manifest(effect_dir: Path) -> Path | None:
    for cand in (effect_dir / "gen" / "manifest.json", effect_dir / "manifest.json"):
        if cand.is_file():
            return cand
    return None


def _handle_check_fresh(args: argparse.Namespace) -> int:
    effects_dir = default_effects_dir()
    root = repo_root()
    known = {d.name: d / f"{d.name}.dsp" for d in list_faust_effect_dirs(effects_dir)}

    if args.stamp:
        if not args.targets:
            print("Error: --stamp requires at least one effect slug or path.", file=sys.stderr)
            return 2
        slugs = [normalize_effect_slug(t) for t in args.targets]
        stamped: list[str] = []
        errors: list[str] = []
        for slug in slugs:
            if slug not in known:
                errors.append(f"{slug}: no effects/{slug}/{slug}.dsp")
                continue
            mpath = _find_effect_manifest(known[slug].parent)
            if mpath is None:
                errors.append(f"{slug}: no generated manifest.json to stamp; build the effect first")
                continue
            data = json.loads(mpath.read_text(encoding="utf-8-sig"))
            data["source_sha256"] = compute_source_hash(known[slug])
            mpath.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
            try:
                rel = mpath.relative_to(root).as_posix()
            except ValueError:
                rel = str(mpath)
            stamped.append(rel)
            if not args.json:
                print(f"stamped {rel}")

        if args.json:
            print(json.dumps({"passed": len(errors) == 0, "stamped": stamped, "errors": errors}, indent=2))
        else:
            for e in errors:
                print(f"ERROR {e}", file=sys.stderr)
        return 0 if not errors else 1

    if args.targets:
        slugs = [normalize_effect_slug(t) for t in args.targets]
        selected: list[tuple[str, Path]] = []
        missing_targets: list[str] = []
        for slug in slugs:
            if slug in known:
                selected.append((slug, known[slug]))
            else:
                missing_targets.append(f"{slug}: no effects/{slug}/{slug}.dsp")
        if missing_targets:
            if args.json:
                print(json.dumps({"passed": False, "checked": 0, "problems": missing_targets}, indent=2))
            else:
                for m in missing_targets:
                    print(f"ERROR {m}", file=sys.stderr)
            return 2
    else:
        selected = sorted(known.items())

    problems: list[str] = []
    for slug, dsp in selected:
        mpath = _find_effect_manifest(dsp.parent)
        try:
            rel_dsp = dsp.relative_to(root).as_posix()
        except ValueError:
            rel_dsp = str(dsp)
        if mpath is None:
            problems.append(f"{slug}: {rel_dsp} has no generated manifest.json / kernel committed")
            continue
        data = json.loads(mpath.read_text(encoding="utf-8-sig"))
        kernel = mpath.parent / data.get("kernel", f"{slug}.c")
        if not kernel.is_file():
            problems.append(f"{slug}: generated kernel {kernel} is missing")
        want = compute_source_hash(dsp)
        have = data.get("source_sha256")
        if have is None:
            problems.append(f"{slug}: manifest.json has no source_sha256")
        elif have != want:
            problems.append(f"{slug}: generated kernel is stale ({rel_dsp} or pedal.lib changed since it was generated)")

    if args.json:
        print(json.dumps({"passed": len(problems) == 0, "checked": len(selected), "problems": problems}, indent=2))
    elif problems:
        print("Stale or missing generated kernels:\n")
        for p in problems:
            print(f"  - {p}")
        print(
            "\nRegenerate with `faust2zd2 build <slug>` and commit effects/<slug>/gen/. "
            "For comment-only .dsp edits you may instead run `faust2zd2 check fresh --stamp <slug>`."
        )
    else:
        print(f"OK: all {len(selected)} Faust effects have up-to-date generated kernels.")
    return 0 if not problems else 1


def _handle_check_benchmark(args: argparse.Namespace) -> int:
    from . import benchmark

    try:
        targets = resolve_benchmark_targets(args.targets, all_effects=args.all)
    except FileNotFoundError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2

    all_results = []
    for target in targets:
        cur_results = []
        for ev in benchmark.analyze_steps(target, stomphacks_dir=args.stomphacks_dir):
            if not args.json and ev.status in ("running", "progress", "warning"):
                print(f"[{ev.stage}] {ev.message}")
            if ev.results:
                cur_results = ev.results
        all_results.extend(cur_results)

    if args.json:
        print(json.dumps([r.to_dict() for r in all_results], indent=2))
    elif len(all_results) == 1:
        r = all_results[0]
        gs_part = ""
        if r.gain_staging is not None:
            g = r.gain_staging
            note_part = f" ({', '.join(g.notes)})" if g.notes else ""
            gs_part = (
                f" | gain={g.gain_db:+.1f} dB pk={g.peak_out:.2f} "
                f"hot_pk={g.hot_peak_out:.2f} dc={g.dc_offset:.4f} "
                f"byp={g.bypass_gain_db:+.2f} dB [{g.status}]{note_part}"
            )
        print(
            f"Summary: {r.name} | {r.loop_type} | VLIW={r.vliw_cycles} cyc | "
            f"EstTotal={r.total_estimated_cycles} cyc | dspload={r.dspload_estimate:.2f} ({r.dspload_pct:.1f}%)"
            + (f" | host={r.host_ns_per_block:.1f} ns/blk" if r.host_ns_per_block is not None else "")
            + gs_part
        )
    elif len(all_results) > 1:
        gs_rows = [r for r in all_results if r.gain_staging is not None]
        if gs_rows:
            print("\nGain Staging Summary (0.24 RMS / -12.4 dBFS guitar bus, default knobs):")
            print(
                f"  {'Effect':<12} {'Gain(dB)':>8} {'PkOut':>6} {'HotPk':>6} "
                f"{'Clip%':>6} {'DC':>7} {'L/R(dB)':>8} {'Byp(dB)':>8} {'Status':<6} Notes"
            )
            for r in gs_rows:
                g = r.gain_staging
                assert g is not None
                print(
                    f"  {r.name:<12} {g.gain_db:+8.2f} {g.peak_out:6.3f} {g.hot_peak_out:6.3f} "
                    f"{g.dac_clip_pct:6.2f} {g.dc_offset:7.4f} {g.lr_balance_db:+8.2f} "
                    f"{g.bypass_gain_db:+8.2f} {g.status:<6} {', '.join(g.notes)}"
                )

    if args.strict:
        failed = any(r.gain_staging is not None and r.gain_staging.status != "OK" for r in all_results)
        return 1 if failed else 0
    return 0


def _handle_check_calibrate(args: argparse.Namespace) -> int:
    mod = _load_tool_module("analyze_calibration")
    fwd: list[str] = []
    if args.guitar:
        fwd.append("--guitar")
    if args.electronic:
        fwd.append("--electronic")
    if args.all:
        fwd.append("--all")
    if args.no_aliasing:
        fwd.append("--no-aliasing")
    if args.matrix:
        fwd.append("--matrix")
    fwd.extend(normalize_effect_slug(e) for e in args.effects)
    return int(mod.main(fwd))


def _handle_check_audio(args: argparse.Namespace) -> int:
    from .audio_check import run_audio_checks

    slugs = None if args.all or not args.slugs else [normalize_effect_slug(s) for s in args.slugs]
    results = run_audio_checks(
        slugs,
        generate_if_missing=not args.no_generate,
        check_knobs=args.check_knobs,
        max_knob_click_ratio=args.max_knob_click_ratio,
        check_idle=args.check_idle,
        max_idle_rms=args.max_idle_rms,
    )
    if not results:
        print(f"No matching Faust effects found in {default_effects_dir()}", file=sys.stderr)
        return 1
    failures = 0
    for r in results:
        idle_part = f"  idle={r.idle_rms:.4f}" if r.idle_rms is not None else ""
        if r.passed:
            print(f"[PASS] {r.slug:<14} peak={r.peak:.3f}  diff={r.max_diff:.3f}{idle_part}")
        else:
            failures += 1
            print(f"[FAIL] {r.slug:<14} {r.error}")
    print(f"\nChecked {len(results)} effect(s): {len(results) - failures} passed, {failures} failed.")
    return 1 if failures else 0


def _handle_check_aliasing(args: argparse.Namespace) -> int:
    mod = _load_tool_module("check_aliasing")
    fwd: list[str] = []
    if args.heavy:
        fwd.append("--heavy")
    if args.intentional:
        fwd.append("--intentional")
    fwd.extend(["--threshold", str(args.threshold)])
    fwd.extend(["--min-intentional-alias", str(args.min_intentional_alias)])
    fwd.extend(["--max-sr-drift", str(args.max_sr_drift)])
    fwd.extend(["--max-imaging-drift", str(args.max_imaging_drift)])
    if args.all_modes:
        fwd.append("--all-modes")
    if args.no_sr_drift:
        fwd.append("--no-sr-drift")
    if args.sr_drift_only:
        fwd.append("--sr-drift-only")
    if args.json_output:
        fwd.append("--json")
    for s in args.slugs:
        fwd.append(s if Path(s).is_file() else normalize_effect_slug(s))
    return int(mod.main(fwd))


def _handle_check_sr(args: argparse.Namespace) -> int:
    from .postprocess.sr_taint import analyze_dsp_sr_taint

    eff_root = default_effects_dir()
    targets: list[Path] = []
    if args.slugs:
        for raw in args.slugs:
            p = Path(raw)
            if p.is_file():
                targets.append(p.resolve())
            else:
                slug = normalize_effect_slug(raw)
                cand = eff_root / slug / f"{slug}.dsp"
                if not cand.is_file():
                    print(f"ERROR: DSP file not found for {raw!r} (checked {cand})", file=sys.stderr)
                    return 2
                targets.append(cand.resolve())
    else:
        targets = sorted(
            d / f"{d.name}.dsp"
            for d in eff_root.iterdir()
            if d.is_dir() and (d / f"{d.name}.dsp").is_file()
        )

    reports = []
    failures: list[str] = []
    total_exemptions = 0
    for dsp_path in targets:
        rep = analyze_dsp_sr_taint(dsp_path)
        reports.append(rep)
        total_exemptions += len(rep.exemptions)
        if not rep.passed:
            failures.append(rep.name)
        if not args.json_output:
            ex_suffix = f", {len(rep.exemptions)} exempt" if rep.exemptions else ""
            if rep.passed:
                tag = "SKIP" if rep.opt_out else "PASS"
                print(f"[{tag}] {rep.name:<14s} 0 findings{ex_suffix}", flush=True)
            else:
                print(f"[FAIL] {rep.name:<14s} {len(rep.findings)} finding(s){ex_suffix}:", flush=True)
                for f in rep.findings:
                    br = " [partial Mode/branch]" if f.partial_branch else ""
                    print(f"       - ({f.kind}) {f.symbol}: {f.expr}{br}", flush=True)
                    print(f"         hint: {f.hint}", flush=True)

    if args.json_output:
        print(json.dumps([r.to_dict() for r in reports], indent=2))
    else:
        ex_summary = f", {total_exemptions} explicit pd_sr_exempt use(s)" if total_exemptions else ""
        print(
            f"\nChecked {len(reports)} effect(s): {len(reports) - len(failures)} passed, {len(failures)} failed{ex_summary}."
        )
    return 1 if failures else 0


def _handle_web_serve(args: argparse.Namespace) -> int:
    import threading
    import time
    import webbrowser

    script = repo_root() / "web" / "serve.py"
    cmd = [sys.executable, str(script), "--host", args.host, "--port", str(args.port)]
    if args.rebuild:
        cmd.append("--rebuild")
    if args.open:
        url = f"http://{args.host}:{args.port}/"

        def _open_browser() -> None:
            time.sleep(0.8)
            webbrowser.open(url)

        threading.Thread(target=_open_browser, daemon=True).start()
    proc = subprocess.run(cmd)
    return proc.returncode


def _handle_web_studio(args: argparse.Namespace) -> int:
    import threading
    import time
    import webbrowser
    import uvicorn

    url = f"http://{args.host}:{args.port}/studio.html"
    print(f"\nfaust2zd2 Studio running at {url}")
    print("Press Ctrl+C to stop.\n")
    if args.open:
        def _open_browser() -> None:
            time.sleep(0.8)
            webbrowser.open(url)

        threading.Thread(target=_open_browser, daemon=True).start()
    uvicorn.run("faust2zd2.server.app:app", host=args.host, port=args.port, reload=False)
    return 0


def _run_pedal_tool(args: argparse.Namespace, script_name: str, extra_args: list[str]) -> int:
    sh_dir = find_stomphacks_dir(args.stomphacks_dir)
    tool_path = sh_dir / "tools-pedal" / script_name
    if not tool_path.is_file():
        print(f"Error: stomphacks pedal tool not found: {tool_path}", file=sys.stderr)
        return 1
    proc = subprocess.run([sys.executable, str(tool_path), *extra_args])
    return proc.returncode


def _handle_pedal_ports(args: argparse.Namespace) -> int:
    extra = ["--probe"] if args.probe else []
    return _run_pedal_tool(args, "midi_ports.py", extra)


def _handle_pedal_connect(args: argparse.Namespace) -> int:
    return _run_pedal_tool(args, "safe_connect.py", [str(args.out)])


def _handle_pedal_backup(args: argparse.Namespace) -> int:
    extra = ["--selftest"] if args.selftest else [str(args.out)]
    return _run_pedal_tool(args, "backup_pedal.py", extra)


def _handle_pedal_selftest(args: argparse.Namespace) -> int:
    return _run_pedal_tool(args, "install_selftest.py", [])


def _handle_pedal_install(args: argparse.Namespace) -> int:
    try:
        zd2_paths = resolve_zd2_targets([args.target])
    except FileNotFoundError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2
    extra: list[str] = []
    if args.free_margin_kb is not None:
        extra.extend(["--free-margin-kb", str(args.free_margin_kb)])
    extra.extend(["install", str(zd2_paths[0].resolve())])
    if args.dry_run:
        extra.append("--dry-run")
    return _run_pedal_tool(args, "pedal_diy.py", extra)


def main(argv: list[str] | None = None) -> int:
    raw_argv = list(sys.argv[1:] if argv is None else argv)
    ap = _build_parser()
    args = ap.parse_args(_normalize_argv(raw_argv))
    handler = getattr(args, "handler", None)
    if handler is None:
        return 2
    return int(handler(args))


if __name__ == "__main__":
    raise SystemExit(main())
