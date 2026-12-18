/* ============================================================================
 * Bare-Metal TI TMS320C674x Call-Free Math & Reciprocal Intrinsics for FAUST
 * (Guarantees 0 CALL instructions and 0 B14 global references in cl6x output)
 * ============================================================================ */
#ifdef __TI_COMPILER_VERSION__
#pragma FUNC_ALWAYS_INLINE(sh_rcp)
#pragma FUNC_ALWAYS_INLINE(sh_rcp_pos)
#pragma FUNC_ALWAYS_INLINE(sh_fdiv)
#pragma FUNC_ALWAYS_INLINE(sh_fabsf)
#pragma FUNC_ALWAYS_INLINE(sh_floorf)
#pragma FUNC_ALWAYS_INLINE(sh_fmodf)
#pragma FUNC_ALWAYS_INLINE(sh_sqrtf)
#pragma FUNC_ALWAYS_INLINE(sh_sinf)
#pragma FUNC_ALWAYS_INLINE(sh_cosf)
#pragma FUNC_ALWAYS_INLINE(sh_tanf)
#pragma FUNC_ALWAYS_INLINE(sh_tanhf)
#pragma FUNC_ALWAYS_INLINE(sh_expf)
#pragma FUNC_ALWAYS_INLINE(sh_exp2f)
#pragma FUNC_ALWAYS_INLINE(sh_floor_log2f)
#pragma FUNC_ALWAYS_INLINE(sh_exp2_floor_log2f)
#pragma FUNC_ALWAYS_INLINE(sh_logf)
#pragma FUNC_ALWAYS_INLINE(sh_powf)
#pragma FUNC_ALWAYS_INLINE(sh_minf)
#pragma FUNC_ALWAYS_INLINE(sh_maxf)
#pragma FUNC_ALWAYS_INLINE(sh_clipf)
#pragma FUNC_ALWAYS_INLINE(sh_ceilf)
#pragma FUNC_ALWAYS_INLINE(sh_roundf)
#pragma FUNC_ALWAYS_INLINE(sh_signf)
#pragma FUNC_ALWAYS_INLINE(sh_atanf)
#pragma FUNC_ALWAYS_INLINE(sh_atan2f)
#pragma FUNC_ALWAYS_INLINE(sh_asinf)
#pragma FUNC_ALWAYS_INLINE(sh_acosf)
#pragma FUNC_ALWAYS_INLINE(sh_sinhf)
#pragma FUNC_ALWAYS_INLINE(sh_coshf)
#pragma FUNC_ALWAYS_INLINE(sh_log2f)
#pragma FUNC_ALWAYS_INLINE(sh_log10f)
#pragma FUNC_ALWAYS_INLINE(sh_dread_3)
#pragma FUNC_ALWAYS_INLINE(sh_dread_2)
#pragma FUNC_ALWAYS_INLINE(sh_dread_1)
#pragma FUNC_ALWAYS_INLINE(sh_dread_1_fast)
#pragma FUNC_ALWAYS_INLINE(sh_dread_i)
#pragma FUNC_ALWAYS_INLINE(sh_sdram_rd)
#pragma FUNC_ALWAYS_INLINE(faustmaxi)
#pragma FUNC_ALWAYS_INLINE(faustmini)
#pragma FUNC_ALWAYS_INLINE(max_i)
#pragma FUNC_ALWAYS_INLINE(min_i)
#pragma FUNC_ALWAYS_INLINE(max_f)
#pragma FUNC_ALWAYS_INLINE(min_f)
#pragma FUNC_ALWAYS_INLINE(mydsp_faustpower2_f)
#pragma FUNC_ALWAYS_INLINE(mydsp_faustpower3_f)
#pragma FUNC_ALWAYS_INLINE(mydsp_faustpower4_f)
#pragma FUNC_ALWAYS_INLINE(sh_phase_u32)
#endif

#ifndef SH_DELAY_LEN
#define SH_DELAY_LEN  1024u
#define SH_DELAY_MASK 1023u
#endif

/* Fractional 4-point (3rd-order) cubic Lagrange delay reader (`de.fdelay3` in stdfaust.lib/delays.lib) */
static inline float sh_dread_3(const float * restrict buf, uint32_t wpos, float d)
{
    float d_off = d - 0.99999f;
    if (d_off < 0.0f) d_off = 0.0f;
    else if (d_off > (float)(SH_DELAY_LEN - 4u)) d_off = (float)(SH_DELAY_LEN - 4u);
    int n = (int)d_off;
    float fd = 1.0f + d_off - (float)n;
    float fdm1 = fd - 1.0f;
    float fdm2 = fd - 2.0f;
    float fdm3 = fd - 3.0f;
    uint32_t i0 = (wpos - (uint32_t)n) & SH_DELAY_MASK;
    uint32_t i1 = (i0 - 1u) & SH_DELAY_MASK;
    uint32_t i2 = (i0 - 2u) & SH_DELAY_MASK;
    uint32_t i3 = (i0 - 3u) & SH_DELAY_MASK;
    float c0 = -fdm1 * fdm2 * fdm3 * 0.16666667f;
    float c1 =  fd   * fdm2 * fdm3 * 0.5f;
    float c2 = -fd   * fdm1 * fdm3 * 0.5f;
    float c3 =  fd   * fdm1 * fdm2 * 0.16666667f;
    return buf[i0] * c0 + buf[i1] * c1 + buf[i2] * c2 + buf[i3] * c3;
}

/* Fractional 3-point (2nd-order) quadratic Lagrange delay reader (`de.fdelay2` in stdfaust.lib/delays.lib) */
static inline float sh_dread_2(const float * restrict buf, uint32_t wpos, float d)
{
    float d_off = d - 0.49999f;
    if (d_off < 0.0f) d_off = 0.0f;
    else if (d_off > (float)(SH_DELAY_LEN - 4u)) d_off = (float)(SH_DELAY_LEN - 4u);
    int n = (int)d_off;
    float fd = 0.5f + d_off - (float)n;
    float fdm1 = fd - 1.0f;
    float fdm2 = fd - 2.0f;
    uint32_t i0 = (wpos - (uint32_t)n) & SH_DELAY_MASK;
    uint32_t i1 = (i0 - 1u) & SH_DELAY_MASK;
    uint32_t i2 = (i0 - 2u) & SH_DELAY_MASK;
    float c0 =  0.5f * fdm1 * fdm2;
    float c1 = -fd   * fdm2;
    float c2 =  0.5f * fd   * fdm1;
    return buf[i0] * c0 + buf[i1] * c1 + buf[i2] * c2;
}

/* Fractional 2-point (1st-order) linear Lagrange delay reader (`de.fdelay` / `de.fdelay1` in stdfaust.lib/delays.lib) */
static inline float sh_dread_1(const float * restrict buf, uint32_t wpos, float d)
{
    if (d < 0.0f) d = 0.0f;
    else if (d > (float)(SH_DELAY_LEN - 4u)) d = (float)(SH_DELAY_LEN - 4u);
    int id = (int)d;
    float f = d - (float)id;
    uint32_t i0 = (wpos - (uint32_t)id) & SH_DELAY_MASK;
    uint32_t i1 = (i0 - 1u) & SH_DELAY_MASK;
    float s0 = buf[i0], s1 = buf[i1];
    return s0 + f * (s1 - s0);
}

/* Statically-bounded 2-point linear delay reader (0 runtime clamps; memory-safe via SH_DELAY_MASK) */
static inline float sh_dread_1_fast(const float * restrict buf, uint32_t wpos, float d)
{
    int id = (int)d;
    float f = d - (float)id;
    uint32_t i0 = (wpos - (uint32_t)id) & SH_DELAY_MASK;
    uint32_t i1 = (i0 - 1u) & SH_DELAY_MASK;
    float s0 = buf[i0], s1 = buf[i1];
    return s0 + f * (s1 - s0);
}

/* Integer delay tap reader on a power-of-two ring buffer (`de.delay` in stdfaust.lib/delays.lib) */
static inline float sh_dread_i(const float * restrict buf, uint32_t wpos, float d)
{
#if defined(__TI_COMPILER_VERSION__) && !defined(__clang__)
    int id = _spint(d);
#else
    int id = (int)(d + 0.5f);
#endif
    if (id < 0) id = 0;
    else if (id > (int)SH_DELAY_MASK) id = (int)SH_DELAY_MASK;
    return buf[(wpos - (uint32_t)id) & SH_DELAY_MASK];
}

/* Guarded SDRAM ring-buffer read: returns 0.0f for any tap older than `iota`
 * samples written since init (eliminates stale-SDRAM clangs on patch switch
 * with zero init-time SDRAM clearing overhead). */
static inline float sh_sdram_rd(const float * restrict buf, int iota, int offset, int mask, int len)
{
    return ((unsigned)iota < (unsigned)len && (unsigned)offset > (unsigned)iota)
        ? 0.0f
        : buf[(iota - offset) & mask];
}

/* Single-cycle C674x RCPSP instruction + 1 Newton-Raphson step (~16-bit audio precision) */
static inline float sh_rcp(float x)
{
#if defined(__TI_COMPILER_VERSION__) && !defined(__clang__)
    float ax = _fabsf(x);
#else
    float ax = (x < 0.0f) ? -x : x;
#endif
    float s  = (x < 0.0f) ? -1.0f : 1.0f;
    if (ax < 1.0e-18f) ax = 1.0e-18f;
#ifdef __TI_COMPILER_VERSION__
    float r = _rcpsp(ax);
    r = r * (2.0f - ax * r);
    return s * r;
#else
    return (s * 1.0f) / ax;
#endif
}

/* Fast positive-denominator reciprocal (`den > 0`, e.g. `27 + 9*x^2` in tanh) */
static inline float sh_rcp_pos(float den)
{
    if (!(den > 1.0e-18f)) den = 1.0e-18f;
#ifdef __TI_COMPILER_VERSION__
    float r = _rcpsp(den);
    return r * (2.0f - den * r);
#else
    return 1.0f / den;
#endif
}

static inline float sh_fdiv(float num, float den)
{
    return num * sh_rcp(den);
}

static inline float sh_fabsf(float x)
{
#if defined(__TI_COMPILER_VERSION__) && !defined(__clang__)
    return _fabsf(x);
#else
    return (x < 0.0f) ? -x : x;
#endif
}

static inline float sh_minf(float a, float b)
{
    return (a < b) ? a : b;
}

static inline float sh_maxf(float a, float b)
{
    return (a > b) ? a : b;
}

static inline float sh_clipf(float x, float lo, float hi)
{
    float t = (x < lo) ? lo : x;
    return (t > hi) ? hi : t;
}

static inline float sh_floorf(float x)
{
    int i = (int)x;
    float fi = (float)i;
    return (fi > x) ? (fi - 1.0f) : fi;
}

static inline float sh_ceilf(float x)
{
    int i = (int)x;
    float fi = (float)i;
    return (fi < x) ? (fi + 1.0f) : fi;
}

static inline float sh_roundf(float x)
{
#if defined(__TI_COMPILER_VERSION__) && !defined(__clang__)
    return (float)_spint(x);
#else
    return sh_floorf(x + 0.5f);
#endif
}

static inline float sh_signf(float x)
{
    return (x > 0.0f) ? 1.0f : ((x < 0.0f) ? -1.0f : 0.0f);
}

static inline float sh_fmodf(float x, float y)
{
    float q = x * sh_rcp(y);
    int iq = (int)q;
    return x - ((float)iq) * y;
}

static inline float sh_sqrtf(float x)
{
    float px = (x > 0.0f) ? x : 0.0f;
#ifdef __TI_COMPILER_VERSION__
    float rs = _rsqrsp(px + 1.0e-18f);
#else
    union { float f; uint32_t u; } v;
    v.f = px + 1.0e-18f;
    v.u = 0x5f3759dfu - (v.u >> 1);
    float rs = v.f;
#endif
    float hx = 0.5f * px;
    rs = rs * (1.5f - hx * rs * rs);
    rs = rs * (1.5f - hx * rs * rs);
    return (hx + hx) * rs;
}

/* Parabolic sine approximation on radians x (<0.08% THD, 0 CALLs) */
static inline float sh_sinf(float x)
{
    float t = x * 0.159154943f;
#if defined(__TI_COMPILER_VERSION__) && !defined(__clang__)
    float f = t - (float)_spint(t);
#else
    float f = t - sh_floorf(t + 0.5f);
#endif
    float u = f + f;
    float y = 4.0f * u * (1.0f - sh_fabsf(u));
    return y * (0.775f + 0.225f * sh_fabsf(y));
}

static inline float sh_cosf(float x)
{
    return sh_sinf(x + 1.570796327f);
}

/* Padé [3/2] tangent approximation on [0, pi/2.2] for audio filter design */
static inline float sh_tanf(float x)
{
    float c = sh_clipf(x, -1.42f, 1.42f);
    float c2 = c * c;
    return c * (15.0f - c2) * sh_rcp(15.0f - 6.0f * c2);
}

/* Padé [3/2] rational tanh saturator (denominator 27 + 9*c2 >= 27.0f > 0) */
static inline float sh_tanhf(float x)
{
    float c = sh_clipf(x, -3.0f, 3.0f);
    float c2 = c * c;
    return c * (27.0f + c2) * sh_rcp_pos(27.0f + 9.0f * c2);
}

/* Fast IEEE-754 + cubic polynomial expf(x) (branchless via +127 shift + bit-space mantissa) */
static inline float sh_expf(float x)
{
    float c = sh_clipf(x, -20.0f, 20.0f);
    float u = c * 1.44269504f + 127.0f;
    int i = (int)u;
    float f = u - (float)i;
    float m = f * (0.6931472f + f * (0.2402265f + f * 0.0555041f));
    union { uint32_t u; float f; } out;
    out.u = (uint32_t)(int)(8388608.0f * ((float)i + m));
    return out.f;
}

/* Fast IEEE-754 + cubic polynomial exp2f(x) = 2^x (avoids sh_logf(2.0f) in pow(2.0f, x)) */
static inline float sh_exp2f(float x)
{
    float u = sh_clipf(x, -28.0f, 28.0f) + 127.0f;
    int i = (int)u;
    float f = u - (float)i;
    float m = f * (0.6931472f + f * (0.2402265f + f * 0.0555041f));
    union { uint32_t u; float f; } out;
    out.u = (uint32_t)(int)(8388608.0f * ((float)i + m));
    return out.f;
}

/* Exact floor(log2(x)) for x > 0 via IEEE-754 biased exponent extraction (0 transcendentals) */
static inline float sh_floor_log2f(float x)
{
    if (!(x > 1.0e-18f)) return -60.0f;
    union { float f; uint32_t u; } v;
    v.f = x;
    int exp2 = (int)((v.u >> 23) & 0xFFu) - 127;
    return (float)exp2;
}

/* Exact 2^(floor(log2(x))) for x > 0 via IEEE-754 exponent bit-mask (1 bitwise AND, 0 calls) */
static inline float sh_exp2_floor_log2f(float x)
{
    if (!(x > 1.0e-18f)) return 1.0e-18f;
    union { float f; uint32_t u; } v;
    v.f = x;
    v.u &= 0x7F800000u;
    return v.f;
}

/* Fast IEEE-754 exponent extraction + Padé logf(x) */
static inline float sh_logf(float x)
{
    float sx = (x > 1.0e-18f) ? x : 1.0e-18f;
    union { float f; uint32_t u; } v;
    v.f = sx;
    int exp2 = (int)((v.u >> 23) & 0xFFu) - 127;
    v.u = (v.u & 0x007FFFFFu) | 0x3F800000u;
    float m = v.f;
    float z = (m - 1.0f) * sh_rcp_pos(m + 1.0f);
    float z2 = z * z;
    float ln_m = 2.0f * z * (1.0f + z2 * (0.3333333f + z2 * 0.2f));
    return ((float)exp2) * 0.69314718f + ln_m;
}

static inline float sh_powf(float base, float exponent)
{
    float r = sh_expf(exponent * sh_logf(base));
    return (base > 1.0e-18f) ? r : 0.0f;
}

static inline float sh_log2f(float x)
{
    return 1.44269504f * sh_logf(x);
}

static inline float sh_log10f(float x)
{
    return 0.43429448f * sh_logf(x);
}

/* Full-range rational arctangent approximation (< 0.0015 rad error, 0 CALLs) */
static inline float sh_atanf(float x)
{
    float s = (x < 0.0f) ? -1.0f : 1.0f;
    float a = (x < 0.0f) ? -x : x;
    int inv = (a > 1.0f) ? 1 : 0;
    float z = inv ? sh_rcp_pos(a) : a;
    float z2 = z * z;
    float r = z * (0.9998660f + z2 * (-0.3302995f + z2 * (0.1801410f + z2 * (-0.0851330f + 0.0208351f * z2))));
    float ang = inv ? (1.57079633f - r) : r;
    return s * ang;
}

static inline float sh_atan2f(float y, float x)
{
    if (x > 0.0f) return sh_atanf(y * sh_rcp_pos(x));
    if (x < 0.0f) {
        float r = sh_atanf(y * sh_rcp(x));
        return (y >= 0.0f) ? (r + 3.14159265f) : (r - 3.14159265f);
    }
    return (y > 0.0f) ? 1.57079633f : ((y < 0.0f) ? -1.57079633f : 0.0f);
}

static inline float sh_asinf(float x)
{
    float c = sh_clipf(x, -0.999999f, 0.999999f);
    return sh_atanf(c * sh_rcp_pos(sh_sqrtf(1.0f - c * c)));
}

static inline float sh_acosf(float x)
{
    return 1.57079633f - sh_asinf(x);
}

static inline float sh_sinhf(float x)
{
    float e = sh_expf(x);
    return 0.5f * (e - sh_rcp_pos(e));
}

static inline float sh_coshf(float x)
{
    float e = sh_expf(x);
    return 0.5f * (e + sh_rcp_pos(e));
}

/* Faust 2.88+ C-backend inline integer & power helpers */
static inline int faust_wrap_add(int a, int b) { return a + b; }
static inline int faust_wrap_sub(int a, int b) { return a - b; }
static inline int faust_wrap_mul(int a, int b) { return a * b; }
static inline int faustmaxi(int a, int b) { return (a > b) ? a : b; }
static inline int faustmini(int a, int b) { return (a < b) ? a : b; }
/* Faust <= 2.7x C-backend integer & float min/max helpers */
static inline int max_i(int a, int b) { return (a > b) ? a : b; }
static inline int min_i(int a, int b) { return (a < b) ? a : b; }
static inline float max_f(float a, float b) { return sh_maxf(a, b); }
static inline float min_f(float a, float b) { return sh_minf(a, b); }
static inline float mydsp_faustpower2_f(float x) { return x * x; }
static inline float mydsp_faustpower3_f(float x) { return x * x * x; }
static inline float mydsp_faustpower4_f(float x) { float x2 = x * x; return x2 * x2; }
/* Wrap arbitrary phase in cycles into Q32 uint32_t without signed int32_t overflow UB */
static inline uint32_t sh_phase_u32(float cyc)
{
    float f = cyc - sh_floorf(cyc);
    if (!(f >= 0.0f && f < 1.0f)) f = 0.0f;
    return (uint32_t)(int32_t)((f - 0.5f) * 4294967295.0f) + 0x80000000u;
}
