// examples/ex_delay/ex_delay.dsp
//
// Example 3: BPM-Synced Stereo Delay (All Delay Ring & Interpolation Helpers)
// Covers: PD_BUF_SCALE, PD_RING_SIZE, pd_ms2samp, pd_bpm_ms,
//         pd_time_sync_ms, pd_time_sync32_ms,
//         pd_delay, pd_fdelay, pd_fdelay1, pd_fdelay2, pd_fdelay3,
//         pd_delay_n, pd_fdelay1_n, pd_fdelay2_n, pd_fdelay3_n.

declare name "Ex Delay";
declare zd2_display "EX DELAY";
declare zd2_filename "EXDELAY";
declare zd2_id "0800e003";
declare zd2_badge "EL";
declare zd2_dspload "16";
declare zd2_footswitch "true";
declare author "faust2zd2";
declare version "1.00";
declare description "BPM-synced stereo delay demonstrating pd_time_sync_ms, pd_time_sync32_ms, pd_bpm_ms, PD_RING_SIZE / PD_BUF_SCALE, and all fixed & parameterized SDRAM delay helpers.";

import("stdfaust.lib");
import("pedal.lib");

interp_sel = hslider("[0]Interp[values:INT|LIN|QUAD|CUBIC][tooltip:Delay line interpolation order (integer, linear, quadratic, cubic).]", 1, 0, 3, 1);
time_clk = hslider("[1]Time[time_sync:20..400:1/32][tooltip:Delay time: 20..400 ms or BPM-synced note subdivisions (1/32..1/4.).]", 180, 0, 388, 1);
fdbk_k = hslider("[2]Fdbk[tooltip:Repeat feedback amount (0..90).]", 45, 0, 90, 1)*0.01:si.smoo;
mix_k = hslider("[3]Mix[tooltip:Dry/wet blend (0..100).]", 40, 0, 100, 1)*0.01:si.smoo;
level_k = hslider("[4]Level[curve:stock_vol][tooltip:Output level (80 is unity).]", 80, 0, 100, 1):si.smoo;

// Compute left (extended 1/32 sync) and right (classic sync + dotted-eighth BPM helper) times
tL_ms = pd_time_sync32_ms(time_clk, 20.0, 400.0, pd_bpm):si.smoo;
tR_ms = 0.5*(pd_time_sync_ms(min(387.0, time_clk), 20.0, 400.0, pd_bpm)+pd_bpm_ms(0.75, 400.0)):si.smoo;

// Fixed 4096-sample ring (PD_RING_SIZE = 4096 * PD_BUF_SCALE) for short slapback / doubling
short_max = float(PD_RING_SIZE-8)*(1.0/max(1.0, float(PD_BUF_SCALE)))*float(PD_BUF_SCALE);
d_short = aa.clip(4.0, short_max, pd_ms2samp(min(85.0, tL_ms*0.25)));

// Parameterized 32768-sample SDRAM ring for full 400 ms stereo delay
dL = pd_ms2samp(tL_ms);
dR = pd_ms2samp(tR_ms);

short_tap(x) = ba.if(interp_sel<0.5,
    pd_delay(d_short, x),
    ba.if(interp_sel<1.5,
        0.5*(pd_fdelay(d_short, x)+pd_fdelay1(d_short, x)),
        ba.if(interp_sel<2.5,
            pd_fdelay2(d_short, x),
            pd_fdelay3(d_short, x))));

long_tap(d, x) = ba.if(interp_sel<0.5,
    pd_delay_n(32768, d, x),
    ba.if(interp_sel<1.5,
        pd_fdelay1_n(32768, d, x),
        ba.if(interp_sel<2.5,
            pd_fdelay2_n(32768, d, x),
            pd_fdelay3_n(32768, d, x))));

dly_ch(d, x) = ((+(x):long_tap(d):pd_soft_clip)~*(fdbk_k))*0.85+short_tap(x)*0.15;

process(xL, xR) = (xL+mix_k*(dly_ch(dL, xL)-xL))*level_k, (xR+mix_k*(dly_ch(dR, xR)-xR))*level_k;
