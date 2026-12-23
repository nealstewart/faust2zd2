// examples/ex_phaser/ex_phaser.dsp
//
// Example 4: Stereo Allpass Phaser / Diffuser
// Covers: pd_apf_n, pd_apf_f_n (swept by pd_quadosc).

declare name "Ex Phaser";
declare zd2_display "EX PHASER";
declare zd2_filename "EXPHASR";
declare zd2_id "0600e004";
declare zd2_badge "EP";
declare zd2_dspload "10";
declare author "faust2zd2";
declare version "1.00";
declare description "Stereo allpass phaser / diffuser demonstrating integer (pd_apf_n) and fractional modulated (pd_apf_f_n) SDRAM allpass combs swept in quadrature.";

import("stdfaust.lib");
import("pedal.lib");

rate_hz = hslider("[0]Rate[unit:Hz][tooltip:Phaser sweep rate (0.1..5.0 Hz).]", 0.6, 0.1, 5.0, 0.05):si.smoo;
depth_k = hslider("[1]Depth[tooltip:Allpass notch sweep depth (0..100).]", 60, 0, 100, 1)*0.01:si.smoo;
fdbk_k = hslider("[2]Fdbk[tooltip:Resonant feedback intensity (0..80).]", 40, 0, 80, 1)*0.01:si.smoo;
mix_k = hslider("[3]Mix[tooltip:Dry/wet notch cancellation blend (50 is deepest notches).]", 50, 0, 100, 1)*0.01:si.smoo;
level_k = hslider("[4]Level[curve:stock_vol][tooltip:Output level (80 is unity).]", 80, 0, 100, 1):si.smoo;

qL = pd_quadosc(rate_hz):_, !;
qR = pd_quadosc(rate_hz):!, _;

dL = pd_ms2samp(0.272+depth_k*0.635*(0.5+0.5*qL));
dR = pd_ms2samp(0.272+depth_k*0.635*(0.5+0.5*qR));

// Cascaded fractional modulated allpass + fixed integer diffuser allpass with soft feedback
phaser_ch(d, x) = (+(x):pd_apf_f_n(256, d, 0.65):pd_apf_n(256, pd_ms2samp(0.431), 0.55):pd_soft_clip)~*(fdbk_k);

process(xL, xR) = (xL+mix_k*(phaser_ch(dL, xL)-xL))*level_k, (xR+mix_k*(phaser_ch(dR, xR)-xR))*level_k;
