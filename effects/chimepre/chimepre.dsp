// effects/chimepre/chimepre.dsp
//
// Jangly Indie Rock Chime Preamp ("CHIME PR") implemented in FAUST
//
// Hardware-Referenced Specifications:
//   - Vox AC30 Top Boost (Dick Denney & Tom Jennings, 1961):
//       * 12AX7 Top Boost preamp with bright-cap sparkle at low gain (receding smoothly as
//         Gain increases), natural ~680 Hz mid-scoop, interactive Bass/Chime tone stack,
//         and phase-inverter Top Cut high-frequency damper (`Cut` 15 kHz .. 3.2 kHz)
//       * Class-A EL84 / GZ34 tube-rectifier dynamic sag (`Sag`) for touch-sensitive bloom
//   - Roland JC-120 Jazz Chorus Bright Preamp (Ikutaro Kakehashi, 1975):
//       * High-headroom solid-state JFET clean stage + iconic ~2.8 kHz Bright shelf
//   - Dallas Rangemaster Treble Booster (Gary Hurst, 1965):
//       * Tight ~180 Hz input low-cut + resonant ~1.9 kHz upper-mid push into warm breakup
//   - Starved-Rail JFET Sag (`SAG`, Fairfield Barbershop-inspired):
//       * Dynamic supply-sag bias shift for chewy, open indie edge-of-breakup
//   - 4 Modes:
//       * AC30  : Vox AC30 Top Boost (12AX7 + EL84 chime, bright cap, 680 Hz scoop, Top Cut)
//       * JC120 : Roland JC-120 Bright clean preamp (ultra-high headroom, glassy 2.8 kHz chime)
//       * TREB  : Dallas Rangemaster treble-boosted jangle push (180 Hz tight cut + 1.9 kHz)
//       * SAG   : Starved-rail Class-A / JFET dynamic sag edge-of-breakup
//
// Credits & Thanks: Dick Denney & Tom Jennings (Vox AC30 Top Boost);
// Ikutaro Kakehashi (Roland JC-120); Gary Hurst (Dallas Rangemaster).

declare name "Chime Pre";
declare zd2_filename "HVCHMPRE";
declare zd2_id "0700a0c7";
declare author "hverv";
declare version "1.00";
declare zd2_display "CHIME PR";
declare zd2_badge "CP";
declare description "True-stereo 4x-oversampled jangly indie rock preamp inspired by the Vox AC30 Top Boost, Roland JC-120 Bright preamp, Dallas Rangemaster treble booster, and starved-rail JFET sag (AC30, JC120, TREB, SAG). Thanks to Dick Denney & Tom Jennings (Vox AC30), Ikutaro Kakehashi (JC-120), and Gary Hurst (Rangemaster).";
declare credits "Dick Denney & Tom Jennings (Vox AC30 Top Boost); Ikutaro Kakehashi (Roland JC-120); Gary Hurst (Dallas Rangemaster)";
declare zd2_dspload "53";
declare zd2_footswitch "true";

import("stdfaust.lib");
import("pedal.lib");

// ---- 8 Knobs (2 Pages of 4 on Zoom MS-70CDR+) + Trailing Footswitch ----
mode_sel = hslider("Mode[1][values:AC30|JC120|TREB|SAG][tooltip:Preamp voicing (AC30 = Vox Top Boost, JC120 = Roland Bright clean, TREB = Rangemaster jangle boost, SAG = starved-rail JFET chime).]", 0, 0, 3, 1);
gain_k = hslider("Gain[2][tooltip:Preamp gain & bright-cap chime (20 = glassy clean jangle, 36 = AC30 edge-of-breakup, 85 = indie crunch).]", 36, 0, 100, 1)*0.01:si.smoo;
bass_k = hslider("Bass[3][tooltip:Low-end body & tightness (0 = tight -6 dB, 50 = balanced, 100 = full +6 dB @ 130 Hz).]", 50, 0, 100, 1)*0.01;
chime_k = hslider("Chime[4][tooltip:Top Boost / JC-120 upper-mid & treble jangle shelf (0 = warm, 62 = classic indie sparkle, 100 = bright chime).]", 62, 0, 100, 1)*0.01;
cut_k = hslider("Cut[5][tooltip:Vox AC30 Top Cut high-frequency damper (0 = 15 kHz open, 28 = classic chime, 100 = warm 3.2 kHz rolloff).]", 28, 0, 100, 1)*0.01;
sag_k = hslider("Sag[6][tooltip:Class-A GZ34 rectifier / starved-rail dynamic sag & 2nd-harmonic bloom (0..100).]", 30, 0, 100, 1)*0.01;
mix_k = hslider("Mix[7][tooltip:Parallel dry/wet blend (100 = full preamp, 50..80 = sparkling parallel chime).]", 100, 0, 100, 1)*0.01:si.smoo;
level_k = hslider("Level[8][curve:stock_vol][tooltip:Master output level (80 is unity).]", 80, 0, 100, 1):si.smoo;

SR = ma.SR;
PI = ma.PI;

ema_hz(hz) = u*(1.0-u*(0.47537-u*(0.12210-0.01324*u)))
    with {
        u = min(3.0, 2.0*PI*hz/SR);
    };
ema_ms(ms) = u*(1.0-0.5*u)
    with {
        u = min(0.25, 1.0/(0.001*ms*SR));
    };

sel4(m, v0, v1, v2, v3) = ba.if(m<0.5, v0, ba.if(m<1.5, v1, ba.if(m<2.5, v2, v3)));

// ---- 1. Mode Voicing & Circuit Constants (Control-Rate) ----
// Input bass-cut HPF: 78 Hz (AC30), 62 Hz (JC120), 175 Hz (TREB Rangemaster), 72 Hz (SAG)
in_hpf_hz = sel4(mode_sel, 78.0, 62.0, 175.0, 72.0);
in_hpf_a = ema_hz(in_hpf_hz);
in_hpf(x) = x-pd_ema(in_hpf_a, x);

// Authentic AC30 Bright Cap: +3.2 dB @ 3.2 kHz at low Gain, receding smoothly as Gain rises
bright_cap_db = sel4(mode_sel, 3.2, 2.8, 1.5, 2.0)*(1.0-gain_k)*(1.0-gain_k);

// Mode drive scaling (JC120 stays ultra-clean high headroom; AC30/TREB/SAG bloom musically)
drv_mul = sel4(mode_sel, 1.00, 0.34, 1.28, 1.15);
g_stg1 = (1.05+2.60*gain_k+3.80*gain_k*gain_k)*drv_mul;
g_stg2 = (1.00+2.10*gain_k+5.20*gain_k*gain_k*gain_k)*drv_mul;

// Interstage Miller capacitance smoothing (~5.6 kHz at 4x oversampled 176.4 kHz)
stg_a4 = 1.0-exp(-2.0*PI*5600.0/(4.0*SR));

// Mode-specific mid-scoop / treble-push voicing:
//   AC30  : -2.0 dB @ 680 Hz Top Boost scoop
//   JC120 : -0.8 dB @ 680 Hz + crisp clean air
//   TREB  : +3.8 dB @ 1.9 kHz Rangemaster resonant push
//   SAG   : +0.6 dB @ 900 Hz woody mid warmth
mid_hz = sel4(mode_sel, 680.0, 680.0, 1900.0, 900.0);
mid_db = sel4(mode_sel, -2.0, -0.8, 3.8, 0.6);

// Interactive Bass (+/-5.5 dB @ 130 Hz), Chime (-3.5..+6.0 dB @ 2.4 kHz), and Vox Top Cut
// Expressed with 1-state EMA shelves/LPF to stay comfortably within the 188 B fast-state budget
bass_a = ema_hz(130.0);
bass_g = (bass_k-0.5)*0.85;
chime_a = ema_hz(2400.0);
chime_g = (chime_k-0.38)*1.15+sel4(mode_sel, 0.14, 0.30, 0.22, 0.04)+bright_cap_db*0.14;
cut_hz = 15000.0-cut_k*(9200.0+cut_k*2600.0);
cut_a = ema_hz(cut_hz);

dc_a = ema_hz(24.0);
dc_blk(x) = x-pd_ema(dc_a, x);

// Dynamic GZ34 / starved-rail sag envelope (8 ms attack, 110 ms release)
sag_att = ema_ms(8.0);
sag_rel = ema_ms(110.0);
sag_scale = sag_k*sel4(mode_sel, 0.55, 0.15, 0.45, 0.95);

// ---- 2. 4x-Oversampled Asymmetric Triode / JFET Preamp Core (Polyphase Halfband IIR) ----
tube_clip(x, bias) = (pd_soft_clip(x+bias)-c0)
    with {
        c0 = pd_soft_clip(bias);
    };

pre_sub(g1, g2, b1, b2, s1, x) = next_s1, c2
    with {
        c1 = tube_clip(x*g1, b1);
        next_s1 = s1+stg_a4*(c1-s1);
        c2 = tube_clip(next_s1*g2, b2);
    };

ap1(g, x) = (step(x)~_):!, _
    with {
        step(u, wp) = w, g*w+wp
            with {
                w = u-g*wp;
            };
    };

ap1_2ticks(g, u0, u1) = (tick2(u0, u1)~_):!, _, _
    with {
        tick2(x0, x1, wp) = w1, y0, y1
            with {
                w0 = x0-g*wp;
                y0 = g*w0+wp;
                w1 = x1-g*w0;
                y1 = g*w1+w0;
            };
    };

hb_up4(x) = x0, x1, x2, x3
    with {
        u0 = x:ap1(0.066550):ap1(0.515760);
        u1 = x:ap1(0.263500):ap1(0.802235);
        b0 = ap1_2ticks(0.126000, u0, u1);
        b1 = ap1_2ticks(0.565000, u0, u1);
        x0 = b0:_, !;
        x2 = b0:!, _;
        x1 = b1:_, !;
        x3 = b1:!, _;
    };

rot5 = route(5, 5, 1, 1, 3, 2, 4, 3, 5, 4, 2, 5);

pre_core4(g1, g2, b1, b2, x) = (((_, hb_up4(x)):seq(i, 4, (pre_sub(g1, g2, b1, b2), _, _, _):rot5))~_):!, pd_decim4_butter;

// ---- 3. Top Boost Tone Stack, Vox Top Cut & Unity Gain Staging ----
bass_sh(x) = x+bass_g*pd_ema(bass_a, x);
chime_sh(x) = x+chime_g*(x-pd_ema(chime_a, x));
tone_stack(x) = x:bass_sh:fi.svf.bell(mid_hz, 0.80, mid_db):chime_sh:pd_ema(cut_a);

// Smooth saturation-matched unity makeup so Gain=0..100 stays within +-0.8 dB of unity
g_inv = 1.0-gain_k;
g_inv2 = g_inv*g_inv;
mk_raw = 0.22+0.82*g_inv2*g_inv2;
mk_jc = 1.0/(0.35+0.65*pow(max(0.25, g_stg1*g_stg2), 0.72));
makeup = sel4(mode_sel, mk_raw*1.00, mk_jc*1.05, mk_raw*0.88, mk_raw*0.98);

// ---- 4. Stereo-Linked Dynamic Sag + Complete True-Stereo Chime Preamp ----
process(xL, xR) = (dryL*(1.0-mix_k)+wetL*mix_k)*level_k, (dryR*(1.0-mix_k)+wetR*mix_k)*level_k
    with {
        // Stereo-linked dynamic sag detector
        pk = max(abs(xL), abs(xR));
        sstep(v, prev) = prev+ba.if(v>prev, sag_att, sag_rel)*(v-prev);
        sag_env = min(1.0, (sstep(pk)~_)*3.2)*sag_scale;
        sag_gain = 1.0-0.28*sag_env;
        b1_dyn = 0.14+0.26*sag_env;
        b2_dyn = -0.08-0.18*sag_env;

        dryL = xL;
        dryR = xR;
        wetL = xL:in_hpf:*(sag_gain):pre_core4(g_stg1, g_stg2, b1_dyn, b2_dyn):tone_stack:dc_blk:*(makeup);
        wetR = xR:in_hpf:*(sag_gain):pre_core4(g_stg1, g_stg2, b1_dyn, b2_dyn):tone_stack:dc_blk:*(makeup);
    };
