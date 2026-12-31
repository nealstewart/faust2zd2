"""Multi-rate (1x/2x/8x) sample-rate drift and Nyquist chirp aliasing verifier.

Single source of truth shared by:
  - CLI: `faust2zd2 check aliasing` (`tools/check_aliasing.py`)
  - Studio Stage 2: `POST /api/verify` (`faust2zd2/server/`)
"""

from __future__ import annotations

import array
import cmath
import ctypes
from dataclasses import asdict, dataclass, field
import hashlib
import math
import os
from pathlib import Path
import re
import shutil
import statistics
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

FS = 44100.0
FS_INT = 44100
F_START = 1000.0
F_END = 8000.0
CHIRP_SAMPLES = 66150  # 1.5 s sweep
WARMUP_SAMPLES = 2048
DRIFT_SAMPLES = 40960  # ~929 ms so long delays (<= 740 ms) + si.smoo settle before the final 4096-sample FFT window
FIR_HALF_BASE = 64
AMP = 0.34  # ~0.24 RMS nominal Zoom bus level
N_FFT = 1024
HOP = 512

DRIVE_KNOB_NAMES = ("Dist", "Drive", "Gain", "Fuzz", "Fold", "Trim", "Sat", "Crush")

_INTENTIONAL_ALIAS_RE = re.compile(
    r'^\s*declare\s+zd2_intentional_aliasing\s+"(true|yes|1)"\s*;',
    re.MULTILINE | re.IGNORECASE,
)


def _get_override_dir() -> Path:
    work = os.environ.get("STOMPHACKS_WORK_DIR")
    if work:
        return Path(work).expanduser().resolve() / "_aliasing_overrides"
    if (ROOT / "pyproject.toml").is_file():
        return ROOT / ".zig-cache" / "faust_aliasing_overrides"
    return Path.cwd() / ".zig-cache" / "faust_aliasing_overrides"


def has_intentional_aliasing_decl(dsp_code_or_path: str | Path) -> bool:
    """Return True if `.dsp` code or file declares `declare zd2_intentional_aliasing "true";`."""
    if isinstance(dsp_code_or_path, Path):
        if not dsp_code_or_path.is_file():
            return False
        text = dsp_code_or_path.read_text(encoding="utf-8", errors="ignore")
    else:
        text = str(dsp_code_or_path or "")
    return bool(_INTENTIONAL_ALIAS_RE.search(text))


@dataclass(slots=True)
class AliasingReport:
    """Structured 1x/2x/4x SR-invariance, 1x/2x imaging preservation, and 1x/8x chirp aliasing result."""

    name: str
    passed: bool
    status: str  # pass | warn | fail
    statuses: list[str] = field(default_factory=list)
    is_intentional: bool = False
    aliasing_computed: bool = True
    sr_drift_db: float = -99.0
    sr_drift_2x_db: float = -99.0
    sr_drift_4x_db: float = -99.0
    imaging_1x_db: float | None = None
    imaging_2x_db: float | None = None
    imaging_4x_db: float | None = None
    imaging_drift_db: float | None = None
    mean_alias_db: float | None = -99.0
    peak_alias_db: float | None = -99.0
    peak_freq_hz: float | None = 0.0
    heavy_sr_drift_db: float | None = None
    heavy_mean_alias_db: float | None = None
    heavy_peak_alias_db: float | None = None
    heavy_peak_freq_hz: float | None = None
    worst_mode: str | None = None
    threshold_db: float = -40.0
    max_sr_drift_db: float = -20.0
    max_imaging_drift_db: float = 2.0
    summary: str = ""
    suggestion: str | None = None

    def to_dict(self) -> dict:
        return asdict(self)


# Self-contained freestanding math & sh_* intrinsics for Zig DLL/.so builds
# (double-backed transcendentals keep `1 - exp(-2*pi*fc/SR)` accurate up to 352.8 kHz).
_FREESTANDING_MATH_C = r"""
#ifndef min
#define min(a, b) (((a) < (b)) ? (a) : (b))
#endif
#ifndef max
#define max(a, b) (((a) > (b)) ? (a) : (b))
#endif
static inline float sh_fabsf(float x) { return (x < 0.0f) ? -x : x; }
static inline float sh_minf(float a, float b) { return (a < b) ? a : b; }
static inline float sh_maxf(float a, float b) { return (a > b) ? a : b; }
static inline float sh_clipf(float x, float lo, float hi) { return sh_minf(sh_maxf(x, lo), hi); }
static inline float sh_rcp(float x) {
    float ax = sh_fabsf(x);
    return ((x < 0.0f) ? -1.0f : 1.0f) / (ax < 1.0e-18f ? 1.0e-18f : ax);
}
static inline float sh_rcp_pos(float d) { return 1.0f / (d > 1.0e-18f ? d : 1.0e-18f); }
static inline float sh_floorf(float x) { int i = (int)x; float f = (float)i; return (f > x) ? (f - 1.0f) : f; }
static inline float sh_ceilf(float x)  { int i = (int)x; float f = (float)i; return (f < x) ? (f + 1.0f) : f; }
static inline float sh_roundf(float x) { return sh_floorf(x + 0.5f); }
static inline float sh_fmodf(float x, float y) { return x - (float)((int)(x * sh_rcp(y))) * y; }
static inline float sh_sqrtf(float x) {
    if (!(x > 1.0e-18f)) return 0.0f;
    union { float f; uint32_t u; } v = { x };
    v.u = 0x5f3759dfu - (v.u >> 1);
    float r = v.f;
    r = r * (1.5f - 0.5f * x * r * r);
    r = r * (1.5f - 0.5f * x * r * r);
    return x * r;
}
static inline float sh_tanhf(float x)  {
    float c = sh_clipf(x, -3.0f, 3.0f), c2 = c * c;
    return c * (27.0f + c2) / (27.0f + 9.0f * c2);
}
static inline float ta_expf(float x) {
    double xd = (double)x;
    if (xd < -80.0) return 0.0f;
    if (xd > 80.0) xd = 80.0;
    double t = xd * 1.4426950408889634;
    int i = (int)(t >= 0.0 ? (t + 0.5) : (t - 0.5));
    double r = (t - (double)i) * 0.6931471805599453;
    double p = 1.0 + r * (1.0 + r * (0.5 + r * (0.16666666666666666
             + r * (0.041666666666666664 + r * (0.008333333333333333 + r * 0.001388888888888889)))));
    union { uint64_t u; double d; } sc;
    sc.u = (uint64_t)(i + 1023) << 52;
    return (float)(p * sc.d);
}
static inline float ta_logf(float x) {
    if (!(x > 1.0e-37f)) return -85.0f;
    union { double d; uint64_t u; } v;
    v.d = (double)x;
    int e = (int)((v.u >> 52) & 0x7ffu) - 1023;
    v.u = (v.u & 0x000fffffffffffffull) | 0x3ff0000000000000ull;
    double m = v.d;
    if (m > 1.4142135623730951) { m *= 0.5; e += 1; }
    double u = (m - 1.0) / (m + 1.0), u2 = u * u;
    return (float)(2.0 * u * (1.0 + u2 * (0.3333333333333333 + u2 * (0.2 + u2 * 0.14285714285714285)))
                 + (double)e * 0.6931471805599453);
}
static inline float sh_log10f(float x) { return ta_logf(x) * 0.4342944819f; }
static inline float ta_powf(float a, float b) { return (a <= 0.0f) ? 0.0f : ta_expf(b * ta_logf(a)); }
static inline float ta_sinf(float x) {
    double xd = (double)x;
    long long k = (long long)((xd * 0.15915494309189535) + (xd >= 0.0 ? 0.5 : -0.5));
    double r = xd - (double)k * 6.283185307179586;
    if (r > 1.5707963267948966) r = 3.141592653589793 - r;
    else if (r < -1.5707963267948966) r = -3.141592653589793 - r;
    double r2 = r * r;
    return (float)(r * (1.0 - r2 * (0.16666666666666666 - r2 * (0.008333333333333333
             - r2 * (0.0001984126984126984 - r2 * 2.7557319223985893e-6)))));
}
static inline float ta_cosf(float x) { return ta_sinf(x + 1.5707963267948966f); }
static inline float sh_sinf(float x) { return ta_sinf(x); }
static inline float sh_cosf(float x) { return ta_cosf(x); }
static inline float ta_tanf(float x) {
    float c = ta_cosf(x);
    if (c > -1.0e-7f && c < 1.0e-7f) c = (c < 0.0f) ? -1.0e-7f : 1.0e-7f;
    return ta_sinf(x) / c;
}
static inline float sh_atanf(float x) {
    float ax = sh_fabsf(x), z = (ax > 1.0f) ? (1.0f / ax) : ax, z2 = z * z;
    float a = z * (0.9998660f + z2 * (-0.3302995f + z2 * (0.1801410f + z2 * (-0.0851330f + z2 * 0.0208351f))));
    if (ax > 1.0f) a = 1.570796327f - a;
    return (x < 0.0f) ? -a : a;
}
static inline float sh_atan2f(float y, float x) {
    if (x > 0.0f) return sh_atanf(y / x);
    if (x < 0.0f) return sh_atanf(y / x) + ((y >= 0.0f) ? 3.141592653f : -3.141592653f);
    return (y > 0.0f) ? 1.570796327f : ((y < 0.0f) ? -1.570796327f : 0.0f);
}
"""

_C_MATH_SUBS = (
    ("fmaxf", "sh_maxf"), ("fminf", "sh_minf"), ("fabsf", "sh_fabsf"),
    ("expf", "ta_expf"), ("powf", "ta_powf"), ("sqrtf", "sh_sqrtf"),
    ("floorf", "sh_floorf"), ("ceilf", "sh_ceilf"), ("roundf", "sh_roundf"),
    ("fmodf", "sh_fmodf"), ("tanf", "ta_tanf"), ("sinf", "ta_sinf"),
    ("cosf", "ta_cosf"), ("atanf", "sh_atanf"), ("atan2f", "sh_atan2f"),
    ("logf", "ta_logf"), ("log10f", "sh_log10f"), ("tanhf", "sh_tanhf"),
)


def _fft_inplace(a: list[complex]) -> list[complex]:
    n = len(a)
    j = 0
    for i in range(1, n):
        bit = n >> 1
        while j & bit:
            j ^= bit
            bit >>= 1
        j ^= bit
        if i < j:
            a[i], a[j] = a[j], a[i]
    length = 2
    while length <= n:
        wlen = cmath.rect(1.0, -2.0 * math.pi / length)
        half = length >> 1
        for i in range(0, n, length):
            w = 1.0 + 0.0j
            for k in range(half):
                u = a[i + k]
                v = a[i + k + half] * w
                a[i + k] = u + v
                a[i + k + half] = u - v
                w *= wlen
        length <<= 1
    return a


def _bh_window(n: int) -> list[float]:
    return [
        0.35875
        - 0.48829 * math.cos(2.0 * math.pi * i / (n - 1))
        + 0.14128 * math.cos(4.0 * math.pi * i / (n - 1))
        - 0.01168 * math.cos(6.0 * math.pi * i / (n - 1))
        for i in range(n)
    ]


_SIGNAL_CACHE: dict[tuple[str, int], ctypes.Array] = {}
_FIR_CACHE: dict[int, ctypes.Array] = {}


def _get_stimulus(kind: str, ovs: int) -> ctypes.Array:
    """Build time-aligned oversampled test signals once per (kind, ovs)."""
    key = (kind, ovs)
    if key in _SIGNAL_CACHE:
        return _SIGNAL_CACHE[key]

    sr = FS * ovs
    n_base = DRIFT_SAMPLES if kind in ("drift", "transient") else (WARMUP_SAMPLES + CHIRP_SAMPLES)
    total_hi = (n_base + 2 * FIR_HALF_BASE) * ovs
    buf = array.array("f", [0.0]) * total_hi

    if kind in ("drift", "transient"):
        # Deterministic periodic Schroeder-phase broadband multisine synthesized via IFFT at
        # exact physical frequencies `k * (44100 / 4096)` so 1x, 2x, and 4x sample the exact
        # same band-limited continuous waveform with dense energy in every 1/3-octave band.
        n_per = 4096 * ovs
        bin_hz = FS / 4096.0
        if kind == "drift":
            # Pink broadband multisine (30 Hz..6 kHz): dense energy in every 1/3-octave band
            # while staying below 1x near-Nyquist filter warping and vintage ZOH Nyquists.
            k_lo, k_hi, target_rms = int(round(30.0 / bin_hz)), int(round(6000.0 / bin_hz)), 0.22
        else:
            # Hot broadband steep-edge burst (1.2..7.0 kHz, RMS 0.62, peak ~1.13, slope ~0.98/sample)
            # to catch unscaled nonlinear slew limiters without comb-null sensitivity or Nyquist warping.
            k_lo, k_hi, target_rms = int(round(1200.0 / bin_hz)), int(round(7000.0 / bin_hz)), 0.62
        n_active = k_hi - k_lo + 1
        spec = [0.0j] * n_per
        for idx_k, k in enumerate(range(k_lo, k_hi + 1)):
            ph = math.pi * idx_k * (idx_k + 1) / n_active
            # Pink weighting (`1/sqrt(k)`) on `"drift"` gives equal energy in every 1/3-octave band;
            # flat weighting on `"transient"` maximizes high-frequency slew rate (`> 1.1/sample`).
            mag = (1.0 / math.sqrt(k)) if kind == "drift" else 1.0
            val = cmath.rect(mag, ph)
            spec[k] = val
            spec[n_per - k] = val.conjugate()
        # IFFT via conjugate-FFT-conjugate: `ifft(X) = conj(fft(conj(X))) / N`
        spec = [z.conjugate() for z in spec]
        _fft_inplace(spec)
        per = [z.real / n_per for z in spec]
        rms = math.sqrt(sum(v * v for v in per) / n_per)
        scale = target_rms / max(rms, 1e-12)
        per = [v * scale for v in per]
        for i in range(total_hi):
            buf[i] = per[i % n_per]
    else:
        warm_hi = (WARMUP_SAMPLES + FIR_HALF_BASE) * ovs
        dur = CHIRP_SAMPLES / FS
        rate = (F_END - F_START) / dur
        ph_end0 = 2.0 * math.pi * (F_START * dur + 0.5 * rate * dur * dur)
        for i in range(total_hi):
            if i < warm_hi:
                ph = 2.0 * math.pi * F_START * (i - warm_hi) / sr
            else:
                t = (i - warm_hi) / sr
                if t <= dur:
                    ph = 2.0 * math.pi * (F_START * t + 0.5 * rate * t * t)
                else:
                    ph = ph_end0 + 2.0 * math.pi * F_END * (t - dur)
            buf[i] = AMP * math.sin(ph)

    c_arr = (ctypes.c_float * total_hi).from_buffer(buf)
    c_arr._backing = buf  # type: ignore[attr-defined]
    _SIGNAL_CACHE[key] = c_arr
    return c_arr


def _get_sinc_fir(ovs: int) -> ctypes.Array:
    """Build 4-term Blackman-Harris windowed-sinc 20 kHz LPF taps once per ovs."""
    if ovs in _FIR_CACHE:
        return _FIR_CACHE[ovs]
    half = FIR_HALF_BASE * ovs
    length = 2 * half + 1
    fc_norm = 20000.0 / (FS * ovs)
    win = _bh_window(length)
    taps = [
        (2.0 * fc_norm if k == 0 else math.sin(2.0 * math.pi * fc_norm * k) / (math.pi * k)) * win[i]
        for i, k in enumerate(range(-half, half + 1))
    ]
    inv = 1.0 / sum(taps)
    buf = array.array("f", (t * inv for t in taps))
    c_arr = (ctypes.c_float * length).from_buffer(buf)
    c_arr._backing = buf  # type: ignore[attr-defined]
    _FIR_CACHE[ovs] = c_arr
    return c_arr


def _setup_faust_overrides(override_dir: Path | None = None) -> Path:
    """Write test-time shadow `platform.lib`, `noises.lib`, and `pedal.lib`."""
    ov_dir = override_dir or _get_override_dir()
    (ov_dir / "gen_dsp").mkdir(parents=True, exist_ok=True)

    (ov_dir / "platform.lib").write_text(
        "SR = max(1.0, fconstant(int fSamplingFreq, <math.h>));\n"
        "BS = min(16384.0, max(1.0, fvariable(int count, <math.h>)));\n"
        "tablesize = 1 << 16;\n",
        encoding="utf-8",
    )

    (ov_dir / "noises.lib").write_text(
        "randomseed = 0;\n"
        "noise = 0.0;\n"
        "multirandom(N) = par(i, N, 0);\n"
        "multinoise(N) = par(i, N, 0.0);\n"
        "noises(N, i) = 0.0;\n"
        "dnoise(t, sx) = 0.0;\n"
        "lfnoise0(f) = 0.0;\n"
        "lfnoiseN(N, f) = 0.0;\n"
        "lfnoise(f) = 0.0;\n"
        "pink_noise = 0.0;\n"
        "pink_noise_vm(N) = 0.0;\n"
        "gnoise(N) = 0.0;\n"
        "sparse_noise(f) = 0.0;\n"
        "velvet_noise(a, f) = 0.0;\n"
        "colored_noise(N, b) = 0.0;\n",
        encoding="utf-8",
    )

    stomp_dir = ov_dir / "stomp_overrides"
    stomp_dir.mkdir(parents=True, exist_ok=True)
    (stomp_dir / "noises.lib").write_text(
        "randomseed = 0;\n"
        "noise = ((+(1) ~ _) * 0.61803398875) : (\\(x).(x - floor(x)));\n"
        "multirandom(N) = par(i, N, 0);\n"
        "multinoise(N) = par(i, N, noise);\n"
        "noises(N, i) = noise;\n"
        "dnoise(t, sx) = 0.0;\n"
        "lfnoise0(f) = 0.0;\n"
        "lfnoiseN(N, f) = 0.0;\n"
        "lfnoise(f) = 0.0;\n"
        "pink_noise = 0.0;\n"
        "pink_noise_vm(N) = 0.0;\n"
        "gnoise(N) = 0.0;\n"
        "sparse_noise(f) = 0.0;\n"
        "velvet_noise(a, f) = 0.0;\n"
        "colored_noise(N, b) = 0.0;\n",
        encoding="utf-8",
    )

    from .target_resolver import default_effects_dir

    pedal_lib_path = default_effects_dir() / "pedal.lib"
    if not pedal_lib_path.is_file():
        pedal_lib_path = Path(__file__).resolve().parent / "lib" / "pedal.lib"
    if not pedal_lib_path.is_file():
        pedal_lib_path = ROOT / "effects" / "pedal.lib"
    zoom_src = pedal_lib_path.read_text(encoding="utf-8")
    zoom_src = zoom_src.replace(
        "pd_fsw_active = 1.0;",
        "pd_fsw_active = (((+(1) ~ _) % max(1, int(0.24 * ma.SR))) >= int(0.06 * ma.SR));",
    )
    zoom_src = zoom_src.replace(
        "        env_fast = pd_ema(0.045, peak);       // ~0.5 ms transient detector\n"
        "        env_slow = pd_ema(0.00055, env_fast); // ~41 ms body/sustain baseline",
        "        env_fast = pd_ema(1.0 - exp(-1.0 / (0.001 * 0.50 * ma.SR)), peak);\n"
        "        env_slow = pd_ema(1.0 - exp(-1.0 / (0.001 * 41.2 * ma.SR)), env_fast);",
    )
    (ov_dir / "pedal_config.lib").write_text("PD_BUF_SCALE = 8;\n", encoding="utf-8")
    zoom_src = zoom_src.replace(
        "PD_RING_SIZE = 4096 * PD_BUF_SCALE;",
        "PD_RING_SIZE = 65536;",
    )
    zoom_src = zoom_src.replace(
        "        comb(n, x) = (+(x) : de.delay(2048, n) : *(1.0 - d) + (*(d) ~ _)) ~ *(g);\n"
        "        apf(n, x)  = fi.allpass_comb(1024, n, 0.5, x);",
        "        sc_n(n)    = int(floor(n * (ma.SR / 44100.0) + 0.5));\n"
        "        comb(n, x) = (+(x) : de.delay(32768, sc_n(n)) : *(1.0 - d) + (*(d) ~ _)) ~ *(g);\n"
        "        apf(n, x)  = fi.allpass_comb(16384, sc_n(n), 0.5, x);",
    )
    (ov_dir / "pedal.lib").write_text(zoom_src, encoding="utf-8")
    return ov_dir


def _widen_delay_caps_for_8x(src: str) -> str:
    """Widen 1x-sized delay ring capacities by 8x for desktop 352.8 kHz oversampled tests."""

    def _widen_int(raw_n: int) -> int:
        if raw_n <= 0 or raw_n >= 262144:
            return raw_n
        nxt_p2 = 1 << (raw_n - 1).bit_length()
        if raw_n == nxt_p2:
            scaled = raw_n * 8
        else:
            p2 = 1 << raw_n.bit_length()
            diff = p2 - raw_n
            scaled = (p2 * 8 - diff) if diff <= 4 else raw_n * 8
        return min(scaled, 262144)

    int_consts = {
        m.group(1): int(m.group(2))
        for m in re.finditer(r"^\s*([A-Za-z_]\w*)\s*=\s*(\d+)\s*;", src, flags=re.MULTILINE)
    }

    def _scale_cap(m: re.Match[str]) -> str:
        prefix, tok = m.group(1), m.group(2)
        if tok.isdigit():
            raw_n = int(tok)
        elif tok in int_consts:
            raw_n = int_consts[tok]
        else:
            return m.group(0)
        return f"{prefix}({_widen_int(raw_n)},"

    out = re.sub(r"\b(de\.f?delay[0-9a-z]*)\(\s*([A-Za-z_]\w*|\d+)\s*,", _scale_cap, src)
    out = re.sub(r"\b(fi\.allpass_f?comb)\(\s*([A-Za-z_]\w*|\d+)\s*,", _scale_cap, out)
    return out


def compile_dsp_aliasing_runner(
    dsp_src: str,
    *,
    name: str = "draft",
    search_dirs: list[Path] | None = None,
    helper_h: str = "",
):
    """Compile arbitrary Faust `.dsp` code into a native multi-SR DLL/.so runner."""
    from .c_harness import compile_c_to_dll
    from .target_resolver import default_effects_dir

    faust_bin = shutil.which("faust")
    if not faust_bin and os.name == "nt":
        for cand in (
            Path(r"C:\Program Files\Faust\bin\faust.exe"),
            Path(r"C:\Program Files (x86)\Faust\bin\faust.exe"),
        ):
            if cand.is_file():
                faust_bin = str(cand)
                break
    if not faust_bin:
        raise RuntimeError("Faust compiler (`faust`) is not installed or not on PATH.")

    ov_dir = _setup_faust_overrides()
    safe_sym = re.sub(r"[^A-Za-z0-9_]", "_", name.strip()) or "draft"
    cn = f"alias_{safe_sym}"
    is_stomp = "pd_fsw_active" in dsp_src
    test_dsp_src = _widen_delay_caps_for_8x(dsp_src)
    lib_hashes: list[str] = []
    for imp in sorted(set(re.findall(r'import\(\s*"([^"]+\.lib)"\s*\)', dsp_src))):
        if imp in ("stdfaust.lib", "pedal.lib", "pedal_config.lib"):
            continue
        for cand_dir in [*(search_dirs or []), default_effects_dir(), ROOT / "effects"]:
            cand = cand_dir / imp
            if cand.is_file():
                lib_hashes.append(f"{imp}:{hashlib.sha256(cand.read_bytes()).hexdigest()[:12]}")
                break
    h_tag = hashlib.sha256(
        (test_dsp_src + "\0" + helper_h + "\0" + "|".join(lib_hashes) + ("\0v7s" if is_stomp else "\0v7")).encode(
            "utf-8"
        )
    ).hexdigest()[:12]
    c_path = ov_dir / "gen_dsp" / f"{cn}_{h_tag}.c"

    if not (c_path.is_file() and c_path.stat().st_size > 0):
        with tempfile.TemporaryDirectory(prefix="zfx_alias_") as tmp:
            dsp_file = Path(tmp) / f"{safe_sym}.dsp"
            dsp_file.write_text(test_dsp_src, encoding="utf-8")
            inc_args: list[str] = []
            for d in (search_dirs or []):
                if d.is_dir():
                    inc_args += ["-I", str(d)]
            eff_root = default_effects_dir()
            if eff_root.is_dir():
                inc_args += ["-I", str(eff_root)]
            if (ROOT / "effects").is_dir() and (ROOT / "effects").resolve() != eff_root.resolve():
                inc_args += ["-I", str(ROOT / "effects")]
            if is_stomp:
                inc_args += ["-I", str(ov_dir / "stomp_overrides")]
            inc_args += ["-I", str(ov_dir)]
            res = subprocess.run(
                [faust_bin, "-lang", "c", "-cn", cn, "-o", str(c_path), *inc_args, str(dsp_file)],
                capture_output=True,
                text=True,
            )
            if res.returncode != 0:
                c_path.unlink(missing_ok=True)
                raise RuntimeError(f"faust failed on {name}:\n{res.stderr or res.stdout}")

    raw_c = c_path.read_text("utf-8")

    # Parse UI sliders to normalize `[curve:stock_vol]` Level knobs, locate primary drive knob,
    # and identify discrete `[values:A|B|...]` selector controls for optional mode sweeping.
    stock_vol = set(re.findall(r'hslider\(\s*"(?:\[[^\]]+\])?([^"\[]+)[^\"]*\[curve:stock_vol\]', dsp_src))
    values_map: dict[str, list[str]] = {}
    for vm in re.finditer(r'hslider\(\s*"(?:\[[^\]]+\])?([^"\[]+)[^\"]*\[values:([^\]]+)\]', dsp_src):
        vname = vm.group(1).strip()
        vlabels = [lbl.strip() for lbl in vm.group(2).split("|") if lbl.strip()]
        if len(vlabels) >= 2:
            values_map[vname] = vlabels

    parse_f = lambda s: float(re.sub(r"\(\s*FAUSTFLOAT\s*\)", "", s).strip().rstrip("fF"))
    sliders: dict[str, tuple[str, float, float, float, bool]] = {}
    for m in re.finditer(
        r'addHorizontalSlider\([^,]+,\s*"([^"]+)",\s*&dsp->(\w+),\s*([^,]+),\s*([^,]+),\s*([^,]+),',
        raw_c,
    ):
        clean = re.sub(r"\[[^\]]*\]", "", m.group(1)).strip()
        init_v, min_v, max_v = parse_f(m.group(3)), parse_f(m.group(4)), parse_f(m.group(5))
        is_sv = (clean in stock_vol) or (clean == "Level" and max_v == 100.0 and init_v == 80.0)
        sliders[clean] = (m.group(2), init_v, min_v, max_v, is_sv)

    mode_controls: list[tuple[str, int, list[float], list[str]]] = []
    mode_switch_cases: list[str] = []
    for clean, labels in values_map.items():
        if clean in sliders:
            fld, _iv, min_v, max_v, _isv = sliders[clean]
            n_vals = len(labels)
            step = (max_v - min_v) / max(1, n_vals - 1)
            vals = [min_v + i * step for i in range(n_vals)]
            idx = len(mode_controls)
            mode_controls.append((clean, idx, vals, labels))
            mode_switch_cases.append(f"        case {idx}: g_dsp.{fld} = mode_val; break;")

    drive_name = next((n for n in DRIVE_KNOB_NAMES if n in sliders), None)
    overrides = [f"    g_dsp.{fld} = 1.0f;" for fld, *_, is_sv in sliders.values() if is_sv]
    if drive_name:
        dfield, _, dmin, dmax, _ = sliders[drive_name]
        overrides.append(f"    if (heavy) g_dsp.{dfield} = {dmin + 0.85 * (dmax - dmin):.6f}f;")
    if mode_switch_cases:
        overrides.append("    switch (mode_idx) {\n" + "\n".join(mode_switch_cases) + "\n        default: break;\n    }")

    faust_c = re.sub(r'#include\s*(?:<(?:math|stdlib)\.h>|"helpers\.h")', "", raw_c)
    for fn_name, repl in _C_MATH_SUBS:
        faust_c = re.sub(rf"\b{fn_name}\b(?=\s*\()", repl, faust_c)
    for pat in (rf"{cn}\*\s+new{cn}\(\)\s*\{{[^}}]*\}}", rf"void\s+delete{cn}\([^)]*\)\s*\{{[^}}]*\}}"):
        faust_c = re.sub(pat, "", faust_c)
    for pat in (rf"void\s+metadata{cn}\([^)]*\)\s*\{{.*?\n\}}", rf"void\s+buildUserInterface{cn}\([^)]*\)\s*\{{.*?\n\}}"):
        faust_c = re.sub(pat, "", faust_c, flags=re.S)

    overrides_c = "\n".join(overrides)
    max_hi = (WARMUP_SAMPLES + CHIRP_SAMPLES + 2 * FIR_HALF_BASE) * 8

    has_extra_state = "SH_EXTRA_STATE_WORDS" in helper_h
    extra_state_decl = (
        "typedef struct { sh_extra_state_t extra; } _sh_pstate_t;\n"
        "static _sh_pstate_t g_pstate_storage;\n"
        "static _sh_pstate_t *const pstate = &g_pstate_storage;\n"
        if has_extra_state
        else ""
    )
    extra_state_init = "    sh_extra_state_init(&g_pstate_storage.extra);\n" if has_extra_state else ""
    export_attr = "__declspec(dllexport)" if os.name == "nt" else '__attribute__((visibility("default")))'

    wrapper = f"""
#include <stddef.h>
#include <stdint.h>
typedef float FAUSTFLOAT;

static uint8_t g_sig0_pool[262144];
static size_t g_sig0_pos = 0;
static inline void *calloc(size_t n, size_t sz) {{
    size_t bytes = (n * sz + 15u) & ~(size_t)15u;
    if (g_sig0_pos + bytes > sizeof(g_sig0_pool)) return (void *)0;
    uint8_t *p = g_sig0_pool + g_sig0_pos;
    g_sig0_pos += bytes;
    for (size_t i = 0; i < bytes; i++) p[i] = 0;
    return (void *)p;
}}
static inline void free(void *p) {{ (void)p; }}

{_FREESTANDING_MATH_C}
{helper_h}
{extra_state_decl}
{faust_c}

static {cn} g_dsp;
static float g_outL[{max_hi}];
static float g_outR[{max_hi}];

{export_attr} void run_dsp(
    int sr, int ovs, int heavy, int mode_idx, float mode_val,
    const float *in_hi, int n_hi,
    const float *fir, int fir_half,
    float *out_base_l, float *out_base_r, int n_base
) {{
    (void)mode_idx; (void)mode_val;
    g_sig0_pos = 0;
{extra_state_init}    init{cn}(&g_dsp, sr);
{overrides_c}

    FAUSTFLOAT *ins[2], *outs[2];
    for (int pos = 0; pos < n_hi; pos += 4096) {{
        int blk = (n_hi - pos > 4096) ? 4096 : (n_hi - pos);
        ins[0] = (FAUSTFLOAT *)(in_hi + pos);
        ins[1] = (FAUSTFLOAT *)(in_hi + pos);
        outs[0] = g_outL + pos;
        outs[1] = g_outR + pos;
        compute{cn}(&g_dsp, blk, ins, outs);
    }}

    if (ovs == 1) {{
        for (int n = 0; n < n_base; n++) {{
            out_base_l[n] = g_outL[n + {FIR_HALF_BASE}];
            if (out_base_r) out_base_r[n] = g_outR[n + {FIR_HALF_BASE}];
        }}
    }} else {{
        int taps = 2 * fir_half + 1;
        for (int n = 0; n < n_base; n++) {{
            int center = (n + {FIR_HALF_BASE}) * ovs + fir_half;
            float acc_l = 0.0f;
            float acc_r = 0.0f;
            for (int k = 0; k < taps; k++) {{
                int idx = center - k;
                if ((unsigned)idx < (unsigned)n_hi) {{
                    float w = fir[k];
                    acc_l += w * g_outL[idx];
                    if (out_base_r) acc_r += w * g_outR[idx];
                }}
            }}
            out_base_l[n] = acc_l;
            if (out_base_r) out_base_r[n] = acc_r;
        }}
    }}
}}
"""
    lib = compile_c_to_dll(wrapper)
    fn = lib.run_dsp
    fn.argtypes = [
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_float,
        ctypes.POINTER(ctypes.c_float),
        ctypes.c_int,
        ctypes.POINTER(ctypes.c_float),
        ctypes.c_int,
        ctypes.POINTER(ctypes.c_float),
        ctypes.POINTER(ctypes.c_float),
        ctypes.c_int,
    ]
    fn.restype = None
    fn.mode_controls = mode_controls  # type: ignore[attr-defined]
    return fn


def compile_slug_aliasing_runner(slug: str):
    """Compile `effects/<slug>/<slug>.dsp` into a native multi-SR DLL/.so runner."""
    from .target_resolver import default_effects_dir

    eff_dir = default_effects_dir() / slug
    dsp_path = eff_dir / f"{slug}.dsp"
    dsp_src = dsp_path.read_text("utf-8")
    helper_h = (eff_dir / "helpers.h").read_text("utf-8") if (eff_dir / "helpers.h").is_file() else ""
    return compile_dsp_aliasing_runner(dsp_src, name=slug, search_dirs=[eff_dir, eff_dir.parent], helper_h=helper_h)


def _run(fn, kind: str, ovs: int, heavy: bool, mode_idx: int = -1, mode_val: float = 0.0) -> list[float]:
    stim = _get_stimulus(kind, ovs)
    n_base = DRIFT_SAMPLES if kind in ("drift", "transient") else (WARMUP_SAMPLES + CHIRP_SAMPLES)
    fir = _get_sinc_fir(ovs) if ovs > 1 else None
    fir_half = FIR_HALF_BASE * ovs if ovs > 1 else 0
    out_l = (ctypes.c_float * n_base)()
    fn(FS_INT * ovs, ovs, int(heavy), int(mode_idx), float(mode_val), stim, len(stim), fir, fir_half, out_l, None, n_base)
    res = list(out_l)
    if not all(math.isfinite(v) for v in res):
        raise RuntimeError(f"Non-finite (NaN/Inf) output at {ovs}x ({FS_INT * ovs} Hz, kind={kind}, heavy={heavy})")
    return res


def _run_stereo(
    fn, kind: str, ovs: int, heavy: bool, mode_idx: int = -1, mode_val: float = 0.0
) -> tuple[list[float], list[float]]:
    stim = _get_stimulus(kind, ovs)
    n_base = DRIFT_SAMPLES if kind in ("drift", "transient") else (WARMUP_SAMPLES + CHIRP_SAMPLES)
    fir = _get_sinc_fir(ovs) if ovs > 1 else None
    fir_half = FIR_HALF_BASE * ovs if ovs > 1 else 0
    out_l = (ctypes.c_float * n_base)()
    out_r = (ctypes.c_float * n_base)()
    fn(FS_INT * ovs, ovs, int(heavy), int(mode_idx), float(mode_val), stim, len(stim), fir, fir_half, out_l, out_r, n_base)
    res_l, res_r = list(out_l), list(out_r)
    if not (all(math.isfinite(v) for v in res_l) and all(math.isfinite(v) for v in res_r)):
        raise RuntimeError(f"Non-finite (NaN/Inf) output at {ovs}x ({FS_INT * ovs} Hz, kind={kind}, heavy={heavy})")
    return res_l, res_r


def analyze_1x_vs_8x(y1: list[float], y8: list[float], win: list[float] | None = None) -> tuple[float, float, float]:
    """Compare 1x chirp output against sinc-decimated 8x reference along folded-alias ridges."""
    w = win or _bh_window(N_FFT)
    c1 = y1[WARMUP_SAMPLES : WARMUP_SAMPLES + CHIRP_SAMPLES]
    c8 = y8[WARMUP_SAMPLES : WARMUP_SAMPLES + CHIRP_SAMPLES]
    rate = (F_END - F_START) / (CHIRP_SAMPLES / FS)
    bin_hz = FS / N_FFT
    n_bins = N_FFT // 2 + 1
    harm_guard, alias_half = 10, 3

    frame_ratios: list[tuple[float, float]] = []
    for start in range(0, min(len(c1), len(c8)) - N_FFT, HOP):
        f0 = F_START + rate * ((start + 0.5 * N_FFT) / FS)
        if f0 < F_START + 200.0 or f0 > F_END - 200.0:
            continue

        b1 = _fft_inplace([complex(c1[start + i] * w[i], 0.0) for i in range(N_FFT)])
        b8 = _fft_inplace([complex(c8[start + i] * w[i], 0.0) for i in range(N_FFT)])
        p1 = [b1[k].real * b1[k].real + b1[k].imag * b1[k].imag for k in range(n_bins)]
        p8 = [b8[k].real * b8[k].real + b8[k].imag * b8[k].imag for k in range(n_bins)]

        harm_bins: set[int] = set()
        sig_p = 0.0
        for k in range(1, 22):
            if k * f0 >= 0.5 * FS - 150.0:
                break
            cb = int(round(k * f0 / bin_hz))
            harm_bins.update(range(max(3, cb - harm_guard), min(n_bins - 1, cb + harm_guard) + 1))
            sig_p += sum(p1[max(3, cb - 3) : min(n_bins - 1, cb + 3) + 1])
        if sig_p < 1e-12:
            continue

        alias_centers: list[int] = []
        for k in range(2, 16):
            fk = k * f0
            if fk <= 0.5 * FS + 150.0:
                continue
            f_mod = fk % FS
            ff = FS - f_mod if f_mod > 0.5 * FS else f_mod
            if 500.0 <= ff <= 19500.0:
                cb = int(round(ff / bin_hz))
                if cb not in harm_bins and all(abs(cb - p) > 2 * alias_half for p in alias_centers):
                    alias_centers.append(cb)
        if not alias_centers:
            continue

        all_ab = {
            b for cb in alias_centers
            for b in range(max(3, cb - alias_half - 1), min(n_bins - 1, cb + alias_half + 1) + 1)
        }
        # Require 1x energy to exceed the local 8x reference band by > +4 dB (2.5x power) so
        # legitimate < 20 kHz delayed chirp echoes / reverb tails present in both 1x and 8x
        # do not false-positive as Nyquist foldback aliasing (where 8x reference energy is ~0).
        p8_band = [max(p8[max(0, b - 1) : min(n_bins, b + 2)]) * 2.5 for b in range(n_bins)]
        dp = [max(0.0, p1[b] - p8_band[b]) for b in range(n_bins)]
        alias_p = 0.0
        for cb in alias_centers:
            neigh = [
                dp[b]
                for d in range(5, 15)
                for b in (cb - d, cb + d)
                if 4 <= b < n_bins - 2 and b not in harm_bins and b not in all_ab
            ]
            floor = statistics.median(neigh) if neigh else 0.0
            for b in range(max(3, cb - alias_half), min(n_bins - 1, cb + alias_half) + 1):
                if dp[b] > 2.0 * floor:
                    alias_p += dp[b] - 2.0 * floor

        frame_ratios.append((10.0 * math.log10(max(alias_p, 1e-18) / sig_p), f0))

    if not frame_ratios:
        return (-99.0, -99.0, 0.0)
    mean_lin = sum(10.0 ** (db / 10.0) for db, _ in frame_ratios) / len(frame_ratios)
    peak_db, peak_f0 = max(frame_ratios, key=lambda x: x[0])
    return (10.0 * math.log10(max(mean_lin, 1e-18)), peak_db, peak_f0)


def analyze_inband_imaging_db(y: list[float], win: list[float] | None = None) -> float:
    """Measure single-rate in-band (500 Hz..18 kHz) non-harmonic imaging/aliasing energy (dB vs harmonics)."""
    w = win or _bh_window(N_FFT)
    c = y[WARMUP_SAMPLES : WARMUP_SAMPLES + CHIRP_SAMPLES]
    rate = (F_END - F_START) / (CHIRP_SAMPLES / FS)
    bin_hz = FS / N_FFT
    n_bins = N_FFT // 2 + 1
    b_lo = max(3, int(round(500.0 / bin_hz)))
    b_hi = min(n_bins - 2, int(round(18000.0 / bin_hz)))
    harm_guard = 8

    frame_ratios: list[float] = []
    for start in range(0, len(c) - N_FFT, HOP):
        f0 = F_START + rate * ((start + 0.5 * N_FFT) / FS)
        if f0 < F_START + 200.0 or f0 > F_END - 200.0:
            continue
        spec = _fft_inplace([complex(c[start + i] * w[i], 0.0) for i in range(N_FFT)])
        pwr = [spec[k].real * spec[k].real + spec[k].imag * spec[k].imag for k in range(n_bins)]

        harm_bins: set[int] = set()
        sig_p = 0.0
        for k in range(1, 22):
            if k * f0 >= 0.5 * FS - 150.0:
                break
            cb = int(round(k * f0 / bin_hz))
            harm_bins.update(range(max(3, cb - harm_guard), min(n_bins - 1, cb + harm_guard) + 1))
            sig_p += sum(pwr[max(3, cb - 3) : min(n_bins - 1, cb + 3) + 1])
        if sig_p < 1e-12:
            continue

        img_p = sum(pwr[b] for b in range(b_lo, b_hi + 1) if b not in harm_bins)
        frame_ratios.append(10.0 * math.log10(max(img_p, 1e-18) / sig_p))

    if not frame_ratios:
        return -99.0
    mean_lin = sum(10.0 ** (db / 10.0) for db in frame_ratios) / len(frame_ratios)
    return 10.0 * math.log10(max(mean_lin, 1e-18))


_THIRD_OCT_CENTERS_HZ = (
    25.0, 31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 125.0, 160.0, 200.0,
    250.0, 315.0, 400.0, 500.0, 630.0, 800.0, 1000.0, 1250.0, 1600.0, 2000.0,
    2500.0, 3150.0, 4000.0, 5000.0, 6300.0, 8000.0, 10000.0, 12500.0, 16000.0,
)


def _third_octave_bands(hi_bin: int) -> list[tuple[int, int]]:
    bin_hz = FS / 4096.0
    half_step = 2.0 ** (1.0 / 6.0)
    bands: list[tuple[int, int]] = []
    for fc in _THIRD_OCT_CENTERS_HZ:
        b_lo = max(2, int(round((fc / half_step) / bin_hz)))
        b_hi = min(hi_bin - 1, int(round((fc * half_step) / bin_hz)))
        if b_lo <= b_hi:
            bands.append((b_lo, b_hi))
    return bands


def _channel_sr_drift_db(y1: list[float], y2: list[float], win: list[float], hi_bin: int = 1673) -> float:
    f1 = _fft_inplace([complex(y1[i] * win[i], 0.0) for i in range(4096)])
    f2 = _fft_inplace([complex(y2[i] * win[i], 0.0) for i in range(4096)])
    # Compare 1/3-octave band RMS amplitudes across the audible band (25 Hz..16 kHz, or ..8 kHz
    # for intentional ZOH effects) so inaudible 1-sample feedback or float32 si.smoo comb-tooth
    # phase shifts on long delays average out while real filter/slew/clock/cap bugs still fail.
    p1_bins = [f1[k].real * f1[k].real + f1[k].imag * f1[k].imag for k in range(hi_bin)]
    p2_bins = [f2[k].real * f2[k].real + f2[k].imag * f2[k].imag for k in range(hi_bin)]
    tot1 = 0.0
    diff = 0.0
    for b_lo, b_hi in _third_octave_bands(hi_bin):
        bp1 = sum(p1_bins[b_lo : b_hi + 1])
        bp2 = sum(p2_bins[b_lo : b_hi + 1])
        tot1 += bp1
        d_amp = math.sqrt(bp1) - math.sqrt(bp2)
        diff += d_amp * d_amp
    if tot1 < 1e-12:
        return -99.0
    return 10.0 * math.log10(max(diff, 1e-18) / tot1)


def measure_sr_drift_2x_4x_db(
    fn,
    heavy: bool = False,
    *,
    mode_idx: int = -1,
    mode_val: float = 0.0,
    is_intentional: bool = False,
) -> tuple[float, float]:
    """Measure audible-band (20 Hz..18 kHz) 1x-vs-2x and 1x-vs-4x SR drift across tonal + hot transient stimuli."""
    win = _bh_window(4096)
    worst_2x = -99.0
    worst_4x = -99.0
    # Compare 1/3-octave bands up to ~8 kHz (hi_bin=744) for normal effects to avoid 10..16 kHz
    # 1x bilinear/EMA frequency warping where exact SR-scaled filters inherently diverge at 44.1 kHz.
    # For intentional ZOH/crusher effects, compare `"drift"`-only up to ~6 kHz (hi_bin=558) so
    # non-bandlimited ZOH/wrap2s/bitcrusher foldover jitter on >0 dBFS HF bursts does not false-fail
    # properly SR-scaled clocks.
    kinds = ("drift",) if is_intentional else ("drift", "transient")
    hi_bin = 558 if is_intentional else 744
    for kind in kinds:
        y1_l, y1_r = _run_stereo(fn, kind, 1, heavy, mode_idx=mode_idx, mode_val=mode_val)
        y2_l, y2_r = _run_stereo(fn, kind, 2, heavy, mode_idx=mode_idx, mode_val=mode_val)
        y4_l, y4_r = _run_stereo(fn, kind, 4, heavy, mode_idx=mode_idx, mode_val=mode_val)
        d2 = max(
            _channel_sr_drift_db(y1_l[-4096:], y2_l[-4096:], win, hi_bin=hi_bin),
            _channel_sr_drift_db(y1_r[-4096:], y2_r[-4096:], win, hi_bin=hi_bin),
        )
        d4 = max(
            _channel_sr_drift_db(y1_l[-4096:], y4_l[-4096:], win, hi_bin=hi_bin),
            _channel_sr_drift_db(y1_r[-4096:], y4_r[-4096:], win, hi_bin=hi_bin),
        )
        if d2 > worst_2x:
            worst_2x = d2
        if d4 > worst_4x:
            worst_4x = d4
    return worst_2x, worst_4x


def measure_sr_drift_all_modes(
    fn,
    heavy: bool = False,
    *,
    all_modes: bool = False,
    is_intentional: bool = False,
) -> tuple[float, float, str | None]:
    """Measure 1x/2x and 1x/4x SR drift at default settings and optionally across all `[values:...]` modes."""
    worst_2x, worst_4x = measure_sr_drift_2x_4x_db(fn, heavy, is_intentional=is_intentional)
    worst_mode: str | None = None
    worst_any = max(worst_2x, worst_4x)

    if all_modes:
        mode_controls = getattr(fn, "mode_controls", [])
        for cname, midx, vals, labels in mode_controls:
            for val, lbl in zip(vals, labels):
                d2, d4 = measure_sr_drift_2x_4x_db(
                    fn, heavy, mode_idx=midx, mode_val=val, is_intentional=is_intentional
                )
                if d2 > worst_2x:
                    worst_2x = d2
                if d4 > worst_4x:
                    worst_4x = d4
                if max(d2, d4) > worst_any:
                    worst_any = max(d2, d4)
                    worst_mode = f"{cname}={lbl}"

    return worst_2x, worst_4x, worst_mode


def measure_sr_drift_db(fn, heavy: bool = False) -> float:
    """Backwards-compatible helper returning worst of 1x/2x and 1x/4x audible-band SR drift (dB)."""
    d2, d4 = measure_sr_drift_2x_4x_db(fn, heavy)
    return max(d2, d4)


def measure_chirp_aliasing(fn, win: list[float] | None = None, heavy: bool = False) -> tuple[float, float, float]:
    """Run 1x vs 8x chirp sweep and measure folded Nyquist ridge energy."""
    w = win or _bh_window(N_FFT)
    return analyze_1x_vs_8x(_run(fn, "chirp", 1, heavy), _run(fn, "chirp", 8, heavy), w)


def measure_chirp_with_imaging(
    fn, win: list[float] | None = None, heavy: bool = False
) -> tuple[tuple[float, float, float], float]:
    """Run 1x vs 8x chirp sweep and also return 1x in-band imaging energy."""
    w = win or _bh_window(N_FFT)
    y1 = _run(fn, "chirp", 1, heavy)
    y8 = _run(fn, "chirp", 8, heavy)
    return analyze_1x_vs_8x(y1, y8, w), analyze_inband_imaging_db(y1, w)


def measure_intentional_imaging(
    fn, win: list[float] | None = None, heavy: bool = False
) -> tuple[float, float, float]:
    """Measure in-band non-harmonic imaging energy at 1x (44.1 kHz), 2x (88.2 kHz), and 4x (176.4 kHz)."""
    w = win or _bh_window(N_FFT)
    y1 = _run(fn, "chirp", 1, heavy)
    y2 = _run(fn, "chirp", 2, heavy)
    y4 = _run(fn, "chirp", 4, heavy)
    return (
        analyze_inband_imaging_db(y1, w),
        analyze_inband_imaging_db(y2, w),
        analyze_inband_imaging_db(y4, w),
    )


def measure_effect(fn, win: list[float] | None = None, heavy: bool = False) -> tuple[float, float, float, float]:
    w = win or _bh_window(N_FFT)
    drift_db = measure_sr_drift_db(fn, heavy)
    mean_db, peak_db, peak_f0 = measure_chirp_aliasing(fn, w, heavy)
    return drift_db, mean_db, peak_db, peak_f0


def evaluate_aliasing_report(
    *,
    name: str,
    sr_drift_db: float | None = None,
    sr_drift_2x_db: float | None = None,
    sr_drift_4x_db: float | None = None,
    chirp_default: tuple[float, float, float] | None = None,
    imaging_1x_db: float | None = None,
    imaging_2x_db: float | None = None,
    imaging_4x_db: float | None = None,
    heavy_sr_drift_db: float | None = None,
    chirp_heavy: tuple[float, float, float] | None = None,
    worst_mode: str | None = None,
    is_intentional: bool = False,
    threshold: float = -40.0,
    min_intentional_alias: float = -40.0,
    max_sr_drift: float = -20.0,
    max_imaging_drift: float = 2.0,
    no_sr_drift: bool = False,
) -> AliasingReport:
    """Single source of truth for evaluating 1x/2x/4x SR-invariance and aliasing/imaging preservation."""
    d2 = sr_drift_2x_db if sr_drift_2x_db is not None else (sr_drift_db if sr_drift_db is not None else -99.0)
    d4 = sr_drift_4x_db if sr_drift_4x_db is not None else d2
    d_any = sr_drift_db if sr_drift_db is not None else max(d2, d4)
    worst_drift = max(d2, d4, heavy_sr_drift_db) if heavy_sr_drift_db is not None else max(d2, d4)
    if imaging_2x_db is not None and imaging_4x_db is not None:
        img_drift: float | None = abs(imaging_4x_db - imaging_2x_db)
    elif imaging_1x_db is not None and imaging_2x_db is not None:
        img_drift = abs(imaging_2x_db - imaging_1x_db)
    else:
        img_drift = None

    statuses: list[str] = []
    failed = False
    warned = False
    suggestion: str | None = None

    # Assertion 1: In-band SR-invariance (1x/2x and 1x/4x) — required for ALL effects
    sr_drift_failed = worst_drift > max_sr_drift
    if sr_drift_failed:
        statuses.append("SR_DRIFT")
        if no_sr_drift:
            warned = True
        else:
            failed = True
        mode_note = f" (worst mode: {worst_mode})" if worst_mode else ""
        suggestion = (
            f"Audible-band SR-invariance failed{mode_note} (1x/2x {d2:+.1f} dB, 1x/4x {d4:+.1f} dB > {max_sr_drift:.1f} dB). "
            "Scale filters, slew limiters, phasors, and delay clamps with ma.SR / pd_ms2samp / PD_BUF_SCALE."
        )

    # For normal effects that fail SR_DRIFT (when not --no-sr-drift), 1x vs 8x chirp is invalid
    if not is_intentional and sr_drift_failed and not no_sr_drift and chirp_default is None:
        return AliasingReport(
            name=name,
            passed=False,
            status="fail",
            statuses=statuses,
            is_intentional=False,
            aliasing_computed=False,
            sr_drift_db=round(d_any, 2),
            sr_drift_2x_db=round(d2, 2),
            sr_drift_4x_db=round(d4, 2),
            imaging_1x_db=round(imaging_1x_db, 2) if imaging_1x_db is not None else None,
            imaging_2x_db=round(imaging_2x_db, 2) if imaging_2x_db is not None else None,
            imaging_4x_db=round(imaging_4x_db, 2) if imaging_4x_db is not None else None,
            imaging_drift_db=round(img_drift, 2) if img_drift is not None else None,
            mean_alias_db=None,
            peak_alias_db=None,
            peak_freq_hz=None,
            heavy_sr_drift_db=round(heavy_sr_drift_db, 2) if heavy_sr_drift_db is not None else None,
            heavy_mean_alias_db=None,
            heavy_peak_alias_db=None,
            heavy_peak_freq_hz=None,
            worst_mode=worst_mode,
            threshold_db=threshold,
            max_sr_drift_db=max_sr_drift,
            max_imaging_drift_db=max_imaging_drift,
            summary=f"SR_DRIFT · 2x {d2:+.1f} dB · 4x {d4:+.1f} dB (aliasing skipped due to unscaled time constants)",
            suggestion=suggestion,
        )

    # Assertion 2: Mode-dependent aliasing / imaging energy check
    if is_intentional:
        assert imaging_1x_db is not None and imaging_2x_db is not None and img_drift is not None
        ref_img = imaging_2x_db if imaging_4x_db is not None else imaging_1x_db
        if img_drift > max_imaging_drift:
            statuses.append("IMAGING_DRIFT")
            failed = True
            if not suggestion:
                if imaging_4x_db is not None:
                    suggestion = (
                        f"Intentional imaging shifted between 2x and 4x oversampling (2x {imaging_2x_db:+.1f} dB vs "
                        f"4x {imaging_4x_db:+.1f} dB, delta {img_drift:.2f} dB > {max_imaging_drift:.1f} dB). "
                        "Scale ZOH/crusher clocks and predictors with ma.SR."
                    )
                else:
                    suggestion = (
                        f"Intentional imaging shifted under 2x oversampling (1x {imaging_1x_db:+.1f} dB vs "
                        f"2x {imaging_2x_db:+.1f} dB, delta {img_drift:.2f} dB > {max_imaging_drift:.1f} dB). "
                        "Scale ZOH/crusher clocks and predictors with ma.SR."
                    )
        elif ref_img < min_intentional_alias:
            statuses.append("TOO_CLEAN")
            failed = True
            if not suggestion:
                suggestion = (
                    'Effect declares zd2_intentional_aliasing "true" but measures clean '
                    f'(imaging_2x {ref_img:+.1f} dB < {min_intentional_alias:.1f} dB); remove the declaration if anti-aliased.'
                )
        else:
            statuses.append("INTENTIONAL")

        ui_status = "fail" if failed else ("warn" if warned else "pass")
        img4_part = f" / 4x {imaging_4x_db:+.1f}" if imaging_4x_db is not None else ""
        summary = (
            f"{'+'.join(statuses)} · drift 2x {d2:+.1f} / 4x {d4:+.1f} dB · "
            f"img 1x {imaging_1x_db:+.1f} / 2x {imaging_2x_db:+.1f}{img4_part} dB (delta {img_drift:.2f} dB)"
        )
        return AliasingReport(
            name=name,
            passed=not failed,
            status=ui_status,
            statuses=statuses,
            is_intentional=True,
            aliasing_computed=True,
            sr_drift_db=round(d_any, 2),
            sr_drift_2x_db=round(d2, 2),
            sr_drift_4x_db=round(d4, 2),
            imaging_1x_db=round(imaging_1x_db, 2),
            imaging_2x_db=round(imaging_2x_db, 2),
            imaging_4x_db=round(imaging_4x_db, 2) if imaging_4x_db is not None else None,
            imaging_drift_db=round(img_drift, 2),
            mean_alias_db=round(imaging_2x_db, 2),
            peak_alias_db=None,
            peak_freq_hz=None,
            heavy_sr_drift_db=round(heavy_sr_drift_db, 2) if heavy_sr_drift_db is not None else None,
            heavy_mean_alias_db=None,
            heavy_peak_alias_db=None,
            heavy_peak_freq_hz=None,
            worst_mode=worst_mode,
            threshold_db=threshold,
            max_sr_drift_db=max_sr_drift,
            max_imaging_drift_db=max_imaging_drift,
            summary=summary,
            suggestion=suggestion,
        )

    assert chirp_default is not None, "chirp_default is required when 1x/2x/4x SR-invariance check passes"
    m0, p0, f0 = chirp_default
    worst_mean = max(m0, chirp_heavy[0]) if chirp_heavy is not None else m0

    if worst_mean <= threshold:
        statuses.append("CLEAN")
    elif worst_mean <= threshold + 5.0:
        statuses.append("WARN")
        warned = True
        if not suggestion:
            suggestion = 'Borderline foldback aliasing (-40..-35 dB). Use pd_soft_clip_adaa / post-LPF, or mark intentional lo-fi with declare zd2_intentional_aliasing "true";.'
    else:
        statuses.append("ALIAS")
        failed = True
        if not suggestion:
            suggestion = 'Excess Nyquist foldback (> -35 dB). Add ADAA / oversampling / LPF, or declare zd2_intentional_aliasing "true"; for lo-fi/crusher effects.'

    ui_status = "fail" if failed else ("warn" if warned else "pass")
    summary = (
        f"{'+'.join(statuses)} · drift 2x {d2:+.1f} / 4x {d4:+.1f} dB · "
        f"alias {m0:+.1f} dB (pk {p0:+.1f} dB @ {f0 / 1000.0:.1f} kHz)"
    )

    return AliasingReport(
        name=name,
        passed=not failed,
        status=ui_status,
        statuses=statuses,
        is_intentional=False,
        aliasing_computed=True,
        sr_drift_db=round(d_any, 2),
        sr_drift_2x_db=round(d2, 2),
        sr_drift_4x_db=round(d4, 2),
        imaging_1x_db=round(imaging_1x_db, 2) if imaging_1x_db is not None else None,
        imaging_2x_db=round(imaging_2x_db, 2) if imaging_2x_db is not None else None,
        imaging_drift_db=round(img_drift, 2) if img_drift is not None else None,
        mean_alias_db=round(m0, 2),
        peak_alias_db=round(p0, 2),
        peak_freq_hz=round(f0, 1),
        heavy_sr_drift_db=round(heavy_sr_drift_db, 2) if heavy_sr_drift_db is not None else None,
        heavy_mean_alias_db=round(chirp_heavy[0], 2) if chirp_heavy is not None else None,
        heavy_peak_alias_db=round(chirp_heavy[1], 2) if chirp_heavy is not None else None,
        heavy_peak_freq_hz=round(chirp_heavy[2], 1) if chirp_heavy is not None else None,
        worst_mode=worst_mode,
        threshold_db=threshold,
        max_sr_drift_db=max_sr_drift,
        max_imaging_drift_db=max_imaging_drift,
        summary=summary,
        suggestion=suggestion,
    )


def check_dsp_aliasing(
    dsp_code: str,
    *,
    name: str = "draft",
    search_dirs: list[Path] | None = None,
    helper_h: str = "",
    heavy: bool = False,
    all_modes: bool = False,
    intentional: bool | None = None,
    threshold: float = -40.0,
    min_intentional_alias: float = -40.0,
    max_sr_drift: float = -20.0,
    max_imaging_drift: float = 2.0,
    no_sr_drift: bool = False,
) -> AliasingReport:
    """Run 1x/2x/4x SR-invariance + (mode-dependent) chirp aliasing or 1x/2x imaging preservation."""
    fn = compile_dsp_aliasing_runner(dsp_code, name=name, search_dirs=search_dirs, helper_h=helper_h)
    is_intent = has_intentional_aliasing_decl(dsp_code) if intentional is None else bool(intentional)

    d2, d4, worst_mode = measure_sr_drift_all_modes(
        fn, heavy=False, all_modes=all_modes, is_intentional=is_intent
    )
    d_hvy: float | None = None
    if heavy:
        h2, h4, h_mode = measure_sr_drift_all_modes(
            fn, heavy=True, all_modes=all_modes, is_intentional=is_intent
        )
        d_hvy = max(h2, h4)
        if d_hvy > max(d2, d4) and h_mode:
            worst_mode = h_mode
    worst_drift = max(d2, d4, d_hvy) if d_hvy is not None else max(d2, d4)

    win = _bh_window(N_FFT)
    if is_intent:
        img_1x, img_2x, img_4x = measure_intentional_imaging(fn, win, heavy=False)
        return evaluate_aliasing_report(
            name=name,
            sr_drift_2x_db=d2,
            sr_drift_4x_db=d4,
            imaging_1x_db=img_1x,
            imaging_2x_db=img_2x,
            imaging_4x_db=img_4x,
            heavy_sr_drift_db=d_hvy,
            worst_mode=worst_mode,
            is_intentional=True,
            threshold=threshold,
            min_intentional_alias=min_intentional_alias,
            max_sr_drift=max_sr_drift,
            max_imaging_drift=max_imaging_drift,
            no_sr_drift=no_sr_drift,
        )

    if not no_sr_drift and worst_drift > max_sr_drift:
        return evaluate_aliasing_report(
            name=name,
            sr_drift_2x_db=d2,
            sr_drift_4x_db=d4,
            chirp_default=None,
            heavy_sr_drift_db=d_hvy,
            chirp_heavy=None,
            worst_mode=worst_mode,
            is_intentional=False,
            threshold=threshold,
            min_intentional_alias=min_intentional_alias,
            max_sr_drift=max_sr_drift,
            max_imaging_drift=max_imaging_drift,
            no_sr_drift=False,
        )

    c0, img_1x = measure_chirp_with_imaging(fn, win, heavy=False)
    c_hvy = measure_chirp_aliasing(fn, win, heavy=True) if heavy else None

    return evaluate_aliasing_report(
        name=name,
        sr_drift_2x_db=d2,
        sr_drift_4x_db=d4,
        chirp_default=c0,
        imaging_1x_db=img_1x,
        heavy_sr_drift_db=d_hvy,
        chirp_heavy=c_hvy,
        worst_mode=worst_mode,
        is_intentional=False,
        threshold=threshold,
        min_intentional_alias=min_intentional_alias,
        max_sr_drift=max_sr_drift,
        max_imaging_drift=max_imaging_drift,
        no_sr_drift=no_sr_drift,
    )
