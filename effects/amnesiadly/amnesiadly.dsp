// effects/amnesiadly/amnesiadly.dsp
//
// EHX Deluxe Memory Man (MN3005 BBD) & Binson Echorec 4-Head Swell ("AMNESIA DL")
// implemented in FAUST
//
// Hardware-Referenced Specifications:
//   - Electro-Harmonix Deluxe Memory Man (Vintage MN3005 Revision):
//       * 2x Panasonic MN3005 4,096-stage BBDs in series (8,192 stages), clocked 10..100 kHz
//         -> practical delay 40..550 ms (extended to 1,200 ms in full-SDRAM 65536-float stereo rings)
//       * NE570 / NE571 Compander (`pd_bbd_attack_st`) + 2N5087 discrete front-end preamp Drive
//       * 2.1 kHz (tau ~= 75 us) pre-emphasis before BBD saturation & mirrored de-emphasis after
//       * Multi-pole BBD anti-aliasing / reconstruction LPF clamping repeats around 3.0..3.5 kHz
//       * RC4558 Chorus (~0.65 Hz) & Vibrato (~3.2 Hz) clock modulation LFOs
//   - Binson Echorec 2 (Spinning Magnetic Drum):
//       * 4 evenly spaced playback heads at exact 1 : 2 : 3 : 4 ratios (0.25T, 0.50T, 0.75T, 1.00T)
//       * Swell mode sums all 4 heads back into the record head for dense proto-reverb washes
//   - 4 Modes:
//       * DMM CH : EHX Deluxe Memory Man with slow lush Chorus modulation (~0.65 Hz)
//       * DMM VB : EHX Deluxe Memory Man with deeper Vibrato modulation (~3.2 Hz)
//       * ECHO 4 : Binson Echorec 4-head wide-panned rhythmic multi-tap delay
//       * SWELL  : Binson Echorec 4-head Swell feedback wash through BBD/drum saturator
//
// Credits & Thanks: Howard Davis (Electro-Harmonix Deluxe Memory Man circuit);
// Bonfiglio Bini (Binson Echorec magnetic drum echo); Freek Sangster (BBD invention).

declare name "AmnesiaDly";
declare zd2_filename "HVAMNDLY";
declare zd2_id "0800a0c0";
declare author "hverv";
declare version "1.00";
declare zd2_display "AMNESIA DL";
declare zd2_badge "AD";
declare description "EHX Deluxe Memory Man (MN3005 BBD + Chorus/Vibrato + NE570 compander + 2.1 kHz pre/de-emphasis) & Binson Echorec 4-head magnetic drum swell up to 1200 ms (DMM CH, DMM VB, ECHO 4, SWELL). Thanks to Howard Davis (Memory Man), Bonfiglio Bini (Echorec), and Freek Sangster (BBD).";
declare credits "Howard Davis (Electro-Harmonix Deluxe Memory Man circuit); Bonfiglio Bini (Binson Echorec magnetic drum echo); Freek Sangster (Bucket-Brigade Device invention)";
declare zd2_dspload "25";
declare zd2_footswitch "true";
declare zd2_sdram_limit "705600";

import("stdfaust.lib");
import("pedal.lib");

// ---- 9 Knobs + Trailing Footswitch Toggle (Zoom MS-70CDR+) ----
mode_sel = hslider("Mode[1][values:DMM CH|DMM VB|ECHO 4|SWELL][tooltip:Delay engine (DMM CH = Memory Man Chorus, DMM VB = Memory Man Vibrato, ECHO 4 = Echorec 4-head, SWELL = Echorec 4-head Swell).]", 0, 0, 3, 1);
time_click = hslider("Time[2][time_sync:40..1200][tooltip:Delay time: 40..1200 ms (clicks 0..1160), then 1/16..1/4. synced to pedal BPM (default 360 ms).]", 320, 0, 1167, 1);
fdbk_k = hslider("Fdbk[3][tooltip:Repeats / Swell regeneration (0..100; self-oscillates musically past 85).]", 48, 0, 100, 1)*0.01:si.smoo;
mod_k = hslider("Mod[4][tooltip:DMM Chorus/Vibrato depth or Echorec magnetic drum flutter (0..100).]", 40, 0, 100, 1)*0.01:si.smoo;
drive_k = hslider("Drive[5][tooltip:2N5087 DMM input preamp warmth & BBD overload saturation (0..100).]", 30, 0, 100, 1)*0.01:si.smoo;
tone_k = hslider("Tone[6][tooltip:MN3005 BBD reconstruction LPF (0 = dark 1.5 kHz, 55 = classic 3.2 kHz DMM, 100 = 6.5 kHz).]", 55, 0, 100, 1)*0.01:si.smoo;
mix_k = hslider("Mix[7][tooltip:Dry/Wet blend (0 = dry, 45 = classic Memory Man wash, 100 = 100% wet).]", 45, 0, 100, 1)*0.01:si.smoo;
level_k = hslider("Level[8][curve:stock_vol][tooltip:Master output level (80 is unity).]", 80, 0, 100, 1):si.smoo;
out_mono = hslider("Out[9][values:ST|MONO][tooltip:Output routing (ST = stereo / wide-panned Echorec, MONO = balanced 4-head mono sum onto L/R).]", 0, 0, 1, 1);

SR = ma.SR;
PI = ma.PI;
sr_sc = SR/44100.0;
BUF_N = 65536;

ema_hz(hz) = u*(1.0-u*(0.47537-u*(0.12210-0.01324*u)))
    with {
        u = min(3.0, 2.0*PI*hz/SR);
    };
ema_ms(ms) = u*(1.0-0.5*u)
    with {
        u = min(0.25, 1.0/(0.001*ms*SR));
    };

sel4(m, v0, v1, v2, v3) = ba.if(m<0.5, v0, ba.if(m<1.5, v1, ba.if(m<2.5, v2, v3)));

// ---- 1. Block-Rate Mode, Time Sync, BBD Filter & Feedback Coefficients ----
mode_i = int(aa.clip(0.0, 3.0, floor(mode_sel+0.5)));
is_mono = out_mono>0.5;
is_echo4_raw = ba.if(mode_i==2, 1.0, 0.0);
is_swell_raw = ba.if(mode_i==3, 1.0, 0.0);
is_swell = is_swell_raw:si.smoo;
is_multi = (is_echo4_raw+is_swell_raw):si.smoo;

// Tap Tempo / free ms time with smooth analog BBD clock inertia (~24 ms, snapped on startup)
time_ms = pd_time_sync_ms(time_click, 40.0, 1200.0, pd_bpm);
t_target = max(1600.0*sr_sc, pd_ms2samp(time_ms));
t_a = ema_ms(24.0);
t_samps = (t_step(t_target)~_)
    with {
        t_step(tgt, prev) = ba.if(prev<1.0, tgt, prev+t_a*(tgt-prev));
    };

// Feedback scales up to 1.06 past Fdbk=85% for musical analog BBD self-oscillation
fb_g = fdbk_k*1.06;

// 2.1 kHz (tau ~= 75 us) DMM pre-emphasis / de-emphasis & 1.5..6.5 kHz BBD LPF
emph_a = ema_hz(2100.0);
lpf_hz = 1500.0+tone_k*(2600.0+tone_k*2400.0);
bbd_lp_a = ema_hz(lpf_hz);
dc_a = ema_hz(22.0);

// Preamp drive gain staging (unity-compensated)
drv_in = 1.0+drive_k*1.85;
drv_mkup = 1.0/(1.0+drive_k*0.62);

// Constant-dry mix
mix_c = aa.clip(0.0, 1.0, mix_k);
dry_g = min(1.0, 2.0*(1.0-mix_c));
wet_g = min(1.0, 2.0*mix_c);

// ---- 2. DMM Chorus / Vibrato & Echorec Drum Flutter LFOs ----
lfo_hz = sel4(mode_sel, 0.65, 3.20, 1.85, 1.60);
lfo_s = pd_osc(lfo_hz);
lfo_c = pd_osccos(lfo_hz);
mod_ms = mod_k*(0.45+0.55*mod_k)*sel4(mode_sel, 2.60, 3.10, 0.95, 1.10);
modL = pd_ms2samp(mod_ms)*lfo_s;
modR = pd_ms2samp(mod_ms)*lfo_c;

// ---- 3. DMM Pre-Emphasis, 2-Pole BBD Reconstruction LPF & De-Emphasis ----
pre_emph(x) = x+0.68*(x-pd_ema(emph_a, x));
de_emph(x) = x-0.44*(x-pd_ema(emph_a, x));
bbd_lp2(x) = pd_ema(bbd_lp_a, pd_ema(bbd_lp_a, x));
dc_blk(x) = x-pd_ema(dc_a, x);

// ---- 4. Stereo MN3005 BBD + Binson Echorec 4-Head Feedback Tank ----
mem_tank_step(inL, inR, wL, wR) = nwL, nwR, wetL, wetR
    with {
        // 4 heads at 1:2:3:4 ratios sharing the same 65536-float stereo SDRAM rings (512 KB)
        d4L = t_samps+modL;
        d4R = t_samps*1.012+modR;
        d3L = t_samps*0.75+modL*0.75;
        d3R = t_samps*0.75+modR*0.75;
        d2L = t_samps*0.50+modL*0.50;
        d2R = t_samps*0.50+modR*0.50;
        d1L = t_samps*0.25+modL*0.25;
        d1R = t_samps*0.25+modR*0.25;

        h4L = pd_fdelay1_n(BUF_N, d4L, wL);
        h4R = pd_fdelay1_n(BUF_N, d4R, wR);
        h3L = pd_fdelay1_n(BUF_N, d3L, wL);
        h3R = pd_fdelay1_n(BUF_N, d3R, wR);
        h2L = pd_fdelay1_n(BUF_N, d2L, wL);
        h2R = pd_fdelay1_n(BUF_N, d2R, wR);
        h1L = pd_fdelay1_n(BUF_N, d1L, wL);
        h1R = pd_fdelay1_n(BUF_N, d1R, wR);

        // Wide-panned 4-head Echorec stereo image (H1 L-biased, H2 R-biased, H3 L-biased, H4 stereo)
        m4L_st = (0.72*h1L+0.30*h2L+0.78*h3L+0.68*h4L)*0.56;
        m4R_st = (0.30*h1R+0.72*h2R+0.32*h3R+0.68*h4R)*0.56;
        m4M = (h1L+h2L+h3L+h4L)*0.364;

        // Feedback source: Head 4 in DMM/ECHO 4; all 4 heads summed (0.25 each) in SWELL mode
        sw_fbL = (h1L+h2L+h3L+h4L)*0.25;
        sw_fbR = (h1R+h2R+h3R+h4R)*0.25;
        fb_srcL = h4L+is_swell*(sw_fbL-h4L);
        fb_srcR = h4R+is_swell*(sw_fbR-h4R);

        // Slight cross-stereo glue (12%) + progressive BBD darkening & soft-clip self-oscillation
        fbL = (0.88*fb_srcL+0.12*fb_srcR)*fb_g;
        fbR = (0.88*fb_srcR+0.12*fb_srcL)*fb_g;

        // Pre-emphasis -> ADAA BBD saturator -> 2-pole reconstruction LPF -> de-emphasis -> DC block
        nwL = dc_blk(de_emph(bbd_lp2(pd_soft_clip_adaa(pre_emph(inL+fbL)))));
        nwR = dc_blk(de_emph(bbd_lp2(pd_soft_clip_adaa(pre_emph(inR+fbR)))));

        wetL_st = h4L+is_multi*(m4L_st-h4L);
        wetR_st = h4R+is_multi*(m4R_st-h4R);
        wetM = h4L+is_multi*(m4M-h4L);

        wetL = ba.if(is_mono, wetM, wetL_st);
        wetR = ba.if(is_mono, wetM, wetR_st);
    };

mem_tank(inL, inR) = (mem_tank_step(inL, inR)~(_, _)):!, !, _, _;

// ---- 5. Complete Stereo Memory Man / Echorec Engine ----
process(xL, xR) = (xL, xR, mem_tank(tL, tR)):mix_out
    with {
        // 2N5087 discrete preamp saturation -> NE570 BBD compander
        pL = pd_soft_clip_adaa(xL*drv_in)*drv_mkup;
        pR = pd_soft_clip_adaa(xR*drv_in)*drv_mkup;
        comp = pd_bbd_attack_st(0.45+0.35*drive_k, pL, pR);
        cL = comp:_, !;
        cR = comp:!, _;
        cM = 0.5*(cL+cR);
        tL = ba.if(is_mono, cM, cL);
        tR = ba.if(is_mono, cM, cR);

        mix_out(dL, dR, wL, wR) = (dryL*dry_g+pd_soft_clip(wL*0.84)*wet_g)*level_k, (dryR*dry_g+pd_soft_clip(wR*0.84)*wet_g)*level_k
            with {
                dM = 0.5*(dL+dR);
                dryL = ba.if(is_mono, dM, dL);
                dryR = ba.if(is_mono, dM, dR);
            };
    };
