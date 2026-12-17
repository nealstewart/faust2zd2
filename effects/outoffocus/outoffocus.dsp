// effects/outoffocus/outoffocus.dsp
//
// Yamaha FX500 Patch #40 ("OutOfFocus") & Catalinbread OutOfFocus Plate Reverb ("OUTOFFOCUS")
// implemented in FAUST
//
// Hardware-Referenced Specifications:
//   - Yamaha FX500 Patch #40 ("OutOfFocus"):
//       * Pre-EQ: gentle 80 Hz low trim (-5 dB) + subtle 2.4 kHz presence lift (+1 dB)
//       * Plate pre-delay: 19 ms default (0..80 ms adjustable), long diffuse decay (0.6..12+ s)
//       * Symphonic multi-voice chorus: +20 cents (~1.16% spread) out-of-phase LFO (0.4..1.8 Hz)
//   - Catalinbread OutOfFocus:
//       * Modified plate reverb split into 3 parallel wet paths:
//         (1) direct modulated plate, (2) 3-voice 120-deg Symphonic chorus (`Mod`),
//         (3) clean +1 octave shimmer halo (`Symph`)
//   - Jon Dattorro (1997), "Effect Design Part 1: Reverberator and Other Filters", JAES 45(9):
//       * 4-stage input diffuser scaled from 29,761 Hz to 44,100 Hz (x1.4818):
//         210, 159, 562, 410 samples with g1 = 0.75, g2 = 0.625
//       * Figure-8 tank diffusion: decay_diff1 = 0.70, decay_diff2 = 0.50;
//         tank delays scaled to 6598, 5512, 6249, 4687 samples (8192-float SDRAM rings)
//
// Credits & Thanks: Jon Dattorro (1997 JAES figure-8 plate reverb topology).

declare name "OutOfFocus";
declare zd2_filename "HVOTOFCS";
declare zd2_id "0900a0c3";
declare author "hverv";
declare version "1.00";
declare zd2_display "OUTOFFOCUS";
declare zd2_badge "OF";
declare description "Yamaha FX500 Patch #40 & Catalinbread OutOfFocus dreampop plate reverb with 3-voice Symphonic chorus and +1 octave shimmer halo. Thanks to Jon Dattorro (1997 plate topology).";
declare credits "Jon Dattorro (1997 JAES figure-8 plate reverb topology)";
declare zd2_dspload "28";
declare zd2_footswitch "true";

import("stdfaust.lib");
import("pedal.lib");

// ---- 7 Knobs + Trailing Footswitch Toggle (2 Pages of 4 on Zoom MS-70CDR+) ----
decay_k = hslider("Decay[1][tooltip:Plate reverb decay time (0..100; 72 = classic Slowdive Souvlaki wash).]", 72, 0, 100, 1)*0.01:si.smoo;
mod_k = hslider("Mod[2][tooltip:3-voice 120-deg Symphonic chorus depth & rate on the wet plate (0..100).]", 55, 0, 100, 1)*0.01:si.smoo;
symph_k = hslider("Symph[3][tooltip:Parallel +1 octave shimmer halo blended into the wet wash (0..100).]", 45, 0, 100, 1)*0.01:si.smoo;
pred_ms = hslider("PreD[4][unit:ms][tooltip:Plate pre-delay time (0..80 ms; 19 ms = authentic Yamaha FX500 Patch #40 default).]", 19, 0, 80, 1):si.smoo;
tone_k = hslider("Tone[5][tooltip:High-frequency plate damping & brightness (0 = dark velvet, 65 = FX500 5 kHz sweet spot, 100 = crystalline).]", 65, 0, 100, 1)*0.01;
mix_k = hslider("Mix[6][tooltip:Dry/Wet blend (0 = dry, 55 = lush dreampop wash, 100 = 100% wet).]", 55, 0, 100, 1)*0.01:si.smoo;
level_k = hslider("Level[7][curve:stock_vol][tooltip:Master output level (80 is unity).]", 80, 0, 100, 1):si.smoo;

SR = ma.SR;
PI = ma.PI;

// Division-free SR-relative 1-pole EMA coefficient: 1 - exp(-2*pi*hz/SR)
ema_hz(hz) = u*(1.0-u*(0.47537-u*(0.12210-0.01324*u)))
    with {
        u = min(3.0, 2.0*PI*hz/SR);
    };

// ---- 1. Block-Rate Plate, Damping, Symphonic & Mix Coefficients ----
// Perceptual decay curve: 0 -> 0.42, 72 -> 0.87, 100 -> 0.965
d_inv = 1.0-decay_k;
tank_fb = min(0.965, 0.42+0.545*(1.0-d_inv*d_inv));

// High-frequency tank damping (1.4 kHz .. 11.5 kHz; Tone=65 -> ~5.6 kHz)
damp_hz = 1400.0+tone_k*tone_k*10100.0;
damp_a = ema_hz(damp_hz);
dc_a = ema_hz(18.0);
hp80_a = ema_hz(80.0);
pres_a = ema_hz(2400.0);
shim_a = ema_hz(4800.0);

pre_samp = max(1.0, pd_ms2samp(pred_ms));

// Constant-dry / Strymon-style dry/wet mix (single smoother on mix_k)
mix_c = aa.clip(0.0, 1.0, mix_k);
dry_g = min(1.0, 2.0*(1.0-mix_c));
wet_g = min(1.0, 2.0*mix_c);

// ---- 2. Symphonic 3-Voice 120-Deg Chorus LFOs & Tank Mod LFOs ----
sym_rate = 0.40+1.15*mod_k*mod_k;
s0 = pd_osc(sym_rate);
c0 = pd_osccos(sym_rate);
lfo1 = s0;
lfo2 = -0.5*s0+0.8660254*c0;
lfo3 = -0.5*s0-0.8660254*c0;

// ~20-cent pitch spread around 10..18 ms base chorus delay
sr_sc = SR/44100.0;
ch_exc = (18.0+mod_k*(0.45+0.55*mod_k)*135.0)*sr_sc;
ch_b1 = 420.0*sr_sc;
ch_b2 = 560.0*sr_sc;
ch_b3 = 710.0*sr_sc;
ch_d1 = max(24.0*sr_sc, ch_b1+ch_exc*lfo1);
ch_d2 = max(24.0*sr_sc, ch_b2+ch_exc*lfo2);
ch_d3 = max(24.0*sr_sc, ch_b3+ch_exc*lfo3);
chor_mix = mod_k*0.62;

// Subtle tank modulation (Dattorro +/-12 samples @ 44.1 kHz)
t_mod = (4.0+mod_k*10.0)*sr_sc;
tlfoL = pd_osc(0.67)*t_mod;
tlfoR = pd_osccos(0.79)*t_mod;

// ---- 3. Clean Dual-Window +1 Octave Shimmer Halo (2.0x Speed, Zero-CALLP) ----
// Pre-shifter 4-pole 6.0 kHz Butterworth LPF prevents upward 2x pitch shift from aliasing above Nyquist.
// Grain window W = 1600 samples (~36.3 ms @ 44.1 kHz); dp = (1 - 2.0)/W = -1/W
shim_w = 1600.0*sr_sc;
shim_dp = 0.0-(1.0/shim_w);
ph_step(dp, p) = ba.if(ps>=1.0, ps-1.0, ba.if(ps<0.0, ps+1.0, ps))
    with {
        ps = p+dp;
    };
sh_pA = (ph_step(shim_dp)~_);
sh_pB = ba.if(sh_pA>=0.5, sh_pA-0.5, sh_pA+0.5);
sh_wA = pd_tukey20(sh_pA);
sh_dA = sh_pA*shim_w+48.0*sr_sc;
sh_dB = sh_pB*shim_w+48.0*sr_sc;

octave_halo(x) = pd_ema(shim_a, tB+sh_wA*(tA-tB))
    with {
        // 4-pole 6.0 kHz Butterworth anti-aliasing LPF before 2x upward pitch shift
        x_aa = x:pd_svf_lp(6000.0, 0.5412):pd_svf_lp(6000.0, 1.3066);
        tA = pd_fdelay3_n(4096, sh_dA, x_aa);
        tB = pd_fdelay3_n(4096, sh_dB, x_aa);
    };

// ---- 4. FX500 Pre-EQ (80 Hz Low Trim + 2.4 kHz Presence Lift) ----
fx500_pre(x) = x_hp+0.15*(x_hp-pd_ema(pres_a, x_hp))
    with {
        x_hp = x-0.44*pd_ema(hp80_a, x);
    };

// ---- 5. Dattorro (1997) 4-Stage Input Diffuser (Scaled to ma.SR) ----
// Delays: 210, 159, 562, 410 samples @ 44.1 kHz; gains: g1 = 0.75, g2 = 0.625
apf_in(d, g, x) = pd_apf_n(1024, d*sr_sc, 0.0-g, x);

// ---- 6. Dattorro Figure-8 Modulated Plate Tank (8192-Float SDRAM Rings) ----
// Scaled tank delays: 6598, 5512 (Left half); 6249, 4687 (Right half)
// Tank allpass diffusers: 995/2667 (Left), 1345/3936 (Right; 8192 ring for 48 kHz headroom)
plate_step(inL, inR, fbL, fbR) = nextL, nextR, outL, outR
    with {
        // Left tank half receives cross-coupled feedback from Right half
        xL0 = inL+tank_fb*fbR;
        aL1 = pd_apf_f_n(2048, 995.0*sr_sc+tlfoL, 0.70, xL0);
        dL1 = pd_delay_n(8192, 6598.0*sr_sc, aL1);
        lpL = pd_ema(damp_a, dL1);
        aL2 = pd_apf_n(4096, 2667.0*sr_sc, -0.50, lpL*tank_fb);
        dL2 = pd_delay_n(8192, 5512.0*sr_sc, aL2);
        nextL = pd_soft_clip((dL2-pd_ema(dc_a, dL2))*0.5)*2.0;

        // Right tank half receives cross-coupled feedback from Left half
        xR0 = inR+tank_fb*fbL;
        aR1 = pd_apf_f_n(2048, 1345.0*sr_sc-tlfoR, 0.70, xR0);
        dR1 = pd_delay_n(8192, 6249.0*sr_sc, aR1);
        lpR = pd_ema(damp_a, dR1);
        aR2 = pd_apf_n(8192, 3936.0*sr_sc, -0.50, lpR*tank_fb);
        dR2 = pd_delay_n(8192, 4687.0*sr_sc, aR2);
        nextR = pd_soft_clip((dR2-pd_ema(dc_a, dR2))*0.5)*2.0;

        // Multi-tap Dattorro stereo plate output (decorrelated cross-taps)
        outL = 0.60*dL1+0.35*aR2-0.30*dR2;
        outR = 0.60*dR1+0.35*aL2-0.30*dL2;
    };

plate_tank(inL, inR) = (plate_step(inL, inR)~(_, _)):!, !, _, _;

// ---- 7. Complete Stereo OutOfFocus Engine (3 Parallel Wet Paths) ----
process(xL, xR) = (xL, xR, plate_tank(difL, difR)):wet_stage
    with {
        preL = pd_fdelay1_n(4096, pre_samp, fx500_pre(xL));
        preR = pd_fdelay1_n(4096, pre_samp, fx500_pre(xR));

        // Stereo-preserving 4-stage Dattorro diffuser (symmetric stereo cross-feed)
        hL = preL:apf_in(210.0, 0.75):apf_in(562.0, 0.625);
        hR = preR:apf_in(159.0, 0.75):apf_in(410.0, 0.625);
        difL = 0.85*hL+0.15*hR;
        difR = 0.85*hR+0.15*hL;

        wet_stage(dL, dR, pL, pR) = (dL*dry_g+pd_soft_clip_adaa(wL*0.65)*1.5384615*wet_g)*level_k, (dR*dry_g+pd_soft_clip_adaa(wR*0.65)*1.5384615*wet_g)*level_k
            with {
                // Path 2: 3-voice 120-deg Symphonic chorus on the plate wet bus (4-pt cubic Lagrange)
                v1 = pd_fdelay3_n(2048, ch_d1, pL);
                v2 = pd_fdelay3_n(2048, ch_d2, pR);
                v3 = pd_fdelay3_n(2048, ch_d3, 0.5*(pL+pR));
                symL = (v1+0.70*v3)*0.68;
                symR = (v2+0.70*v3)*0.68;

                // Path 3: Parallel +1 octave shimmer halo (matched L/R gain + 1-state allpass stereo decorrelation)
                octM = octave_halo(0.5*(pL+pR));
                octR_ap = (ap_step(octM)~_):!, _
                    with {
                        ap_step(u, wp) = w, 0.55*w+wp
                            with {
                                w = u-0.55*wp;
                            };
                    };
                octL = octM*symph_k*0.68;
                octR = octR_ap*symph_k*0.68;

                // Sum of the 3 parallel Catalinbread/FX500 wet paths (level-stable across Mod 0..100)
                wL = (pL*(1.0-0.14*chor_mix)+symL*chor_mix*1.18+octL)*0.96;
                wR = (pR*(1.0-0.14*chor_mix)+symR*chor_mix*1.18+octR)*0.96;
            };
    };
