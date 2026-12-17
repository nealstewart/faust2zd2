// effects/etherrvb/etherrvb.dsp
//
// Full-SDRAM 8x8 Ambient Cloud, Shimmer, Dark Sub-Octave & Freeze FDN Reverb ("ETHER RVB")
// implemented in FAUST
//
// Hardware-Referenced Specifications:
//   - Strymon BigSky (Cloud & Shimmer):
//       * Heavy 4-stage stereo pre-diffuser smearing pick transients into synth-like pads
//       * Full-SDRAM 8x8 unitary Fast Walsh-Hadamard FDN tank (coprime prime lengths
//         4211, 5189, 6323, 7639, 9103, 10723, 12527, 14897 samples @ 44.1 kHz in 16384-float rings,
//         ~95..338 ms, ~624 KB / 705.6 KB slot SDRAM) with quadrature LFO modulation and T60-matched damping
//       * +12 st (+1 octave, 2.0x) shimmer regenerated smoothly inside the feedback loop
//   - Walrus Audio Slo (Dark & Dream):
//       * DARK : -12 st (-1 octave, 0.5x) sub-octave shadow injected into tank return with 1.8 kHz LPF
//       * Freeze (`HOLD`): latching infinite pad muting tank input and setting lossless feedback
//         with DC-safe HPF and soft-clip ceiling while tank modulation keeps shimmering
//   - OBNE Dark Star (`ANGEL`):
//       * Dual harmonic choir shimmer (+7 st perfect 5th 1.4983x + +12 st octave 2.0x)
//
// Credits & Thanks: Manfred Schroeder (all-pass diffusion); Michael Gerzon (unitary Hadamard FDN);
// Jean-Marc Jot (T60-matched FDN damping); Pete Celi (Strymon BigSky Cloud/Shimmer);
// Brady Smith & Seth McCarroll (OBNE Dark Star).

declare name "Ether Rvb";
declare zd2_filename "HVETHRVB";
declare zd2_id "0900a0c1";
declare author "hverv";
declare version "1.00";
declare zd2_display "ETHER RVB";
declare zd2_badge "ER";
declare description "Full-SDRAM 8x8 Hadamard FDN ambient cloud & shimmer reverb inspired by Strymon BigSky (Cloud/Shimmer), Walrus Audio Slo (Dark/Dream Freeze), and OBNE Dark Star (CLOUD, SHIM, DARK, ANGEL). Thanks to Manfred Schroeder, Michael Gerzon, Jean-Marc Jot, Pete Celi, and Brady Smith & Seth McCarroll.";
declare credits "Manfred Schroeder (all-pass diffusion); Michael Gerzon (unitary Hadamard FDN); Jean-Marc Jot (T60-matched FDN damping); Pete Celi (Strymon BigSky Cloud/Shimmer); Brady Smith & Seth McCarroll (OBNE Dark Star)";
declare zd2_dspload "48";
declare zd2_footswitch "true";
declare zd2_sdram_limit "705600";

import("stdfaust.lib");
import("pedal.lib");

// ---- 9 Knobs (3 Pages on Zoom MS-70CDR+) ----
mode_sel = hslider("Mode[1][values:CLOUD|SHIM|DARK|ANGEL][tooltip:Cloud engine (CLOUD = BigSky Cloud 8x8 FDN, SHIM = +12st shimmer, DARK = Slo -12st sub-octave, ANGEL = +5th/+1oct Dark Star choir).]", 0, 0, 3, 1);
decay_k = hslider("Decay[2][tooltip:8x8 FDN reverb tail length (0..100; 75 = lush ambient cloud, 100 = near-infinite wash).]", 75, 0, 100, 1)*0.01:si.smoo;
shim_k = hslider("Shim[3][tooltip:Pitch-shifter regeneration amount in SHIM/DARK/ANGEL; extra input diffusion bloom in CLOUD (0..100).]", 45, 0, 100, 1)*0.01:si.smoo;
mod_k = hslider("Mod[4][tooltip:Dreamy Slo-style quadrature tank modulation depth (0..100).]", 40, 0, 100, 1)*0.01:si.smoo;
tone_k = hslider("Tone[5][tooltip:FDN tank damping / brightness (0 = dark velvet, 60 = balanced cloud, 100 = crystalline).]", 60, 0, 100, 1)*0.01;
pred_ms = hslider("PreD[6][unit:ms][tooltip:Stereo pre-delay before diffusion (0..120 ms; separates dry attack from pad).]", 25, 0, 120, 1):si.smoo;
freeze_sw = hslider("Freeze[7][values:OFF|HOLD][tooltip:Walrus Slo Dream infinite latching pad (OFF = normal decay, HOLD = freezes tank and mutes new input).]", 0, 0, 1, 1):si.smoo;
mix_k = hslider("Mix[8][tooltip:Dry/Wet blend (0 = dry, 55 = lush ambient pad, 100 = 100% wet).]", 55, 0, 100, 1)*0.01:si.smoo;
level_k = hslider("Level[9][curve:stock_vol][tooltip:Master output level (80 is unity).]", 80, 0, 100, 1):si.smoo;

SR = ma.SR;
PI = ma.PI;
sr_sc = SR/44100.0;

ema_hz(hz) = u*(1.0-u*(0.47537-u*(0.12210-0.01324*u)))
    with {
        u = min(3.0, 2.0*PI*hz/SR);
    };

// ---- 1. Block-Rate Mode, Freeze, T60 Decay & Damping Coefficients ----
mode_i = int(aa.clip(0.0, 3.0, floor(mode_sel+0.5)));
is_dark_raw = ba.if(mode_i==2, 1.0, 0.0);
is_shim = ba.if(mode_i==1, 1.0, 0.0):si.smoo;
is_dark = is_dark_raw:si.smoo;
is_angel = ba.if(mode_i==3, 1.0, 0.0):si.smoo;
is_cloud = max(0.0, 1.0-is_shim-is_dark-is_angel);

// Snap smoothed Freeze to exact 1.0 once settled so HOLD is lossless
frz = max(aa.clip(0.0, 1.0, freeze_sw), float(freeze_sw>0.995));
in_gate = 1.0-frz;

// Per-line T60-matched decay gains across 8 coprime prime lengths (sized for 48 kHz headroom in 16384 rings)
d_inv = 1.0-decay_k;
fb_norm = min(0.985, 0.46+0.525*(1.0-d_inv*d_inv));
fb_u = (1.0-fb_norm)*(1.0-frz);
L_avg = 8826.5;
g0 = 1.0-(4211.0/L_avg)*fb_u;
g1 = 1.0-(5189.0/L_avg)*fb_u;
g2 = 1.0-(6323.0/L_avg)*fb_u;
g3 = 1.0-(7639.0/L_avg)*fb_u;
g4 = 1.0-(9103.0/L_avg)*fb_u;
g5 = 1.0-(10723.0/L_avg)*fb_u;
g6 = 1.0-(12527.0/L_avg)*fb_u;
g7 = 1.0-(14897.0/L_avg)*fb_u;
h_scale = 0.35355339;
// 1 / sqrt(8) for unitary H_8

// Input diffusion gain (boosted by Shim knob in CLOUD mode for BigSky bloom)
apf_g = 0.0-(0.56+0.16*is_cloud*shim_k);

// Tank low-pass damping (1.6 kHz .. 9.0 kHz; Tone=60 -> ~4.3 kHz velvet cloud; bypassed in HOLD)
damp_hz = 1600.0+tone_k*tone_k*7400.0;
damp_a = ema_hz(damp_hz);
hp_a = max(ema_hz(6.0), ema_hz(55.0+decay_k*45.0)*(1.0-frz));
shim_lp = ema_hz(5200.0);
dark_lp = ema_hz(1800.0);

pre_samp = max(1.0, pd_ms2samp(pred_ms));

// Constant-dry Strymon mix
mix_c = aa.clip(0.0, 1.0, mix_k);
dry_g = min(1.0, 2.0*(1.0-mix_c));
wet_g = min(1.0, 2.0*mix_c);

// ---- 2. Four Decorrelated Tank Modulation LFOs ----
mod_ex = (3.0+mod_k*(0.5+0.5*mod_k)*16.0)*sr_sc;
lfo0 = pd_osc(0.23)*mod_ex;
lfo1 = pd_osccos(0.31)*mod_ex;
lfo2 = pd_osc(0.41)*mod_ex;
lfo3 = pd_osccos(0.53)*mod_ex;

// ---- 3. Dual-Tap Granular Pitch Shifters (Zero-CALLP, Shared 4096 Ring) ----
gr_w = 1600.0*sr_sc;
dp_A = ba.if(is_dark_raw>0.5, 0.5/gr_w, 0.0-(1.0/gr_w));
dp_B = 0.0-(0.498307/gr_w);

ph_step(dp, p) = ba.if(ps>=1.0, ps-1.0, ba.if(ps<0.0, ps+1.0, ps))
    with {
        ps = p+dp;
    };

pA0 = (ph_step(dp_A)~_);
pA1 = ba.if(pA0>=0.5, pA0-0.5, pA0+0.5);
wA0 = pd_tukey20(pA0);
dA0 = pA0*gr_w+32.0*sr_sc;
dA1 = pA1*gr_w+32.0*sr_sc;

pB0 = (ph_step(dp_B)~_);
pB1 = ba.if(pB0>=0.5, pB0-0.5, pB0+0.5);
wB0 = pd_tukey20(pB0);
dB0 = pB0*gr_w+32.0*sr_sc;
dB1 = pB1*gr_w+32.0*sr_sc;

sh_inj = shim_k*0.36*(1.0-frz)*(is_shim+is_dark*1.15+is_angel*0.85);

// ---- 4. Full-SDRAM 8x8 Unitary Fast Walsh-Hadamard FDN Tank + Regenerative Pitch Shifter ----
fdn_step(inL, inR, w0, w1, w2, w3, w4, w5, w6, w7) = nw0, nw1, nw2, nw3, nw4, nw5, nw6, nw7, outL, outR
    with {
        // Subtract 1 sample to compensate for Faust's implicit z^-1 feedback delay (`~`)
        t0 = pd_fdelay1_n(16384, 4211.0*sr_sc-1.0+lfo0, w0);
        t1 = pd_fdelay1_n(16384, 5189.0*sr_sc-1.0-lfo0, w1);
        t2 = pd_fdelay1_n(16384, 6323.0*sr_sc-1.0+lfo1, w2);
        t3 = pd_fdelay1_n(16384, 7639.0*sr_sc-1.0-lfo1, w3);
        t4 = pd_fdelay1_n(16384, 9103.0*sr_sc-1.0+lfo2, w4);
        t5 = pd_fdelay1_n(16384, 10723.0*sr_sc-1.0-lfo2, w5);
        t6 = pd_fdelay1_n(16384, 12527.0*sr_sc-1.0+lfo3, w6);
        t7 = pd_fdelay1_n(16384, 14897.0*sr_sc-1.0-lfo3, w7);

        // Regenerative pitch-shifter fed from tank sum (2-pole 6.4 kHz Butterworth anti-aliasing LPF)
        sh_src = pd_svf_lp(6400.0, 0.7071, 0.125*(t0+t1+t2+t3+t4+t5+t6+t7));
        sA0 = pd_fdelay3_n(4096, dA0, sh_src);
        sA1 = pd_fdelay3_n(4096, dA1, sh_src);
        vA = sA1+wA0*(sA0-sA1);

        sB0 = pd_fdelay3_n(4096, dB0, sh_src);
        sB1 = pd_fdelay3_n(4096, dB1, sh_src);
        vB = sB1+wB0*(sB0-sB1);

        sh_up = pd_ema(shim_lp, vA*(is_shim+is_angel*0.58)+vB*(is_angel*0.58));
        sh_dn = pd_ema(dark_lp, vA);
        sh_raw = sh_up+is_dark*(sh_dn-sh_up);
        sh_fb = sh_raw*sh_inj;

        // Per-line T60-matched decay + 8x8 Fast Walsh-Hadamard Transform (3 butterfly stages)
        d0 = t0*g0;
        d1 = t1*g1;
        d2 = t2*g2;
        d3 = t3*g3;
        d4 = t4*g4;
        d5 = t5*g5;
        d6 = t6*g6;
        d7 = t7*g7;

        a0 = d0+d1;
        a1 = d0-d1;
        a2 = d2+d3;
        a3 = d2-d3;
        a4 = d4+d5;
        a5 = d4-d5;
        a6 = d6+d7;
        a7 = d6-d7;

        b0 = a0+a2;
        b1 = a1+a3;
        b2 = a0-a2;
        b3 = a1-a3;
        b4 = a4+a6;
        b5 = a5+a7;
        b6 = a4-a6;
        b7 = a5-a7;

        h0 = (b0+b4)*h_scale;
        h1 = (b1+b5)*h_scale;
        h2 = (b2+b6)*h_scale;
        h3 = (b3+b7)*h_scale;
        h4 = (b0-b4)*h_scale;
        h5 = (b1-b5)*h_scale;
        h6 = (b2-b6)*h_scale;
        h7 = (b3-b7)*h_scale;

        // Smooth velvet LPF damping (exact bypass in HOLD) + DC-safe HPF + soft-clip safety
        tfilt(x) = pd_soft_clip((sh-pd_ema(hp_a, sh))*0.5)*2.0
            with {
                lp = pd_ema(damp_a, x);
                sh = lp+frz*(x-lp);
            };

        injL = inL*0.36;
        injR = inR*0.36;

        nw0 = tfilt(h0+injL+sh_fb);
        nw1 = tfilt(h1+injR-sh_fb);
        nw2 = tfilt(h2+injL+sh_fb);
        nw3 = tfilt(h3-injR-sh_fb);
        nw4 = tfilt(h4-injL+sh_fb);
        nw5 = tfilt(h5+injR-sh_fb);
        nw6 = tfilt(h6+injL+sh_fb);
        nw7 = tfilt(h7+injR-sh_fb);

        // Wide decorrelated stereo output + mono-compatible 1-state allpass-decorrelated direct shimmer bloom
        sh_R = (ap_step(sh_fb)~_):!, _
            with {
                ap_step(u, wp) = w, 0.55*w+wp
                    with {
                        w = u-0.55*wp;
                    };
            };
        outL = 0.42*(t0-t2+t4-t6)+0.22*(t1-t5)+sh_fb*0.50;
        outR = 0.42*(t1-t3+t5-t7)+0.22*(t2-t6)+sh_R*0.50;
    };

fdn_tank(inL, inR) = (fdn_step(inL, inR)~(_, _, _, _, _, _, _, _)):!, !, !, !, !, !, !, !, _, _;

// ---- 5. Complete Stereo 8x8 Cloud Reverb Engine ----
process(xL, xR) = (xL, xR, fdn_tank(difL, difR)):mix_out
    with {
        gL = xL*in_gate;
        gR = xR*in_gate;

        preL = pd_fdelay1_n(8192, pre_samp, gL);
        preR = pd_fdelay1_n(8192, pre_samp, gR);

        // 4-stage stereo pre-diffuser with M/S rotation for instant synth-pad wash
        apf(d, x) = pd_apf_n(1024, d*sr_sc, apf_g, x);
        hL = preL:apf(211.0):apf(353.0);
        hR = preR:apf(239.0):apf(389.0);
        difL = (hL+hR)*0.70710678;
        difR = (hL-hR)*0.70710678;

        mix_out(dL, dR, wL, wR) = (dL*dry_g+pd_soft_clip_adaa(wL*0.72)*1.52*wet_g)*level_k, (dR*dry_g+pd_soft_clip_adaa(wR*0.72)*1.52*wet_g)*level_k;
    };
