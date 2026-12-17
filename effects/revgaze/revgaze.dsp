// effects/revgaze/revgaze.dsp
//
// Shoegaze Reverse Reverb & Swell Engine ("REV GAZE") implemented in FAUST
//
// Hardware-Referenced Specifications:
//   - Yamaha SPX90 Reverse Gate (Prog. #17 / #25):
//       * 31.25 kHz / 16-bit linear PCM character (`pd_sat16`), 20 Hz .. 12 kHz LPF ceiling
//       * Pre-delay 0..50 ms; rising-amplitude 8-tap reflection bank cutting off cleanly at peak
//         (classic Kevin Shields / My Bloody Valentine *Loveless* pre-fuzz reverse texture)
//   - DigiTech HardWire RV-7 / Polara Reverse:
//       * Dual overlapping 50%-offset time-reversed grain readers through stereo all-pass
//         diffusion so chords bloom backwards smoothly without stutter clicks
//   - Boss SG-1 Slow Gear (1979-1982 analog schematic):
//       * Attack swell time 40 ms .. 1,500 ms driven by fast envelope detector + threshold
//         comparator stripping the pick transient, feeding a lush modulated hall tank
//   - 4 Modes:
//       * REV   : SPX90 Reverse Gate (8-tap exponentially rising reflection bank + clean gate)
//       * BACK  : True time-reversed overlapping grain cloud through stereo diffuser
//       * SWELL : Boss SG-1 Slow Gear attack-stripped violin swell into diffuse hall tank
//       * DUAL  : SPX90 Reverse Gate feeding a lush stereo hall tail for instant wall-of-sound
//
// Credits & Thanks: Kevin Shields / My Bloody Valentine (pre-fuzz reverse-gate shoegaze sound).

declare name "Rev Gaze";
declare zd2_filename "HVRVGAZE";
declare zd2_id "0900a0c5";
declare author "hverv";
declare version "1.00";
declare zd2_display "REV GAZE";
declare zd2_badge "RG";
declare description "Shoegaze reverse reverb & swell engine inspired by Yamaha SPX90 Reverse Gate, DigiTech RV-7/Polara Reverse, and Boss SG-1 Slow Gear (REV, BACK, SWELL, DUAL). Thanks to Kevin Shields / My Bloody Valentine (pre-fuzz reverse-gate shoegaze sound).";
declare credits "Kevin Shields / My Bloody Valentine (pre-fuzz reverse-gate shoegaze sound)";
declare zd2_dspload "79";
declare zd2_footswitch "true";
declare zd2_sdram_limit "705600";

import("stdfaust.lib");
import("pedal.lib");

// ---- 8 Knobs + Trailing Footswitch Toggle (2 Pages of 4 + Trailing ON/OFF) ----
mode_sel = hslider("Mode[1][values:REV|BACK|SWELL|DUAL][tooltip:Reverse engine (REV = SPX90 Reverse Gate, BACK = true reversed cloud, SWELL = Boss SG-1 + Hall, DUAL = Reverse-into-Hall).]", 0, 0, 3, 1);
time_ms = hslider("Time[2][unit:ms][tooltip:Reverse sweep window (80..800 ms) or SG-1 Slow Gear swell attack time (maps to 40..1500 ms).]", 280, 80, 800, 1):si.smoo;
decay_k = hslider("Decay[3][tooltip:Reverse density / feedback regeneration / Dual & Swell hall tail length (0..100).]", 55, 0, 100, 1)*0.01;
pred_ms = hslider("PreD[4][unit:ms][tooltip:SPX90 pre-delay (0..50 ms) in REV/BACK/DUAL; envelope trigger sensitivity in SWELL.]", 10, 0, 50, 1):si.smoo;
mod_k = hslider("Mod[5][tooltip:Subtle Jazzmaster pitch-glide modulation on the wet reverse cloud (0..100).]", 30, 0, 100, 1)*0.01;
tone_k = hslider("Tone[6][tooltip:SPX90 wet bandwidth LPF (0 = dark 1.2 kHz, 60 = warm 6.2 kHz, 100 = 12 kHz SPX90 ceiling).]", 60, 0, 100, 1)*0.01;
mix_k = hslider("Mix[7][tooltip:Dry/Wet blend (0 = dry, 65 = shoegaze wash, 100 = 100% wet pre-fuzz reverse).]", 65, 0, 100, 1)*0.01:si.smoo;
level_k = hslider("Level[8][curve:stock_vol][tooltip:Master output level (80 is unity).]", 80, 0, 100, 1):si.smoo;

SR = ma.SR;
PI = ma.PI;
sr_sc = SR/44100.0;

ema_hz(hz) = u*(1.0-u*(0.47537-u*(0.12210-0.01324*u)))
    with {
        u = min(3.0, 2.0*PI*hz/SR);
    };
ema_ms(ms) = u*(1.0-0.5*u)
    with {
        u = min(0.25, 1.0/(0.001*ms*SR));
    };

sel4(m, v0, v1, v2, v3) = ba.if(m<0.5, v0, ba.if(m<1.5, v1, ba.if(m<2.5, v2, v3)));

// ---- 1. Block-Rate Mode, Bandwidth, Envelope & Mix Coefficients ----
mode_i = int(aa.clip(0.0, 3.0, floor(mode_sel+0.5)));
is_rev = ba.if(mode_i==0, 1.0, 0.0);
is_back = ba.if(mode_i==1, 1.0, 0.0);
is_swell = ba.if(mode_i==2, 1.0, 0.0);
is_dual = ba.if(mode_i==3, 1.0, 0.0);

// SPX90 1.2 kHz .. 12 kHz LPF ceiling
lpf_hz = 1200.0+tone_k*tone_k*10800.0;
lpf_a = ema_hz(lpf_hz);
hp85_a = ema_hz(85.0);
dc_a = ema_hz(18.0);

pre_samp = max(1.0, pd_ms2samp(pred_ms));
rev_samp = max(3528.0*sr_sc, pd_ms2samp(time_ms));

// Hall tank feedback: subtle glue in REV/BACK, lush long tail in SWELL/DUAL
d_inv = 1.0-decay_k;
d_crv = 1.0-d_inv*d_inv;
tank_fb = min(0.95, sel4(mode_sel, 0.22+0.38*decay_k, 0.28+0.42*decay_k, 0.50+0.44*d_crv, 0.48+0.46*d_crv));
tank_damp_a = ema_hz(1600.0+tone_k*7200.0);

// Subtle Jazzmaster pitch-glide LFO
mod_s = pd_osc(0.55+mod_k*0.65);
mod_c = pd_osccos(0.55+mod_k*0.65);
mod_ex = mod_k*(0.5+0.5*mod_k)*18.0*sr_sc;

// Equal-power / constant-dry mix
mix_c = aa.clip(0.0, 1.0, mix_k);
dry_g = min(1.0, 2.0*(1.0-mix_c));
wet_g = min(1.0, 2.0*mix_c);

// ---- 2. True Time-Reversed Overlapping Dual-Grain Phase Generator (`BACK`) ----
// Reading backwards at 1x speed requires delay to grow at +2 samples/sample over window W.
// With 65536-float stereo rings (512 KB), W = rev_samp * 0.45 has full 48 kHz headroom to 800 ms.
back_w = max(1764.0*sr_sc, rev_samp*0.45);
back_dp = 1.0/back_w;

ph_step(dp, p) = ba.if(ps>=1.0, ps-1.0, ps)
    with {
        ps = p+dp;
    };
bk_pA = (ph_step(back_dp)~_);
bk_pB = ba.if(bk_pA>=0.5, bk_pA-0.5, bk_pA+0.5);

// Smooth raised-triangle window (zero at 0 and 1, 1.0 at 0.5; wA + wB == 1.0 everywhere!)
tri_win(p) = u*u*(3.0-2.0*u)
    with {
        u = 1.0-2.0*abs(p-0.5);
    };
bk_wA = tri_win(bk_pA);
bk_dA = 32.0*sr_sc+2.0*bk_pA*back_w;
bk_dB = 32.0*sr_sc+2.0*bk_pB*back_w;

// ---- 3. Boss SG-1 Slow Gear Envelope Attack Stripper (`SWELL`) ----
// Time 80..800 ms maps via musical quadratic taper to 35..1000 ms SG-1 swell attack time
sg1_t_norm = aa.clip(0.0, 1.0, (time_ms-80.0)/720.0);
sg1_att_ms = 35.0+sg1_t_norm*(280.0+685.0*sg1_t_norm);
sg1_att_inc = 1.0/(0.001*max(20.0, sg1_att_ms)*SR);
sg1_rel_dec = 1.0/(0.180*SR);
sg1_rtr_dec = 1.0/(0.015*SR);
sg1_fast_a = ema_ms(3.0);
sg1_slow_a = ema_ms(22.0);
// PreD knob sets SG-1 trigger threshold in SWELL mode (0..50 -> 0.0015..0.030, quadratic taper)
sg1_p_norm = aa.clip(0.0, 1.0, pred_ms*0.02);
sg1_thresh = 0.0015+sg1_p_norm*sg1_p_norm*0.0285;

sg1_vca(xL, xR) = gain
    with {
        pk = max(abs(xL), abs(xR));
        fast = pd_ema(sg1_fast_a, pk);
        slow = pd_ema(sg1_slow_a, pk);
        // Gate stays active above threshold; re-trigger only on genuine sharp pick attacks
        gate = ba.if(fast>sg1_thresh, 1.0, 0.0);
        retrig = ba.if((fast>sg1_thresh*2.5)&(fast>slow*1.85), 1.0, 0.0);
        // Linear ramp with fast 15 ms re-trigger reset and gentle 180 ms phrase-gap release
        step(g, rt, prev) = aa.clip(0.0, 1.0, prev+ba.if(rt>0.5, 0.0-sg1_rtr_dec, ba.if(g>0.5, sg1_att_inc, 0.0-sg1_rel_dec)));
        ramp = (step(gate, retrig)~_);
        // Concave-up squared audio-taper curve for smooth violin-like swell from silence
        gain = ramp*ramp;
    };

// ---- 4. SPX90 Input Conditioning & 8-Tap Rising Reverse-Gate Bank ----
spx_in(x) = pd_sat16(pd_ema(lpf_a, x-pd_ema(hp85_a, x)));
apf_s(d, g, x) = pd_apf_n(1024, d*sr_sc, 0.0-g, x);

// 8-tap exponentially rising reflection bank (0.12 -> 1.00) sharing one 65536-float ring per channel
rev_bank(x, off_mul) = (0.12*pd_delay_n(65536, rev_samp*0.13*off_mul, x)+0.19*pd_delay_n(65536, rev_samp*0.24*off_mul, x)+0.28*pd_delay_n(65536, rev_samp*0.36*off_mul, x)+0.40*pd_delay_n(65536, rev_samp*0.49*off_mul, x)+0.53*pd_delay_n(65536, rev_samp*0.61*off_mul, x)+0.68*pd_delay_n(65536, rev_samp*0.74*off_mul, x)+0.84*pd_delay_n(65536, rev_samp*0.87*off_mul, x)+1.00*pd_delay_n(65536, rev_samp*1.00*off_mul, x))*0.36;

// True time-reversed dual-grain reader sharing the same 65536-float ring
back_cloud(x) = tB+bk_wA*(tA-tB)
    with {
        tA = pd_fdelay1_n(65536, bk_dA, x);
        tB = pd_fdelay1_n(65536, bk_dB, x);
    };

// ---- 5. Compact Cross-Coupled Stereo Diffuse Tank (for DUAL / SWELL / Decay Glue) ----
tank_l_step(lin, rin, w0, w1) = nw0, nw1, sumL
    with {
        c1L = pd_fdelay1_n(4096, 1699.0*sr_sc+mod_ex*mod_s, w0);
        c2L = pd_delay_n(4096, 2347.0*sr_sc, w1);
        nw0 = pd_soft_clip(pd_ema(tank_damp_a, lin+tank_fb*c1L));
        nw1 = pd_soft_clip(pd_ema(tank_damp_a, rin-tank_fb*0.92*c2L));
        raw = 0.60*c1L+0.50*c2L;
        sumL = raw-pd_ema(dc_a, raw);
    };

tank_r_step(rin, lin, w2, w3) = nw2, nw3, sumR
    with {
        c1R = pd_fdelay1_n(4096, 1777.0*sr_sc-mod_ex*mod_c, w2);
        c2R = pd_delay_n(4096, 2459.0*sr_sc, w3);
        nw2 = pd_soft_clip(pd_ema(tank_damp_a, rin+tank_fb*c1R));
        nw3 = pd_soft_clip(pd_ema(tank_damp_a, lin-tank_fb*0.92*c2R));
        raw = 0.60*c1R+0.50*c2R;
        sumR = raw-pd_ema(dc_a, raw);
    };

tank_l(lin, rin) = (tank_l_step(lin, rin)~(_, _)):!, !, _;
tank_r(rin, lin) = (tank_r_step(rin, lin)~(_, _)):!, !, _;

// ---- 6. Complete Stereo Rev Gaze Engine ----
process(xL, xR) = (dryL*dry_g+pd_soft_clip_adaa(wetL)*wet_g)*level_k, (dryR*dry_g+pd_soft_clip_adaa(wetR)*wet_g)*level_k
    with {
        inL = spx_in(xL);
        inR = spx_in(xR);

        // Pre-delay (bypassed to minimal delay in SWELL mode where PreD controls sensitivity)
        pd_eff = ba.if(is_swell>0.5, 4.0*sr_sc, pre_samp);
        preL = pd_delay_n(4096, pd_eff, inL);
        preR = pd_delay_n(4096, pd_eff, inR);

        // 4-stage short stereo input diffuser
        difL = preL:apf_s(173.0, 0.58):apf_s(257.0, 0.52);
        difR = preR:apf_s(199.0, 0.58):apf_s(283.0, 0.52);

        // Mode A/D: SPX90 8-tap rising Reverse Gate (L/R slightly staggered for stereo bloom)
        rvL = rev_bank(difL, 0.985);
        rvR = rev_bank(difR, 1.000);

        // Mode B: True time-reversed dual-grain cloud + post-diffusion
        bkL = back_cloud(difL);
        bkR = back_cloud(difR);

        // Mode C: Boss SG-1 Slow Gear attack-stripped swell (also applied to dry path so pick never leaks)
        sw_g = sg1_vca(xL, xR);
        dry_sw = 1.0-is_swell*(1.0-sw_g);
        dryL = xL*dry_sw;
        dryR = xR*dry_sw;
        swL = difL*sw_g;
        swR = difR*sw_g;

        // Route mode source into shared diffuse tank
        tk_inL = rvL*(is_rev*0.42+is_dual*0.85)+bkL*(is_back*0.55)+swL*(is_swell*0.95);
        tk_inR = rvR*(is_rev*0.42+is_dual*0.85)+bkR*(is_back*0.55)+swR*(is_swell*0.95);
        tkL = tank_l(tk_inL, tk_inR);
        tkR = tank_r(tk_inR, tk_inL);

        // Mode-calibrated wet bus sum (unity-trimmed for pre-fuzz & lush shoegaze mix)
        rawWetL = rvL*(is_rev*1.58+is_dual*0.92)+bkL*(is_back*1.32)+swL*(is_swell*0.68)+tkL*(is_rev*0.42*decay_k+is_back*0.58*decay_k+is_swell*1.15+is_dual*1.02);
        rawWetR = rvR*(is_rev*1.58+is_dual*0.92)+bkR*(is_back*1.32)+swR*(is_swell*0.68)+tkR*(is_rev*0.42*decay_k+is_back*0.58*decay_k+is_swell*1.15+is_dual*1.02);

        wetL = pd_ema(lpf_a, rawWetL);
        wetR = pd_ema(lpf_a, rawWetR);
    };
