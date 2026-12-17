// effects/glidvib/glidvib.dsp
//
// Boss VB-2 / VB-2W MN3007 BBD Pitch Vibrato, Jazzmaster Glide & Warped Vinyl ("GLID VIB")
// implemented in FAUST
//
// Hardware-Referenced Specifications:
//   - Boss VB-2 / VB-2W Vibrato (Boss Service Notes & Schematic):
//       * BBD chip: Matsushita/Panasonic MN3007 (1024-stage) + MN3102 clock driver
//       * Factory center clock (VR4): 8.3 us period -> f_clk ~= 120 kHz ->
//         nominal center delay t_d = 1024 / (2 * 120,000) = 4.27 ms
//       * Bridged-T smooth sine-like LFO (2..15 Hz native, extended down to 0.25 Hz + BPM sync)
//       * Rise Time ramp: 150 ms .. 5,000 ms (0 ms = instant) triggered on note onset
//       * Audio bandwidth: 40 Hz .. 17 kHz BBD anti-aliasing/reconstruction filter
//   - Diamond Vibrato nod:
//       * Dialing `Mix` back from 100% (pure pitch vibrato) to 50% yields lush BBD stereo chorus
//   - Chase Bliss Warped Vinyl nod (`WARP` mode + `Drift`):
//       * Dual-LFO + low-passed random wander (`pd_lf_sh` smoothed via EMA) + warm vinyl LPF
//   - 3 Modes:
//       * VB2   : Pure Boss VB-2 MN3007 sine pitch vibrato
//       * GLIDE : Envelope-triggered Rise ramp + asymmetric downward Jazzmaster whammy dip
//       * WARP  : Warped Vinyl dual-LFO + organic Brownian pitch drift + warm BBD saturation
//
// Credits & Thanks: Freek Sangster (Bucket-Brigade Device invention); Joel Korte (Chase Bliss Warped Vinyl).

declare name "Glid Vib";
declare zd2_filename "HVGLDVIB";
declare zd2_id "0600a0c1";
declare author "hverv";
declare version "1.00";
declare zd2_display "GLID VIB";
declare zd2_badge "GV";
declare description "Boss VB-2/VB-2W MN3007 BBD pitch vibrato with envelope-triggered Jazzmaster Rise glide and Chase Bliss Warped Vinyl drift (VB2, GLIDE, WARP). Thanks to Freek Sangster (BBD invention) and Joel Korte (Warped Vinyl).";
declare credits "Freek Sangster (Bucket-Brigade Device invention); Joel Korte (Chase Bliss Warped Vinyl)";
declare zd2_dspload "22";
declare zd2_footswitch "true";

import("stdfaust.lib");
import("pedal.lib");

// ---- 8 Knobs (2 Pages of 4 on Zoom MS-70CDR+) ----
mode_sel = hslider("Mode[1][values:VB2|GLIDE|WARP][tooltip:Vibrato engine (VB2 = Boss VB-2 MN3007 sine, GLIDE = Jazzmaster envelope dip + Rise, WARP = Warped Vinyl drift + warmth).]", 0, 0, 2, 1);
rate_hz = hslider("Rate[2][zoom:lfo_sync][tooltip:LFO modulation rate (0.25..14.0 Hz + BPM-synced note subdivisions; 4.2 Hz classic VB-2).]", 4.2, 0.25, 14.0, 0.05);
depth_k = hslider("Depth[3][tooltip:Pitch vibrato modulation depth (0..100).]", 45, 0, 100, 1)*0.01:si.smoo;
rise_ms = hslider("Rise[4][unit:ms][tooltip:VB-2 / envelope swell-in ramp time (0 = instant, 150..5000 ms authentic VB-2 Rise range).]", 350, 0, 5000, 10);
drift_k = hslider("Drift[5][tooltip:Organic Warped Vinyl / worn-tape random pitch wander (0..100).]", 20, 0, 100, 1)*0.01:si.smoo;
tone_k = hslider("Tone[6][tooltip:MN3007 BBD / vinyl reconstruction LPF (0 = dark 2.2 kHz lofi, 70 = warm BBD, 100 = 17 kHz open).]", 70, 0, 100, 1)*0.01:si.smoo;
mix_k = hslider("Mix[7][tooltip:Dry/Wet blend (100 = true Boss VB-2 pitch vibrato, 50 = lush Diamond BBD stereo chorus).]", 100, 0, 100, 1)*0.01:si.smoo;
level_k = hslider("Level[8][curve:stock_vol][tooltip:Master output level (80 is unity).]", 80, 0, 100, 1):si.smoo;

SR = ma.SR;
PI = ma.PI;

ema_hz(hz) = u*(1.0-u*(0.47537-u*(0.12210-0.01324*u)))
    with {
        u = min(3.0, 2.0*PI*hz/SR);
    };
ema_ms(ms) = u*(1.0-0.5*u)
    with {
        u = min(0.25, 1.0/(0.001*max(0.5, ms)*SR));
    };

sel3(m, v0, v1, v2) = ba.if(m<0.5, v0, ba.if(m<1.5, v1, v2));

// ---- 1. Block-Rate Mode, BBD Bandwidth & Rise Coefficients ----
is_glide = ba.if((mode_sel>0.5)&(mode_sel<1.5), 1.0, 0.0):si.smoo;
is_warp = ba.if(mode_sel>1.5, 1.0, 0.0):si.smoo;

// Authentic MN3007 BBD bandwidth: 2.2 kHz .. 17 kHz (darker in WARP mode)
tone_sc = tone_k*tone_k;
bbd_mul = sel3(mode_sel, 1.00, 0.92, 0.68):si.smoo;
bbd_hz = (2200.0+tone_sc*14800.0)*bbd_mul;
bbd_a = ema_hz(min(17500.0, bbd_hz));
hp40_a = ema_hz(40.0);

// Unit-amplitude stereo phase rotation across modes (preserves full R vibrato depth)
// VB2 = 22.5 deg, GLIDE = 40.5 deg, WARP = 64.8 deg
sp_c = sel3(mode_sel, 0.9238795, 0.7604060, 0.4257793):si.smoo;
sp_s = sel3(mode_sel, 0.3826834, 0.6494480, 0.9048271):si.smoo;

// VB-2 nominal center delay: 4.27 ms (MN3007 1024-stage @ 120 kHz); 5.25 ms in WARP for full Depth+Drift headroom
center_ms = 4.27+is_warp*0.98;
// Musical pitch excursion: up to +/-3.1 ms at Depth=100 (scales gently with rate so high rates stay musical)
rate_comp = (1.0/(1.0+0.14*max(0.0, rate_hz-4.0))):si.smoo;
max_exc_ms = 3.10*depth_k*(0.45+0.55*depth_k)*rate_comp;

// Rise-time ramp coefficient (0 ms -> instant 1.0)
rise_en = ba.if(rise_ms>5.0, 1.0, 0.0);
rise_a = ema_ms(max(20.0, rise_ms));
rel_a = ema_ms(180.0);
env_a = ema_ms(6.0);
dip_att = ema_ms(22.0);
dip_rel = ema_ms(260.0);

// Equal-power dry/wet blend (100% = pure pitch vibrato, 50% = unity-loudness BBD chorus)
mix_c = aa.clip(0.0, 1.0, mix_k);
dry_g = (1.0-mix_c)*(1.0+0.8284271*mix_c);
wet_g = mix_c*(1.0+0.8284271*(1.0-mix_c));

// ---- 2. LFO, Warped Vinyl Brownian Drift & Jazzmaster Envelope ----
s0 = pd_osc(rate_hz);
c0 = pd_osccos(rate_hz);
lfoL_raw = s0;
lfoR_raw = s0*sp_c+c0*sp_s;

// Asymmetric Jazzmaster whammy-bar wave in GLIDE mode (leans downward in pitch = longer delay)
shape_wave(w) = w+is_glide*(0.65*w+0.35*w*w-w);
lfoL = shape_wave(lfoL_raw);
lfoR = shape_wave(lfoR_raw);

// Secondary slow Warped Vinyl LFO + low-passed random sample-and-hold wander
warp_lfoL = pd_osc(0.37);
warp_lfoR = pd_osccos(0.43);
sh_a = ema_hz(1.6);
sh_wander = pd_ema(sh_a, pd_lf_sh(2.4));
drift_ms = (0.45*drift_k+is_warp*0.55*(0.35+0.65*drift_k))*1.45;

// ---- 3. VB-2 Envelope-Triggered Rise Ramp & Jazzmaster Attack Dip ----
rise_env(xL, xR) = rise_g, glide_dip
    with {
        pk = max(abs(xL), abs(xR));
        env = pd_ema(env_a, pk);
        gate = ba.if(env>0.008, 1.0, 0.0);
        rstep(g, prev) = prev+ba.if(g>prev, rise_a, rel_a)*(g-prev);
        ramp = (rstep(gate)~_);
        // If Rise == 0 ms, instant full depth; otherwise swell from 0.12 -> 1.0 on note onset
        rise_g = ba.if(rise_en>0.5, 0.12+0.88*ramp, 1.0);
        // Subtle downward Jazzmaster tremolo-arm dip on note attack in GLIDE mode
        dstep(v, prev) = prev+ba.if(v>prev, dip_att, dip_rel)*(v-prev);
        glide_dip = is_glide*min(1.0, (dstep(env)~_)*4.5)*depth_k*1.35;
    };

// ---- 4. BBD / Warped Vinyl Conditioning & Stereo 4-Point Cubic Delay ----
// Authentic MN3007 BBD anti-aliasing LPF before saturation + high-headroom ADAA clipper
bbd_sat(x) = s_cln+is_warp*(s_wrp-s_cln)
    with {
        s_cln = pd_soft_clip_adaa(x*0.45)*2.2222222;
        s_wrp = pd_soft_clip_adaa(x*0.95)*1.05;
    };
bbd_filt(x) = bbd_sat(pd_ema(bbd_a, x-pd_ema(hp40_a, x)));

process(xL, xR) = (xL*dry_g+wetL*wet_g)*level_k, (xR*dry_g+wetR*wet_g)*level_k
    with {
        rg = rise_env(xL, xR):_, !;
        gd = rise_env(xL, xR):!, _;

        modL_ms = max_exc_ms*rg*lfoL+drift_ms*(0.55*warp_lfoL+0.45*sh_wander)+gd;
        modR_ms = max_exc_ms*rg*lfoR+drift_ms*(0.55*warp_lfoR-0.45*sh_wander)+gd;

        dL = pd_ms2samp(max(0.45, center_ms+modL_ms));
        dR = pd_ms2samp(max(0.45, center_ms+modR_ms));

        wetL = bbd_filt(pd_fdelay3_n(2048, dL, xL));
        wetR = bbd_filt(pd_fdelay3_n(2048, dR, xR));
    };
