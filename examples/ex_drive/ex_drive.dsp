// examples/ex_drive/ex_drive.dsp
//
// Example 1: Classic Stereo Overdrive
// Covers: pd_soft_clip, pd_soft_clip_adaa, pd_ema, pd_ema_hz, pd_ema_ms, pd_allpass1, pd_sr_exempt.

declare name "Ex Drive";
declare zd2_display "EX DRIVE";
declare zd2_filename "EXDRIVE";
declare zd2_id "0700e001";
declare zd2_badge "ED";
declare zd2_dspload "8";
declare author "faust2zd2";
declare version "1.00";
declare description "Simple stereo overdrive demonstrating pd_soft_clip, pd_soft_clip_adaa (1st-order antialiased clipping), pd_ema tone filtering, and pd_allpass1 phase warmth.";

import("stdfaust.lib");
import("pedal.lib");

mode_sel = hslider("[0]Mode[values:SOFT|ADAA][tooltip:Clipping engine: SOFT (cubic soft clip) or ADAA (1st-order antialiased soft clip).]", 1, 0, 1, 1);
drv_k = hslider("[1]Drive[tooltip:Input overdrive gain (0..100).]", 45, 0, 100, 1)*0.01:si.smoo;
tone_k = hslider("[2]Tone[tooltip:Post-clip 1-pole EMA low-pass filter (0=dark, 100=open).]", 70, 0, 100, 1)*0.01:si.smoo;
mix_k = hslider("[3]Mix[tooltip:Dry/wet blend (0..100).]", 100, 0, 100, 1)*0.01:si.smoo;
level_k = hslider("[4]Level[curve:stock_vol][tooltip:Output level (80 is unity).]", 80, 0, 100, 1):si.smoo;

in_g = 1.0+pd_ema_ms(10.0, drv_k)*5.0;
mkup_g = 1.0/(1.0+drv_k*2.2);
lp_fc = 600.0+tone_k*7400.0;
lp_a = 1.0-exp(-2.0*ma.PI*lp_fc/ma.SR);

drive_ch(x) = out
    with {
        u = (x-pd_ema_hz(15.0, x))*in_g;
        sat = ba.if(mode_sel<0.5, pd_soft_clip(u), pd_soft_clip_adaa(u));
        toned = pd_ema(lp_a, pd_allpass1(pd_sr_exempt(0.25), sat))*mkup_g;
        out = (x+mix_k*(toned-x))*level_k;
    };

process(xL, xR) = drive_ch(xL), drive_ch(xR);
