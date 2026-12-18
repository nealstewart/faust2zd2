#!/usr/bin/env python3
"""Generate static Studio data & agent-discoverable Faust authoring docs.

Outputs (consumed by GitHub Pages, Studio serverless mode, Reference page, and AI agents):
  - web/llms.txt                     (concise agent discovery index)
  - web/llms-full.txt                (self-contained Zoom MS Plus Faust authoring manual)
  - web/dist/studio/faust-spec.json  (structured spec: headers, knobs, allowlist, limits, pedal.lib)
  - web/dist/studio/pedal.lib         (exact Zoom Faust library source)
  - web/dist/studio/templates.json   (starter DSP templates)
  - web/dist/studio/effects.json     (static catalog of repo .dsp effects for serverless loading)
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from faust2zd2.server.project_store import TEMPLATES  # noqa: E402

WEB_DIR = Path(__file__).resolve().parent
STUDIO_DIST_DIR = WEB_DIR / "dist" / "studio"
_DEFAULT_FX_DIR = (ROOT / "effects") if (ROOT / "effects").is_dir() else (ROOT / "examples")
EFFECTS_DIR = Path(
    os.environ.get("FAUST2ZD2_EFFECTS_DIR", _DEFAULT_FX_DIR)
).resolve()
PEDAL_LIB_PATH = (
    ROOT / "faust2zd2" / "lib" / "pedal.lib"
    if (ROOT / "faust2zd2" / "lib" / "pedal.lib").is_file()
    else (
        EFFECTS_DIR / "pedal.lib"
        if (EFFECTS_DIR / "pedal.lib").is_file()
        else ROOT / "faust2zd2" / "lib_c674x" / "pedal.lib"
    )
)

ALLOWED_ROWS: list[dict[str, str]] = [
    {"fn": "pd_osc, pd_osccos, pd_oscp, pd_quadosc, pd_triosc, pd_osc_spread, pd_quad4, pd_lf_saw*, pd_lf_triangle*, pd_lf_squarewave*, pd_lf_sh", "status": "Verified", "notes": "Q31 LFOs hoisted into Loop 1 on C674x (`0 KB` SDRAM, shared phase accumulators, `ctx[9..10]` tempo ramp on `lfo_sync`)."},
    {"fn": "pd_bpm, pd_bpm_ms, pd_time_sync_ms, pd_time_sync32_ms, pd_lfo_sync_hz, pd_fsw_active, pd_is_unlatch", "status": "Verified", "notes": "Live pedal BPM, single-knob ms/note sync, and trailing-bypass / momentary footswitch hooks."},
    {"fn": "pd_delay, pd_fdelay, pd_fdelay1..3, pd_freeverb", "status": "Verified", "notes": "Pre-sized 4096-sample SDRAM ring buffers (with L1D skew) and Zoom-budget stereo reverb; auto-widened/scaled in `check aliasing`."},
    {"fn": "pd_ema, pd_allpass1, pd_decim4_butter, pd_bbd_attack_st, pd_soft_clip, pd_soft_clip_adaa, pd_quant12, pd_sat16, pd_tukey20, pd_ms2samp, pd_svf_*", "status": "Verified", "notes": "Division-free, bus-calibrated (`0.25 RMS`) filters, 4x Butterworth decimation, ADAA saturation, and `ma.SR`-safe time helpers."},
    {"fn": "ro.cross, ro.hadamard, ro.interleave, ro.butterfly", "status": "Allowed", "notes": "Pure routing, `16 B` state, `~2` dspload (of 270)."},
    {"fn": "sp.panner, sp.stereoize, sp.spat", "status": "Allowed", "notes": "Stereo panning/width, `16 B` state, `~2` dspload (of 270)."},
    {"fn": "en.ar, en.asr, en.adsr, en.smoothEnvelope, en.dx7envelope", "status": "Allowed", "notes": "Envelopes, `24–48 B` state, `~2.9–6.6` dspload (of 270)."},
    {"fn": "co.compressor_mono, co.compressor_stereo, co.limiter_1176_R4_mono, co.limiter_1176_R4_stereo", "status": "Allowed", "notes": "`40–56 B` state; prefer `*_stereo` to save DSP."},
    {"fn": "ef.cubicnl_nodc, ef.gate_stereo, ef.speakerbp, ef.stereo_width, ef.dryWetMixer, ef.echo, ef.transpose, ef.softclipQuadratic, ef.wavefold", "status": "Allowed", "notes": "`dspload=2.0–7.23`; keep `ef.echo(maxDuration, ...)` under `~1.0 s` (`< 529 KB` SDRAM)."},
    {"fn": "re.dattorro_rev, re.jcrev", "status": "Allowed", "notes": "Dattorro plate (`dspload=8.52`) and JCRev (`dspload=8.5`) pass all 6 checks."},
    {"fn": "ve.moog_vcf, ve.moogLadder, ve.korg35LPF, ve.oberheimLPF, ve.crybaby, ve.autowah, ve.wah4", "status": "Allowed", "notes": "Virtual-analog filters & wahs (`dspload=2.43–13.05`)."},
    {"fn": "aa.clip", "status": "Allowed", "notes": "Antialiased hard clip (`aa.*`)."},
    {"fn": "an.amp_follower_ud", "status": "Allowed", "notes": "Envelope follower (`an.*`)."},
    {"fn": "ba.if, ba.db2linear, ba.latch, ba.pulse, ba.semi2ratio, ba.sec2samp", "status": "Allowed", "notes": "Basic utilities (`ba.*`). Use `pd_ms2samp` for ms."},
    {"fn": "de.delay, de.fdelay, de.fdelay1, de.fdelay2, de.fdelay3", "status": "Allowed", "notes": "Use power-of-two buffer sizes (`1024`, `2048`, `4096`, `8192`, `16384`, `32768`) to avoid `%` (`CALLP`)."},
    {"fn": "fi.lowpass, fi.highpass, fi.dcblocker, fi.allpass_comb, fi.tf1, fi.svf.*", "status": "Allowed", "notes": "Standard IIR/FIR/SVF filters (`fi.*`)."},
    {"fn": "ma.SR, ma.tanh, ma.frac, ma.PI", "status": "Allowed", "notes": "Math constants & inlined functions (`ma.*`)."},
    {"fn": "no.noise, no.pink_noise, no.lfnoise", "status": "Allowed", "notes": "Noise generators (`no.*`)."},
    {"fn": "os.phasor, os.osc, os.osccos", "status": "Allowed", "notes": "Stay in the main float loop (`os.osc`/`os.osccos` auto-rewritten wavetable-free). Prefer `pd_osc*` / `pd_lf_*` for Q31 Loop 1."},
    {"fn": "si.smoo, si.smooth", "status": "Allowed", "notes": "Parameter smoothing (`si.*`). Always smooth knobs."},
]

BLOCKED_ROWS: list[dict[str, str]] = [
    {"fn": "re.stereo_freeverb, re.mono_freeverb, re.zita_rev1_stereo, re.jpverb, re.satrev, re.kb_rom_rev1", "status": "Hard Limit", "notes": "Exceeds `188 B` `instance[2]` / `529,200 B` SDRAM caps or uses static globals. Use `re.dattorro_rev`, `re.jcrev`, or `pd_freeverb`."},
    {"fn": "hbargraph(...), vbargraph(...)", "status": "Blocked", "notes": "Zoom MS Plus hardware has no output meter/bargraph channel."},
    {"fn": "co.RMS_FBFFcompressor_N_chan / meter-taking co.*", "status": "Unsupported", "notes": "Requires `hbargraph` meter output or invalid signature."},
    {"fn": "ffunction, fvariable, fconstant", "status": "Blocked", "notes": "Disallowed in `.dsp` files and serverless Studio; `ffunction` is allowed only in a co-located `helpers.lib` + `helpers.h` for native `faust2zd2 build`."},
    {"fn": 'import("...") other than stdfaust.lib / pedal.lib / local helpers.lib', "status": "Blocked", "notes": "Arbitrary external libraries are disallowed."},
    {"fn": "pm.* (physmodels.lib)", "status": "Blocked", "notes": "Physical-modeling instrument waveguides/tables fail cl6x and are not stereo pedal effects."},
    {"fn": "ho.* (hoa.lib)", "status": "Blocked", "notes": "High-order Ambisonics surround buses; Zoom MS Plus is strictly stereo I/O."},
    {"fn": "sy.* (synths.lib)", "status": "Blocked", "notes": "Gate/pitch-driven synth generators rather than audio-in effects."},
    {"fn": "dx.* (dx7.lib)", "status": "Blocked", "notes": "Full 6-op DX7 FM synthesizer; far too heavy for a pedal slot."},
    {"fn": "wd.* (wdmodels.lib)", "status": "Blocked", "notes": "Wave Digital Filter trees blow C674x register limits (e.g. `ve.klonCentaur`)."},
    {"fn": "wa.* (webaudio.lib)", "status": "Blocked", "notes": "Redundant Web Audio BiquadFilterNode port; use `fi.*`."},
    {"fn": "ve.klonCentaur (and untested ve.*)", "status": "Blocked", "notes": "Uses `wd.*` and fails `cl6x`. Use `ve.moog_vcf`, `ve.korg35LPF`, `ve.crybaby`, etc."},
    {"fn": "ef.echo2s .. ef.echo43s", "status": "Hard Limit", "notes": "Exceeds `529,200 B` SDRAM cap (use `ef.echo(0.5, ...)` or `pd_delay`)."},
    {"fn": "Non-power-of-two de.delay(N, ...)", "status": "Unsafe", "notes": "Emits integer `%` (`CALLP __c6xabi_remi`), rejected by `REPORT.md`."},
    {"fn": "State > 188 B (instance[2]) or SDRAM > 529,200 B (instance[3])", "status": "Hard Limit", "notes": "Rejected by C674x cleanroom backend."},
    {"fn": "Heavy chained filters/delays spilling B14", "status": "Hard Limit", "notes": "Exceeding 31 C674x registers causes `cl6x` to spill `B14`, rejected by `REPORT.md`."},
    {"fn": "0 params or > 10 params", "status": "Hard Limit", "notes": "Cleanroom `.ZD2` scaffold requires 1–10 UI controls (`hslider`, `vslider`, `nentry`, `checkbox`, `button`)."},
]

HARDWARE_LIMITS: dict[str, Any] = {
    "sample_rate_hz": 44100,
    "block_size_samples": 16,
    "channels": "mono (auto-expanded) or stereo (2 in, 2 out)",
    "max_state_bytes": 188,
    "max_sdram_bytes": 529200,
    "dsp_budget_units": 270,
    "min_params": 1,
    "max_params": 10,
    "nominal_bus_rms": 0.25,
    "unity_level_default": 80,
    "power_of_two_delays_required": True,
}

DECLARE_HEADERS: list[dict[str, str]] = [
    {"key": "name", "required": "yes", "example": '"WarmFlt"', "notes": "Short effect name (max 12 chars)."},
    {"key": "zd2_filename", "required": "yes", "example": '"XXWRMFLT"', "notes": "8-char uppercase module filename starting with XX."},
    {"key": "zd2_id", "required": "yes", "example": '"07001990"', "notes": "8-hex unique DIY effect ID (0700xxxx range)."},
    {"key": "version", "required": "recommended", "example": '"1.00"', "notes": "Version string (max 6 chars)."},
    {"key": "zd2_display", "required": "recommended", "example": '"WARM FLT"', "notes": "Pedal LCD display label."},
    {"key": "zd2_badge", "required": "recommended", "example": '"WF"', "notes": "2-character pedal icon badge."},
    {"key": "description", "required": "recommended", "example": '"Warm tanh saturator and resonant LPF."', "notes": "Short human-readable description."},
    {"key": "zd2_dspload", "required": "optional", "example": '"8"', "notes": "Estimated DSP load out of 270 (auto-populated by `faust2zd2 build`)."},
    {"key": "zd2_intentional_aliasing", "required": "optional", "example": '"true"', "notes": "Set for lo-fi/bitcrusher/vintage-DAC effects that intentionally alias."},
]

KNOB_TAGS: list[dict[str, str]] = [
    {"tag": "[1] .. [10]", "example": 'hslider("Drive[1]", 40, 0, 100, 1)', "notes": "Explicit pedal knob order (1-indexed)."},
    {"tag": "[unit:...]", "example": 'hslider("Freq[2][unit:Hz]", 1400, 180, 7500, 1)', "notes": "Display unit on pedal/GUI (`Hz`, `ms`, `%`, `dB`)."},
    {"tag": "[curve:stock_vol]", "example": 'hslider("Level[4][curve:stock_vol]", 80, 0, 100, 1)', "notes": "Zoom volume curve where 80 = 1.0 unity gain and 100 = 1.5 (+3.5 dB)."},
    {"tag": "[tooltip:...]", "example": 'hslider("Res[3][tooltip:Filter Q (0.7..10).]", 3.0, 0.7, 10.0, 0.1)', "notes": "Help text shown in manifest.json and auditioner tooltips."},
    {"tag": "[style:menu{...}]", "example": "nentry(\"Mode[1][style:menu{'LP':0;'BP':1;'HP':2}]\", 0, 0, 2, 1)", "notes": "Discrete selector control rendered as segmented buttons."},
]


def _extract_pedal_lib_symbols(pedal_lib_text: str) -> list[dict[str, str]]:
    symbols: list[dict[str, str]] = []
    for line in pedal_lib_text.splitlines():
        m = re.match(r"^(pd_[a-zA-Z0-9_]+)\s*(\([^)]*\))?\s*=", line.strip())
        if m:
            sig = m.group(1) + (m.group(2) or "")
            symbols.append({"signature": sig})
    return symbols


def _collect_static_effects() -> list[dict[str, Any]]:
    effects: list[dict[str, Any]] = []
    if not EFFECTS_DIR.is_dir():
        return effects
    for d in sorted(EFFECTS_DIR.iterdir()):
        if not d.is_dir():
            continue
        dsp_path = d / f"{d.name}.dsp"
        if not dsp_path.is_file():
            continue
        dsp_code = dsp_path.read_text(encoding="utf-8-sig")
        manifest: dict[str, Any] = {}
        for cand in (d / "gen" / "manifest.json", d / "manifest.json"):
            if cand.is_file():
                try:
                    manifest = json.loads(cand.read_text(encoding="utf-8-sig"))
                except Exception:
                    manifest = {}
                break
        name = manifest.get("name") or d.name
        effects.append({
            "slug": d.name,
            "name": name,
            "display": manifest.get("display") or name,
            "filename": manifest.get("filename") or f"XX{d.name[:6].upper()}",
            "id": manifest.get("id") or "07001000",
            "version": manifest.get("version") or "1.00",
            "description": manifest.get("description") or "",
            "has_dsp": True,
            "dsp_code": dsp_code,
        })
    return effects


def _build_llms_txt() -> str:
    return """# faust2zd2

> Write custom audio effects for Zoom MS-70CDR+ (and compatible MS Plus pedals) in Faust DSP, audition them live in the browser via WebAssembly, and compile bare-metal TI C674x `.ZD2` modules with the `faust2zd2` CLI.

## Web Surfaces
- [WebAssembly Pedalboard Auditioner](./index.html): Multi-effect pedalboard auditioner (up to 6 chained effects, phase-locked synth & 808/909 drums, samples, live mic).
- [faust2zd2 Studio](./studio.html): Browser Faust DSP editor & live auditioner (paste `.dsp` code directly into the editor box, run browser DSP checks, draw 1-bit OLED icons, and export for hardware build).
- [Faust Reference & Allowlist](./reference.html): Searchable guide to supported/blocked Faust modules, `pedal.lib` helpers, and C674x hardware constraints.

## Agent Authoring Documentation (Start Here to Write `.dsp` Effects)
- [Full Faust Authoring Manual (Single-Fetch)](./llms-full.txt): Complete specification, required `declare` headers, knob syntax, unity gain-staging rules, `pedal.lib` signatures, hardware limits, and verified starter templates.
- [Structured Faust Spec (JSON)](./dist/studio/faust-spec.json): Machine-readable schema of headers, knob tags, allowlist, blocked constructs, hardware caps, and starter templates.
- [Zoom Faust Library (`pedal.lib`)](./dist/studio/pedal.lib): Exact importable Faust helper library (`import("pedal.lib");`).
- [Starter Templates (JSON)](./dist/studio/templates.json): Verified starter `.dsp` templates ready to paste into Studio.
"""


def _build_llms_full_txt(spec: dict[str, Any], pedal_lib_text: str) -> str:
    lines: list[str] = [
        "# faust2zd2 — Complete Faust DSP Authoring Specification (for AI Agents & Humans)",
        "",
        "Use this specification to write valid Faust (`.dsp`) audio effects that can be pasted directly",
        "into the **faust2zd2 Studio** editor box (`studio.html`) for instant browser WebAssembly",
        "auditioning and compiled into bare-metal TI TMS320C674x `.ZD2` modules for Zoom MS Plus pedals",
        "(such as the MS-70CDR+) via `faust2zd2 build <slug>`.",
        "",
        "## 1. Output Contract",
        "- Produce a **single self-contained `.dsp` file** using only `import(\"stdfaust.lib\");` and optionally `import(\"pedal.lib\");`.",
        "- Provide `1` to `10` UI controls (`hslider`, `nentry`, `checkbox`) — never 0 and never >10.",
        "- Smooth continuous knobs with `: si.smoo` to avoid zipper noise.",
        "- Define `process(x) = ...;` (mono, auto-expanded to stereo) or `process(l, r) = ..., ...;` (stereo).",
        "- Target `44100 Hz` sample rate, `16`-sample blocks, and unity gain around `~0.25 RMS` nominal bus level.",
        "- Place `fi.dcblocker` after any asymmetric saturation/waveshaper.",
        "",
        "## 2. Required & Recommended `declare` Headers",
    ]
    for h in spec["declare_headers"]:
        lines.append(f"- `declare {h['key']} {h['example']};` ({h['required']}) — {h['notes']}")

    lines.extend(["", "## 3. Pedal Knob Bracket Syntax"])
    for k in spec["knob_tags"]:
        lines.append(f"- `{k['tag']}` — Example: `{k['example']}` — {k['notes']}")

    lines.extend([
        "",
        "## 4. Hardware Limits (TI TMS320C674x / MS Plus)",
        f"- Sample rate: `{HARDWARE_LIMITS['sample_rate_hz']} Hz`, block size: `{HARDWARE_LIMITS['block_size_samples']}` samples",
        f"- Fast state (`instance[2]`): `<= {HARDWARE_LIMITS['max_state_bytes']} bytes`",
        f"- External SDRAM (`instance[3]`): `<= {HARDWARE_LIMITS['max_sdram_bytes']} bytes`",
        f"- Total DSP budget: `{HARDWARE_LIMITS['dsp_budget_units']}` units (keep single effects well under 100 units when possible)",
        "- **Power-of-two delays only**: every `de.delay(N, ...)` / `de.fdelay(N, ...)` MUST use a power-of-two `N` (`512`, `1024`, `2048`, `4096`, `8192`, `16384`, `32768`) to avoid integer modulo `CALLP`.",
        "- **No `hbargraph`/`vbargraph`**, **no raw C FFI (`ffunction`/`fvariable`/`fconstant`)**, and **no external imports** beyond `stdfaust.lib` and `pedal.lib`.",
        "",
        "## 5. Supported Modules & `pedal.lib` Helpers",
    ])
    for r in spec["allowed"]:
        lines.append(f"- `{r['fn']}` [{r['status']}]: {r['notes']}")

    lines.extend(["", "## 6. Blocked / Unsupported Constructs (NEVER USE)"])
    for r in spec["blocked"]:
        lines.append(f"- `{r['fn']}` [{r['status']}]: {r['notes']}")

    lines.extend(["", "## 7. Verified Starter Templates"])
    for tpl in spec["templates"]:
        lines.extend([
            "",
            f"### {tpl['name']} (`{tpl['id']}`)",
            tpl.get("description", ""),
            "```faust",
            tpl["dsp_code"].rstrip(),
            "```",
        ])

    lines.extend([
        "",
        "## 8. Complete `pedal.lib` Source",
        "```faust",
        pedal_lib_text.rstrip(),
        "```",
        "",
    ])
    return "\n".join(lines)


def build_studio_docs() -> dict[str, Path]:
    STUDIO_DIST_DIR.mkdir(parents=True, exist_ok=True)
    pedal_lib_text = PEDAL_LIB_PATH.read_text(encoding="utf-8-sig") if PEDAL_LIB_PATH.is_file() else ""
    effects = _collect_static_effects()

    spec = {
        "schema_version": 1,
        "hardware_limits": HARDWARE_LIMITS,
        "declare_headers": DECLARE_HEADERS,
        "knob_tags": KNOB_TAGS,
        "allowed": ALLOWED_ROWS,
        "blocked": BLOCKED_ROWS,
        "pedal_lib_symbols": _extract_pedal_lib_symbols(pedal_lib_text),
        "templates": TEMPLATES,
    }

    spec_path = STUDIO_DIST_DIR / "faust-spec.json"
    zoom_out = STUDIO_DIST_DIR / "pedal.lib"
    templates_path = STUDIO_DIST_DIR / "templates.json"
    effects_path = STUDIO_DIST_DIR / "effects.json"
    llms_path = WEB_DIR / "llms.txt"
    llms_full_path = WEB_DIR / "llms-full.txt"

    spec_path.write_text(json.dumps(spec, indent=2) + "\n", encoding="utf-8")
    zoom_out.write_text(pedal_lib_text, encoding="utf-8")
    templates_path.write_text(json.dumps({"templates": TEMPLATES}, indent=2) + "\n", encoding="utf-8")
    effects_path.write_text(json.dumps({"effects": effects}, indent=2) + "\n", encoding="utf-8")
    llms_path.write_text(_build_llms_txt(), encoding="utf-8")
    llms_full_path.write_text(_build_llms_full_txt(spec, pedal_lib_text), encoding="utf-8")

    return {
        "spec": spec_path,
        "pedal_lib": zoom_out,
        "templates": templates_path,
        "effects": effects_path,
        "llms": llms_path,
        "llms_full": llms_full_path,
    }


def main() -> int:
    outputs = build_studio_docs()
    print(
        f"Generated Studio static docs & agent spec: "
        f"{outputs['llms'].name}, {outputs['llms_full'].name}, "
        f"dist/studio/faust-spec.json ({len(ALLOWED_ROWS)} allowed, {len(BLOCKED_ROWS)} blocked)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
