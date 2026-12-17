// effects/lushphs/lushphs.dsp
//
// Zero-SDRAM 4/10/12-Stage OTA & Stereo Phaser ("LUSH PHS") implemented in FAUST
//
// Hardware-Referenced Specifications:
//   - Electro-Harmonix Small Stone (CA3094 / EH1048 / LM13700 OTA Schematic):
//       * 4-stage 1st-order all-pass ladder (2 notches)
//       * Normal mode: 100..800 Hz & 550..4,200 Hz (~5.5x ratio)
//       * Color mode (Res feedback): expands to 70..1,300 Hz & 280..7,000 Hz with OTA bite
//   - Boss PH-2 Super Phaser (Emma Anderson's Lush *Gala* / *Spooky* rig):
//       * Mode I (`PH2 10`): 10-stage (5 deep liquid notches)
//       * Mode II (`PH2 12`): 12-stage (6 dense, glassy 4AD shimmer notches)
//       * LFO rate range: 0.07 Hz (14 s/cycle) .. 10.0 Hz (100 ms/cycle) + BPM sync
//   - Mu-Tron Bi-Phase nod (`BIPHS` + `Spread`):
//       * Dual 6-stage stereo cascade with wide L/R LFO phase offset (`Spread` 0..180 deg)
//         and cross-stereo shimmer feedback
//
// Credits & Thanks: David Cockerell (Electro-Harmonix Small Stone OTA phaser);
// Mike Beigel (Mu-Tron Bi-Phase); Emma Anderson / Lush (12-stage 4AD phaser sound).

declare name "Lush Phs";
declare zd2_filename "HVLSHPHS";
declare zd2_id "0600a0c3";
declare author "hverv";
declare version "1.00";
declare zd2_display "LUSH PHS";
declare zd2_badge "LP";
declare description "Zero-SDRAM 4/10/12-stage OTA & stereo phaser inspired by EHX Small Stone (4-stage + Color), Boss PH-2 Super Phaser (10/12-stage), and Mu-Tron Bi-Phase (STONE, PH2 10, PH2 12, BIPHS). Thanks to David Cockerell (Small Stone), Mike Beigel (Bi-Phase), and Emma Anderson / Lush.";
declare credits "David Cockerell (Electro-Harmonix Small Stone OTA phaser); Mike Beigel (Mu-Tron Bi-Phase); Emma Anderson / Lush (12-stage 4AD phaser sound)";
declare zd2_dspload "33";
declare zd2_footswitch "true";

import("stdfaust.lib");
import("pedal.lib");

// ---- 9 Knobs (3 Pages on Zoom MS-70CDR+) ----
mode_sel = hslider("Mode[1][values:STONE|PH2 10|PH2 12|BIPHS|STN M|P10 M|P12 M|BIP M][tooltip:Phaser topology & output (0..3 stereo: STONE 4-stage, PH2 10, PH2 12, BIPHS 6-stage; 4..7 mono-summed: STN M, P10 M, P12 M, BIP M).]", 1, 0, 7, 1);
rate_hz = hslider("Rate[2][zoom:lfo_sync][tooltip:Primary / Left LFO sweep speed (0.07..10.0 Hz + BPM-synced note subdivisions; 0.45 Hz classic 4AD swirl).]", 0.45, 0.07, 10.0, 0.01);
depth_k = hslider("Depth[3][tooltip:Exponential notch sweep depth (0..100).]", 70, 0, 100, 1)*0.01:si.smoo;
res_k = hslider("Res[4][tooltip:Resonant feedback / Small Stone Color intensity (0..100).]", 55, 0, 100, 1)*0.01:si.smoo;
center_k = hslider("Center[5][tooltip:Manual notch center frequency bias (0 = dark bass sweep, 50 = classic vocal mid, 100 = bright glassy highs).]", 50, 0, 100, 1)*0.01:si.smoo;
spread_k = hslider("Spread[6][tooltip:Stereo L/R LFO phase offset when Rate2 = 0 (0 = mono linked, 65 = wide Lush stereo, 100 = 180-deg Bi-Phase swirl).]", 65, 0, 100, 1)*0.01:si.smoo;
rate2_hz = hslider("Rate2[7][unit:Hz][tooltip:Independent Right-channel LFO rate for asynchronous Mu-Tron Bi-Phase polyrhythms (0.00 = linked to Rate + Spread; 0.07..10.0 Hz = free R sweep).]", 0.0, 0.0, 10.0, 0.01);
mix_k = hslider("Mix[8][tooltip:Dry/Wet phase cancellation blend (50 = classic unity maximum notch cancellation, 100 = vibrato-like wet).]", 50, 0, 100, 1)*0.01:si.smoo;
level_k = hslider("Level[9][curve:stock_vol][tooltip:Master output level (80 is unity).]", 80, 0, 100, 1):si.smoo;

SR = ma.SR;
PI = ma.PI;

ema_hz(hz) = u*(1.0-u*(0.47537-u*(0.12210-0.01324*u)))
    with {
        u = min(3.0, 2.0*PI*hz/SR);
    };

sel4(m, v0, v1, v2, v3) = ba.if(m<0.5, v0, ba.if(m<1.5, v1, ba.if(m<2.5, v2, v3)));

// ---- 1. Block-Rate Mode, Sweep Range & Feedback Coefficients ----
mode_raw = int(aa.clip(0.0, 7.0, floor(mode_sel+0.5)));
is_mono = mode_raw>=4;
mode_i = ba.if(is_mono, mode_raw-4, mode_raw);
w_stone = ba.if(mode_i==0, 1.0, 0.0):si.smoo;
w_ph10 = ba.if(mode_i==1, 1.0, 0.0):si.smoo;
w_ph12 = ba.if(mode_i==2, 1.0, 0.0):si.smoo;
w_biph = max(0.0, 1.0-w_stone-w_ph10-w_ph12);

// Feedback gain (bounded <= 0.80 for lush vocal resonance without self-oscillation)
fb_g = res_k*(w_stone*0.76+w_ph10*0.72+w_ph12*0.68+w_biph*0.74);
// Subtle cross-channel feedback in BIPHS mode
x_fb = w_biph*0.22;

dc_a = ema_hz(18.0);

// Center frequency bias & exponential octave sweep span
// Base center spans ~180 Hz .. 2,400 Hz; Depth sweeps +/-2.6 octaves (70 Hz .. 7 kHz in STONE)
oct_center = 7.49+center_k*3.70;
oct_span = depth_k*(w_stone*2.75+w_ph10*2.35+w_ph12*2.15+w_biph*2.50);

// Dry/wet phase mix (50% = exact 0.5*dry + 0.5*wet maximum notch depth, boosted slightly for unity RMS)
mix_c = aa.clip(0.0, 1.0, mix_k);
dry_g = 1.0-mix_c;
wet_g = mix_c;

// ---- 2. Stereo Phase-Offset / Dual-Rate Quasi-Logarithmic LFO ----
// Spread 0..100 maps 0..180 deg (0..pi rad); BIPHS adds extra stereo width.
// When Rate2 > 0, Right channel runs on an independent asynchronous LFO (Bi-Phase polyrhythm).
ph_rad = min(PI, (spread_k+w_biph*0.25)*PI);
lfoL = pd_osc(rate_hz);
lfoR_sync = pd_oscp(rate_hz, ph_rad);
lfoR_free = pd_osc(max(0.07, rate2_hz));
lfoR = ba.if(rate2_hz>0.03, lfoR_free, lfoR_sync);

// Map LFO [-1, +1] -> 1st-order bilinear all-pass coefficient g = (tan(pi*f/SR) - 1) / (tan(pi*f/SR) + 1)
apf_coeff(lfo_v) = (t-1.0)/(t+1.0)
    with {
        hz = aa.clip(55.0, min(9500.0, SR*0.32), pow(2.0, oct_center+oct_span*lfo_v));
        w = min(0.92, PI*hz/SR);
        // 3rd-order Maclaurin tan(w) ~= w * (1 + w^2/3), division-free & accurate
        t = w*(1.0+0.3333333*w*w);
    };

gL = apf_coeff(lfoL);
gR = apf_coeff(lfoR);

// ---- 3. 12-Stage Bilinear All-Pass Cascade (Tapping 4, 6, 10, 12 Stages) ----
// Zero SDRAM: 24 allpass states + 2 feedback + 2 DC states = ~112 B fast state!
ap1(g, x) = pd_allpass1(g, x);

chain12(g, x) = y
    with {
        s1 = ap1(g, x);
        s2 = ap1(g, s1);
        s3 = ap1(g, s2);
        s4 = ap1(g, s3);
        s5 = ap1(g, s4);
        s6 = ap1(g, s5);
        s7 = ap1(g, s6);
        s8 = ap1(g, s7);
        s9 = ap1(g, s8);
        s10 = ap1(g, s9);
        s11 = ap1(g, s10);
        s12 = ap1(g, s11);
        y = w_stone*s4+w_ph10*s10+w_ph12*s12+w_biph*s6;
    };

// ---- 4. Stereo Resonant Phaser Core with OTA Soft-Clipped Feedback ----
ota_sat(x) = s_n+w_stone*(s_s-s_n)
    with {
        s_n = pd_soft_clip_adaa(x);
        s_s = pd_soft_clip_adaa(x*1.12)*0.92;
    };

phaser_step(inL, inR, fbL, fbR) = outL, outR
    with {
        // Negative feedback gives classic Small Stone / PH-2 vocal resonance
        f_inL = inL-fb_g*((1.0-x_fb)*fbL+x_fb*fbR);
        f_inR = inR-fb_g*((1.0-x_fb)*fbR+x_fb*fbL);
        // Gentle OTA saturation in STONE / feedback path
        satL = ota_sat(f_inL);
        satR = ota_sat(f_inR);
        rawL = chain12(gL, satL);
        rawR = chain12(gR, satR);
        outL = rawL-pd_ema(dc_a, rawL);
        outR = rawR-pd_ema(dc_a, rawR);
    };

phaser_core(inL, inR) = phaser_step(inL, inR)~(_, _);

// Unity makeup with resonance gain compensation (fades to exact 1.0 at Mix=0 so dry never drops)
out_mkup = (1.0+1.04*mix_c*(1.0-mix_c))/(1.0+0.34*fb_g*min(1.0, 2.0*mix_c));

process(xL, xR) = (xL, xR, phaser_core(xL, xR)):mix_out
    with {
        mono_w_g = ba.if(rate2_hz>0.03, 0.64, 0.50+0.14*min(1.0, spread_k+w_biph*0.25));
        mix_out(dL, dR, wL, wR) = (dryL*dry_g+wetL*wet_g)*out_mkup*level_k, (dryR*dry_g+wetR*wet_g)*out_mkup*level_k
            with {
                dM = 0.5*(dL+dR);
                wM = (wL+wR)*mono_w_g;
                dryL = ba.if(is_mono, dM, dL);
                dryR = ba.if(is_mono, dM, dR);
                wetL = ba.if(is_mono, wM, wL);
                wetR = ba.if(is_mono, wM, wR);
            };
    };
