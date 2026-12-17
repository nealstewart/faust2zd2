// effects/avalonflg/avalonflg.dsp
//
// EHX Electric Mistress (SAD1024/MN3007 + Filter Matrix) & Boss BF-2 Flanger ("AVALON FLG")
// implemented in FAUST
//
// Hardware-Referenced Specifications:
//   - Electro-Harmonix Electric Mistress (David Cockerell Schematic & Calibration):
//       * BBD: Reticon SAD1024 / Panasonic MN3007 (1024 stages), clock 20..200 kHz
//         -> delay range 0.25 ms .. 4.5 ms (sub-ms 0.25 ms floor yields silvery 4AD chime)
//       * Triangle LFO (0.1..5 Hz, extended to 0.06..10 Hz + BPM sync)
//       * Pre-emphasis (+6 dB @ ~3 kHz) before BBD & mirrored de-emphasis after
//       * Filter Matrix (`MATRX`): disconnects LFO and freezes static comb delay via `Manual`
//   - Boss BF-2 Flanger (Miki Berenyi's Lush rig, Boss Service Notes):
//       * BBD: Panasonic MN3207 (1024 stages), base clock trimmed to 40 kHz
//       * Delay range: 1.0 ms .. 13.0 ms (thick, chorus-like lush sweep)
//       * Pre/de-emphasis shelf ~2 kHz, BBD reconstruction LPF ~6 kHz
//   - 4 Modes:
//       * MISTR  : EHX Electric Mistress (0.25..4.5 ms silvery sweep, +6 dB @ 3 kHz pre/de-emph)
//       * MATRX  : Electric Mistress Filter Matrix (static frozen metallic chord comb via Manual)
//       * BF-2   : Boss BF-2 (1.0..13.0 ms thick Lush swirl, 6 kHz MN3207 LPF)
//       * 4AD ST : Wide stereo opposite-sweep Electric Mistress + hollow inverted feedback
//
// Credits & Thanks: David Cockerell (Electro-Harmonix Electric Mistress & Filter Matrix);
// Freek Sangster (Bucket-Brigade Device invention); Robin Guthrie / Cocteau Twins &
// Miki Berenyi / Lush (4AD flanger sound).

declare name "Avalon Flg";
declare zd2_filename "HVAVLFLG";
declare zd2_id "0600a0c0";
declare author "hverv";
declare version "1.00";
declare zd2_display "AVALON FLG";
declare zd2_badge "AF";
declare description "EHX Electric Mistress (SAD1024/MN3007 0.25 ms silvery comb + Filter Matrix) & Boss BF-2 Flanger (MN3207 1..13 ms swirl) (MISTR, MATRX, BF-2, 4AD ST). Thanks to David Cockerell (Electric Mistress), Freek Sangster (BBD), and Robin Guthrie & Miki Berenyi.";
declare credits "David Cockerell (Electro-Harmonix Electric Mistress & Filter Matrix); Freek Sangster (Bucket-Brigade Device invention); Robin Guthrie / Cocteau Twins & Miki Berenyi / Lush (4AD flanger sound)";
declare zd2_dspload "18";
declare zd2_footswitch "true";

import("stdfaust.lib");
import("pedal.lib");

// ---- 8 Knobs (2 Pages of 4 on Zoom MS-70CDR+) ----
mode_sel = hslider("Mode[1][values:MISTR|MATRX|BF-2|4AD ST][tooltip:Flanger engine (MISTR = Electric Mistress, MATRX = Filter Matrix static comb, BF-2 = Boss BF-2 1..13 ms, 4AD ST = wide stereo chime).]", 0, 0, 3, 1);
rate_hz = hslider("Rate[2][zoom:lfo_sync][tooltip:Triangle LFO sweep rate (0.06..10.0 Hz + BPM sync; 0.35 Hz classic Robin Guthrie sweep).]", 0.35, 0.06, 10.0, 0.01);
range_k = hslider("Range[3][tooltip:Sweep depth / Electric Mistress Range (0..100).]", 55, 0, 100, 1)*0.01:si.smoo;
manual_k = hslider("Manual[4][tooltip:Base delay offset (and frozen Filter Matrix comb pitch in MATRX mode, 0..100).]", 35, 0, 100, 1)*0.01:si.smoo;
color_k = hslider("Color[5][tooltip:Resonant feedback intensity (Electric Mistress Color / BF-2 Res, 0..100).]", 60, 0, 100, 1)*0.01:si.smoo;
tone_k = hslider("Tone[6][tooltip:BBD pre/de-emphasis & reconstruction brightness (0 = dark 3 kHz BBD, 70 = classic 6..9 kHz chime, 100 = 14 kHz open).]", 70, 0, 100, 1)*0.01;
mix_k = hslider("Mix[7][tooltip:Dry/Wet comb depth (50 = classic unity Electric Mistress/BF-2 comb cancellation, 100 = wet vibrato).]", 50, 0, 100, 1)*0.01:si.smoo;
level_k = hslider("Level[8][curve:stock_vol][tooltip:Master output level (80 is unity).]", 80, 0, 100, 1):si.smoo;

SR = ma.SR;
PI = ma.PI;

ema_hz(hz) = u*(1.0-u*(0.47537-u*(0.12210-0.01324*u)))
    with {
        u = min(3.0, 2.0*PI*hz/SR);
    };

sel4(m, v0, v1, v2, v3) = ba.if(m<0.5, v0, ba.if(m<1.5, v1, ba.if(m<2.5, v2, v3)));

// ---- 1. Block-Rate Mode, Delay Range, BBD Emphasis & Feedback Coefficients ----
mode_i = int(aa.clip(0.0, 3.0, floor(mode_sel+0.5)));
is_matrx = ba.if(mode_i==1, 1.0, 0.0):si.smoo;
is_bf2 = ba.if(mode_i==2, 1.0, 0.0);
is_4ad = ba.if(mode_i==3, 1.0, 0.0):si.smoo;

// Mode delay floors & ceilings (ms), smoothed for click-free mode switching:
//   MISTR : 0.25 .. 4.50 ms  | MATRX : 0.25 .. 6.00 ms (static)
//   BF-2  : 1.00 .. 13.00 ms | 4AD ST: 0.25 .. 5.20 ms (stereo opposite)
d_min_ms = sel4(mode_sel, 0.25, 0.25, 1.00, 0.25):si.smoo;
d_max_ms = sel4(mode_sel, 4.50, 6.00, 13.00, 5.20):si.smoo;

// Authentic +6 dB @ 3 kHz (Mistress) / 2 kHz (BF-2) pre/de-emphasis & BBD LPF
emph_hz = ba.if(is_bf2>0.5, 2000.0, 3000.0);
emph_a = ema_hz(emph_hz);
lpf_hz = (3000.0+tone_k*tone_k*11000.0)*ba.if(is_bf2>0.5, 0.65, 1.00);
bbd_lp_a = ema_hz(min(15000.0, lpf_hz));
dc_a = ema_hz(20.0);
fb_hp_a = ema_hz(140.0);

// Feedback polarity: positive (+0.80) in MISTR/MATRX/BF-2; hollow negative (-0.80) in 4AD ST (smoothed)
fb_sign = 1.0-2.0*is_4ad;
fb_g = color_k*0.80*fb_sign;

// Dry/wet comb blend with resonance-compensated unity gain (fades to exact 1.0 at Mix=0 so dry never drops)
mix_c = aa.clip(0.0, 1.0, mix_k);
dry_g = 1.0-mix_c;
wet_g = mix_c;
out_trim = (1.0+1.04*mix_c*(1.0-mix_c))/(1.0+0.58*abs(fb_g)*min(1.0, 2.0*mix_c));

// ---- 2. Triangle LFO & Exponential Delay Mapping ----
// Electric Mistress uses a triangle LFO; in 4AD ST, R sweeps opposite to L; in MATRX, LFO = 0.0
// Quadrature pd_osc(rate_hz) avoids anti-phase cancellation with lfo_tri (-cos phase)
tri_pos = pd_lf_trianglepos(rate_hz);
lfo_tri = 2.0*tri_pos-1.0;
lfo_stR = 0.90*lfo_tri+0.43589*pd_osc(rate_hz);
lfo_biL = lfo_tri*(1.0-is_matrx);
lfo_biR = (lfo_stR+is_4ad*((0.0-lfo_tri)-lfo_stR))*(1.0-is_matrx);

// Exponential pitch-linear comb sweep between d_min_ms and d_max_ms
calc_delay_samps(lfo_v) = pd_ms2samp(d_ms)
    with {
        // Manual sets base position [0..1]; Range sweeps around it (smoothly disabled in MATRX)
        u_raw = manual_k+(1.0-is_matrx)*0.5*range_k*lfo_v;
        u = aa.clip(0.0, 1.0, u_raw);
        // Quadratic-exponential curve keeps sub-ms comb sweep silky and musical
        d_ms = d_min_ms+(d_max_ms-d_min_ms)*(u*(0.28+0.72*u));
    };

dL = calc_delay_samps(lfo_biL);
dR = calc_delay_samps(lfo_biR);

// ---- 3. BBD Pre/De-Emphasis & Stereo 4-Point Cubic Flanger Tank ----
pre_emph(x) = x+0.85*(x-pd_ema(emph_a, x));
de_emph(x) = x-0.46*(x-pd_ema(emph_a, x));
dc_blk(x) = x-pd_ema(dc_a, x);

flange_step(inL, inR, fbL, fbR) = nwL, nwR, outL, outR
    with {
        // 2048-float SDRAM ring per channel (covers 13 ms @ 48 kHz; expands to 16384 in 8x test)
        tL = pd_fdelay3_n(2048, dL, fbL);
        tR = pd_fdelay3_n(2048, dR, fbR);
        outL = de_emph(pd_ema(bbd_lp_a, tL));
        outR = de_emph(pd_ema(bbd_lp_a, tR));
        // AC-coupled 140 Hz HPF inside regeneration loop prevents sub-bass Color explosion
        f_lpL = outL-pd_ema(fb_hp_a, outL);
        f_lpR = outR-pd_ema(fb_hp_a, outR);
        nwL = dc_blk(pd_soft_clip_adaa(pre_emph(inL)+fb_g*f_lpL));
        nwR = dc_blk(pd_soft_clip_adaa(pre_emph(inR)+fb_g*f_lpR));
    };

flange_core(inL, inR) = (flange_step(inL, inR)~(_, _)):!, !, _, _;

process(xL, xR) = (xL, xR, flange_core(xL, xR)):mix_out
    with {
        mix_out(dL, dR, wL, wR) = (dL*dry_g+wL*wet_g)*out_trim*level_k, (dR*dry_g+wR*wet_g)*out_trim*level_k;
    };
