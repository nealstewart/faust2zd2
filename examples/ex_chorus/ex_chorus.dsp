// examples/ex_chorus/ex_chorus.dsp
//
// Example 2: Multi-Voice Stereo Chorus (Full Q31 LFO Showcase)
// Covers: pd_osc, pd_osccos, pd_oscp, pd_quadosc, pd_triosc, pd_osc_spread,
//         pd_quad4, pd_lf_sawpos, pd_lf_sawpos_phase, pd_lf_saw,
//         pd_lf_trianglepos, pd_lf_triangle, pd_lf_squarewavepos,
//         pd_lf_squarewave, pd_lf_sh, pd_lfo_sync_hz, pd_bpm,
//         pd_fsw_active, pd_is_unlatch.

declare name "Ex Chorus";
declare zd2_display "EX CHORUS";
declare zd2_filename "EXCHORUS";
declare zd2_id "0600e002";
declare zd2_badge "EC";
declare zd2_dspload "14";
declare zd2_footswitch "true";
declare author "faust2zd2";
declare version "1.00";
declare description "Multi-voice stereo chorus demonstrating all Q31 Loop-1 LFO shapes, quadrature/3-phase/4-phase/spread modulation, BPM-synced LFO rate (pd_lfo_sync_hz, pd_bpm), and footswitch hooks (pd_fsw_active, pd_is_unlatch).";

import("stdfaust.lib");
import("pedal.lib");

mode_sel = hslider("[0]Mode[values:QUAD|3PH|SPRD|Q4|TRI|SAW|SQR|SH][tooltip:LFO modulation topology and waveshape.]", 0, 0, 7, 1);
rate_clk = hslider("[1]Rate[lfo_sync:0.1..6.0:0.1][tooltip:Chorus LFO rate (0.1..6.0 Hz or BPM-synced note subdivisions).]", 8, 0, 69, 1);
depth_k = hslider("[2]Depth[tooltip:Modulation sweep depth (0..100).]", 50, 0, 100, 1)*0.01:si.smoo;
spread_k = hslider("[3]Spread[tooltip:Stereo LFO phase offset for SPRD mode (0..100).]", 50, 0, 100, 1)*0.01:si.smoo;
mix_k = hslider("[4]Mix[tooltip:Dry/wet chorus blend (0..100).]", 50, 0, 100, 1)*0.01:si.smoo;
level_k = hslider("[5]Level[curve:stock_vol][tooltip:Output level (80 is unity).]", 80, 0, 100, 1):si.smoo;

f_hz = pd_lfo_sync_hz(rate_clk, 0.1, 6.0, 0.1, pd_bpm);

// Multi-phase & waveshape LFO bank (all share Loop-1 Q31 phase accumulator on C674x)
qL = pd_quadosc(f_hz):_, !;
qR = pd_quadosc(f_hz):!, _;

t0 = pd_triosc(f_hz):_, !, !;
t1 = pd_triosc(f_hz):!, _, !;
t2 = pd_triosc(f_hz):!, !, _;

spL = pd_osc_spread(f_hz, spread_k):_, !;
spR = pd_osc_spread(f_hz, spread_k):!, _;

q4a = pd_quad4(f_hz):_, !, !, !;
q4b = pd_quad4(f_hz):!, _, !, !;
q4c = pd_quad4(f_hz):!, !, _, !;
q4d = pd_quad4(f_hz):!, !, !, _;

triL = pd_lf_triangle(f_hz);
triR = 2.0*pd_lf_trianglepos(f_hz)-1.0;

sawL = pd_lf_saw(f_hz);
sawR = 2.0*(0.5*(pd_lf_sawpos(f_hz)+pd_lf_sawpos_phase(f_hz, 0.5)))-1.0;

sqrL = pd_lf_squarewave(f_hz);
sqrR = 2.0*pd_lf_squarewavepos(f_hz)-1.0;

shL = pd_lf_sh(f_hz);
shR = 0.5*(pd_osc(f_hz)+pd_osccos(f_hz)+pd_oscp(f_hz, 1.5707963))*0.66;

sel8(m, a, b, c, d, e, f, g, h) = ba.if(m<0.5,
    a,
    ba.if(m<1.5,
        b,
        ba.if(m<2.5,
            c,
            ba.if(m<3.5,
                d,
                ba.if(m<4.5,
                    e,
                    ba.if(m<5.5,
                        f,
                        ba.if(m<6.5, g, h)))))));

modL = sel8(mode_sel, qL, 0.5*(t0+t1), spL, 0.5*(q4a+q4c), triL, sawL, sqrL, shL);
modR = sel8(mode_sel, qR, 0.5*(t1+t2), spR, 0.5*(q4b+q4d), triR, sawR, sqrR, shR);

// Modulate depth via footswitch state (subtle boost when in unlatch momentary mode)
fsw_g = pd_fsw_active*(0.85+0.15*pd_is_unlatch);
base_s = pd_ms2samp(8.0);
swp_s = pd_ms2samp(3.5)*depth_k*fsw_g;
max_d_s = min(pd_ms2samp(45.0), 2048.0*PD_BUF_SCALE-4.0);

process(xL, xR) = (xL+mix_k*(pd_fdelay3(aa.clip(4.0, max_d_s, base_s+swp_s*modL), xL)-xL))*level_k, (xR+mix_k*(pd_fdelay3(aa.clip(4.0, max_d_s, base_s+swp_s*modR), xR)-xR))*level_k;
