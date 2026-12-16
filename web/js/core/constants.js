/**
 * Static constants, presets, keyboard layout, and sequencer pattern banks
 * for the Stomphacks ZD2 WebAssembly Pedalboard Auditioner.
 */

export const MAX_CHAIN_SLOTS = 6;
export const SAVED_CHAINS_KEY = 'faust2zd2_saved_chains_v1';

export const PRESETS = Object.freeze({
  smiths_jangle: [
    'jnglcmp',
    {
      slug: 'chimepre',
      params: { Mode: 0, Gain: 36, Bass: 48, Chime: 68, Cut: 24, Sag: 32, Mix: 100, Level: 62 },
    },
    'harmtrm',
    {
      slug: 'amnesiadly',
      params: { Mode: 0, Time: 280, Fdbk: 36, Mod: 32, Drive: 22, Tone: 62, Mix: 32, Level: 80 },
    },
  ],
  jc120_indie_dream: [
    'jnglcmp',
    {
      slug: 'chimepre',
      params: { Mode: 1, Gain: 28, Bass: 46, Chime: 72, Cut: 18, Sag: 15, Mix: 100, Level: 80 },
    },
    {
      slug: 'glidvib',
      params: { Mode: 0, Rate: 34, Depth: 38, Rise: 4, Drift: 25, Tone: 74, Mix: 65, Level: 80 },
    },
    {
      slug: 'outoffocus',
      params: { Decay: 68, Mod: 48, Symph: 35, PreD: 19, Tone: 70, Mix: 45, Level: 80 },
    },
  ],
  souvlaki_wall: [
    'jnglcmp',
    {
      slug: 'taxidrv',
      params: { Level: 44 },
    },
    {
      slug: 'amnesiadly',
      params: { Mode: 0, Time: 340, Fdbk: 52, Mod: 48, Drive: 32, Tone: 52, Mix: 44, Level: 60 },
    },
    {
      slug: 'outoffocus',
      params: { Decay: 78, Mod: 60, Symph: 50, PreD: 19, Tone: 68, Mix: 58, Level: 80 },
    },
    {
      slug: 'luxhall',
      params: { Level: 60 },
    },
  ],
  loveless_glide: [
    {
      slug: 'glidvib',
      params: { Mode: 1, Rate: 32, Depth: 58, Rise: 5, Drift: 25, Tone: 68, Mix: 100, Level: 80 },
    },
    {
      slug: 'revgaze',
      params: { Mode: 0, Time: 25, Decay: 50, PreD: 8, Mod: 35, Tone: 62, Mix: 85, Level: 80 },
    },
    {
      slug: 'majormoot',
      params: { Mode: 0, Sust: 72, Tone: 54, Mids: 58, Mix: 100, Level: 22 },
    },
    {
      slug: 'luxtape',
      params: { Format: 1, Drive: 48, Bias: 55, Tone: 70, Bump: 28, Flutter: 18, Hiss: 10, Mix: 100, Level: 62 },
    },
  ],
  lush_4ad_shimmer: [
    'jnglcmp',
    'gnaw',
    {
      slug: 'lushphs',
      params: { Mode: 2, Rate: 3, Depth: 76, Res: 60, Center: 54, Spread: 75, Mix: 50, Level: 80 },
    },
    {
      slug: 'avalonflg',
      params: { Mode: 0, Rate: 2, Range: 58, Manual: 32, Color: 64, Tone: 74, Mix: 50, Level: 80 },
    },
    {
      slug: 'dreamvb',
      params: { Mode: 1, Decay: 74, PreDly: 22, Mod: 45, Tone: 42, Mix: 52, Level: 80 },
    },
  ],
  cocteau_vegas: [
    'jnglcmp',
    {
      slug: 'avalonflg',
      params: { Mode: 3, Rate: 3, Range: 60, Manual: 28, Color: 62, Tone: 78, Mix: 52, Level: 80 },
    },
    'orchchr',
    {
      slug: 'amnesiadly',
      params: { Mode: 3, Time: 300, Fdbk: 58, Mod: 42, Drive: 26, Tone: 58, Mix: 48, Level: 80 },
    },
    {
      slug: 'outoffocus',
      params: { Decay: 76, Mod: 58, Symph: 55, PreD: 19, Tone: 72, Mix: 56, Level: 80 },
    },
  ],
  modern_ambient_gaze: [
    {
      slug: 'glidvib',
      params: { Mode: 2, Rate: 14, Depth: 48, Rise: 9, Drift: 55, Tone: 58, Mix: 80, Level: 80 },
    },
    {
      slug: 'revgaze',
      params: { Mode: 2, Time: 40, Decay: 64, PreD: 12, Mod: 40, Tone: 64, Mix: 62, Level: 80 },
    },
    'burrowdly',
    {
      slug: 'etherrvb',
      params: { Mode: 1, Decay: 80, Shim: 54, Mod: 48, Tone: 64, PreD: 28, Freeze: 0, Mix: 58, Level: 80 },
    },
  ],
  dark_star_dream: [
    {
      slug: 'lushphs',
      params: { Mode: 3, Rate: 2, Depth: 68, Res: 52, Center: 46, Spread: 90, Mix: 50, Level: 80 },
    },
    {
      slug: 'amnesiadly',
      params: { Mode: 2, Time: 410, Fdbk: 54, Mod: 36, Drive: 34, Tone: 48, Mix: 46, Level: 80 },
    },
    {
      slug: 'etherrvb',
      params: { Mode: 2, Decay: 82, Shim: 60, Mod: 52, Tone: 52, PreD: 30, Freeze: 0, Mix: 60, Level: 80 },
    },
  ],
  mastering_bus: [
    {
      slug: 'datdesk',
      params: { Trim: 18, Low: 50, Mid: 50, High: 56, DAT: 28, Mix: 70, Level: 76 },
    },
    'busglue',
    {
      slug: 'luxtape',
      params: { Format: 0, Drive: 46, Bias: 68, Tone: 88, Bump: 22, Flutter: 8, Hiss: 10, Mix: 100, Level: 66 },
    },
    'peaklim',
  ],
  detroit_mv2_lux: [
    'dreamvb',
    {
      slug: 'datdesk',
      params: { Trim: 18, Low: 50, Mid: 50, High: 56, DAT: 28, Mix: 70, Level: 86 },
    },
    'luxhall',
    {
      slug: 'luxtape',
      params: { Format: 0, Drive: 44, Bias: 68, Tone: 86, Bump: 22, Flutter: 8, Hiss: 10, Mix: 100, Level: 82 },
    },
  ],
  mastering_dat_tape: [
    {
      slug: 'datdesk',
      params: { Trim: 18, Low: 50, Mid: 50, High: 56, DAT: 28, Mix: 70, Level: 76 },
    },
    {
      slug: 'luxtape',
      params: { Format: 0, Drive: 46, Bias: 68, Tone: 88, Bump: 22, Flutter: 8, Hiss: 10, Mix: 100, Level: 74 },
    },
  ],
  xa_lofi: ['playchp', { slug: 'playvrb', params: { Level: 38 } }],
  xa_dub: ['playchp', 'playdly', { slug: 'playvrb', params: { Level: 54 } }],
  xa_dream: ['playchr', 'playdly', { slug: 'playvrb', params: { Level: 62 } }],
  fm_32bit: [
    { slug: 'megachp', params: { Level: 50 } },
    'pcm8dly',
    { slug: 'ringvrb', params: { Level: 54 } },
  ],
  brr_16bit: ['superchp', 'firecho'],
  ebm_dirt: [
    { slug: 'deskdrv', params: { Level: 36 } },
    { slug: 'gnaw', params: { Level: 44 } },
    'tzflng',
  ],
  glitch_pitch: [
    { slug: 'cdskip', params: { Error: 20, Mix: 70, Level: 100 } },
    { slug: 'rackptch', params: { Level: 100 } },
    { slug: 'popwg', params: { Mix: 55, Level: 100 } },
  ],
  parallel_split: ['wfsplit', 'swedsaw', 'wfswap', 'playvrb', 'wfmerge'],
});

export const PRESET_OPTIONS = Object.freeze([
  { id: 'smiths_jangle', label: 'Indie Jangle: AC30 Top Boost (Jngl Cmp → Chime Pre AC30 → Harm Trm → AmnesiaDly)' },
  { id: 'jc120_indie_dream', label: 'Indie Dream: JC-120 Bright (Jngl Cmp → Chime Pre JC120 → Glid Vib → OutOfFocus)' },
  { id: 'souvlaki_wall', label: 'Slowdive: Souvlaki Wall (Jngl Cmp → TaxiDriver → AmnesiaDly → OutOfFocus → Lux Hall)' },
  { id: 'loveless_glide', label: 'MBV: Loveless Glide Fuzz (Glid Vib → Rev Gaze → Major Moot → Lux Tape)' },
  { id: 'lush_4ad_shimmer', label: 'Lush: Spooky 4AD Shimmer (Jngl Cmp → Gnaw → Lush Phs → Avalon Flg → DreamVerb)' },
  { id: 'cocteau_vegas', label: 'Cocteau Twins: Heaven or Las Vegas (Jngl Cmp → Avalon Flg → Orch Chr → AmnesiaDly → OutOfFocus)' },
  { id: 'modern_ambient_gaze', label: 'Modern Ambient Gaze (Glid Vib Warp → Rev Gaze Swell → Burrow Dly → Ether Rvb Shimmer)' },
  { id: 'dark_star_dream', label: 'Dark Star Sub-Octave Dream (Lush Phs Bi-Phase → AmnesiaDly Echo 4 → Ether Rvb Dark)' },
  { id: 'mastering_bus', label: 'Mastering Bus (DAT Desk → Bus Glue → Lux Tape → Peak Lim)' },
  { id: 'detroit_mv2_lux', label: 'Detroit Pad Space (MV2 → DAT Desk → Lux Hall → Lux Tape)' },
  { id: 'mastering_dat_tape', label: 'Mastering: DAT Desk → 30 IPS Tape (DAT Desk → Lux Tape)' },
  { id: 'xa_lofi', label: '32-Bit XA Lo-Fi Space (Play Chip → Play Verb)' },
  { id: 'xa_dub', label: '32-Bit XA BBD Dub (Play Chip → Play Delay → Play Verb)' },
  { id: 'xa_dream', label: '32-Bit XA Dream Pad (Play Chr → Play Delay → Play Verb)' },
  { id: 'fm_32bit', label: 'FM / PCM / SCSP (Mega Chip → PCM8 Delay → Ring Verb)' },
  { id: 'brr_16bit', label: '16-Bit BRR Echo (Super Chip → FIR Echo)' },
  { id: 'ebm_dirt', label: 'Industrial EBM (Desk Drive → Slew Drive → TZ Flanger)' },
  { id: 'glitch_pitch', label: 'Glitch Pitch (CD Skip → Rack Pitch → Pop WG)' },
  { id: 'parallel_split', label: 'Parallel Split/Merge (WfSplit → Swed Saw → WfSwap → Play Verb → WfMerge)' },
]);

export const KEYBOARD_NOTES = Object.freeze([
  { note: 'C3',  key: 'z', freq: 130.81, black: false },
  { note: 'C#3', key: 's', freq: 138.59, black: true },
  { note: 'D3',  key: 'x', freq: 146.83, black: false },
  { note: 'D#3', key: 'd', freq: 155.56, black: true },
  { note: 'E3',  key: 'c', freq: 164.81, black: false },
  { note: 'F3',  key: 'v', freq: 174.61, black: false },
  { note: 'F#3', key: 'g', freq: 185.00, black: true },
  { note: 'G3',  key: 'b', freq: 196.00, black: false },
  { note: 'G#3', key: 'h', freq: 207.65, black: true },
  { note: 'A3',  key: 'n', freq: 220.00, black: false },
  { note: 'A#3', key: 'j', freq: 233.08, black: true },
  { note: 'B3',  key: 'm', freq: 246.94, black: false },
  { note: 'C4',  key: 'q', altKey: ',', freq: 261.63, black: false },
  { note: 'C#4', key: '2', altKey: 'l', freq: 277.18, black: true },
  { note: 'D4',  key: 'w', altKey: '.', freq: 293.66, black: false },
  { note: 'D#4', key: '3', altKey: ';', freq: 311.13, black: true },
  { note: 'E4',  key: 'e', altKey: '/', freq: 329.63, black: false },
  { note: 'F4',  key: 'r', freq: 349.23, black: false },
  { note: 'F#4', key: '5', freq: 369.99, black: true },
  { note: 'G4',  key: 't', freq: 392.00, black: false },
  { note: 'G#4', key: '6', freq: 415.30, black: true },
  { note: 'A4',  key: 'y', freq: 440.00, black: false },
  { note: 'A#4', key: '7', freq: 466.16, black: true },
  { note: 'B4',  key: 'u', freq: 493.88, black: false },
  { note: 'C5',  key: 'i', freq: 523.25, black: false },
]);

export const SYNTH_VOICE_OPTIONS = Object.freeze([
  { id: 'acid_saw', label: 'TB-303 Saw' },
  { id: 'acid_sqr', label: 'TB-303 Square' },
  { id: 'sh101',    label: 'SH-101 Bass' },
  { id: 'pluck',    label: 'Synth Pluck' },
  { id: 'guitar',   label: 'Single-Coil Guitar' },
  { id: 'saw_pad',  label: 'Detuned Saw Pad' },
  { id: 'pad',      label: 'Dreamy Pad' },
]);

export const SYNTH_PATTERN_OPTIONS = Object.freeze([
  { id: 'acid1',           label: 'Acid 1 (Classic)' },
  { id: 'acid2',           label: 'Acid 2 (Phuture)' },
  { id: 'sh101',           label: 'Electro Funk' },
  { id: 'ebm',             label: 'EBM Octave' },
  { id: 'minimal',         label: 'Dark Minimal' },
  { id: 'jangle_guitar',   label: 'Jangle Arp & Chords' },
  { id: 'guitar_strum',    label: 'Shoegaze Strum (D-DU-UDU)' },
  { id: 'detuned_saw_pad', label: 'Slow Chords (2-Bar)' },
  { id: 'dreamy_pad',      label: 'Long Swell Chords' },
  { id: 'whole_saw',       label: 'Whole Note (A2)' },
]);

export const SYNTH_COMBO_OPTIONS = Object.freeze([
  { id: 'saw_pad_chords',  label: 'Detuned Saw Pad · Slow Chords',  voice: 'saw_pad',  pattern: 'detuned_saw_pad' },
  { id: 'dreamy_pad',      label: 'Dreamy Pad · Long Swell',        voice: 'pad',      pattern: 'dreamy_pad' },
  { id: 'jangle_guitar',   label: 'Single-Coil · Jangle Arp',       voice: 'guitar',   pattern: 'jangle_guitar' },
  { id: 'shoegaze_strum',  label: 'Single-Coil · Shoegaze Strum',   voice: 'guitar',   pattern: 'guitar_strum' },
  { id: 'acid_classic',    label: 'TB-303 Saw · Acid 1',            voice: 'acid_saw', pattern: 'acid1' },
  { id: 'acid_phuture',    label: 'TB-303 Square · Acid 2',         voice: 'acid_sqr', pattern: 'acid2' },
  { id: 'sh101_funk',      label: 'SH-101 Bass · Electro Funk',     voice: 'sh101',    pattern: 'sh101' },
  { id: 'ebm_octave',      label: 'TB-303 Saw · EBM Octave',        voice: 'acid_saw', pattern: 'ebm' },
  { id: 'minimal_dark',    label: 'TB-303 Saw · Dark Minimal',      voice: 'acid_saw', pattern: 'minimal' },
  { id: 'whole_saw_drone', label: 'TB-303 Saw · Whole Note (A2)',   voice: 'acid_saw', pattern: 'whole_saw' },
]);

export const DRUM_KIT_OPTIONS = Object.freeze([
  { id: '909', label: 'TR-909 Techno' },
  { id: '808', label: 'TR-808 Electro' },
]);

export const DRUM_PATTERN_OPTIONS = Object.freeze([
  { id: 'techno909',  label: '909 Techno (4/4)' },
  { id: 'electro808', label: '808 Electro Break' },
  { id: 'detroit',    label: 'Detroit Minimal' },
  { id: 'hardgroove', label: 'Hardgroove 16ths' },
]);

export const DRUM_PAD_VOICES = Object.freeze(['bd', 'sd', 'cp', 'ch', 'oh', 'cb']);

export const SOURCE_TABS = Object.freeze([
  { id: 'synth',  label: 'Test Synth',         shortLabel: 'Synth' },
  { id: 'drums',  label: '808 / 909 Beat',     shortLabel: 'Drums' },
  { id: 'sample', label: 'Dry Samples / File', shortLabel: 'Sample' },
  { id: 'mic',    label: 'Live Mic / Guitar',  shortLabel: 'Mic' },
]);

export const STUDIO_SOURCE_TABS = Object.freeze([
  ...SOURCE_TABS,
  { id: 'signals', label: 'Test Signals', shortLabel: 'Signals' },
]);

export const ACID_PATTERNS = Object.freeze({
  acid1: [
    { n: 36, a: 1, s: 0 }, { n: 36, a: 0, s: 0 }, { n: 48, a: 1, s: 1 }, { n: 36, a: 0, s: 0 },
    { n: 39, a: 0, s: 0 }, { n: 36, a: 0, s: 1 }, { n: 43, a: 1, s: 0 }, { n: null, a: 0, s: 0 },
    { n: 36, a: 0, s: 0 }, { n: 46, a: 1, s: 1 }, { n: 48, a: 1, s: 0 }, { n: 39, a: 0, s: 0 },
    { n: 43, a: 1, s: 1 }, { n: 41, a: 0, s: 0 }, { n: 39, a: 1, s: 0 }, { n: 36, a: 0, s: 0 },
  ],
  acid2: [
    { n: 33, a: 1, s: 0 }, { n: null, a: 0, s: 0 }, { n: 45, a: 1, s: 1 }, { n: 43, a: 0, s: 0 },
    { n: 33, a: 0, s: 0 }, { n: 36, a: 1, s: 0 }, { n: 33, a: 0, s: 1 }, { n: 40, a: 1, s: 0 },
    { n: 33, a: 0, s: 0 }, { n: 45, a: 1, s: 0 }, { n: null, a: 0, s: 0 }, { n: 48, a: 1, s: 1 },
    { n: 45, a: 0, s: 0 }, { n: 40, a: 1, s: 1 }, { n: 36, a: 0, s: 0 }, { n: 38, a: 1, s: 0 },
  ],
  sh101: [
    { n: 31, a: 1, s: 0 }, { n: null, a: 0, s: 0 }, { n: 43, a: 0, s: 0 }, { n: 31, a: 0, s: 1 },
    { n: 34, a: 1, s: 0 }, { n: null, a: 0, s: 0 }, { n: 31, a: 1, s: 0 }, { n: null, a: 0, s: 0 },
    { n: 36, a: 1, s: 1 }, { n: 38, a: 0, s: 0 }, { n: 31, a: 1, s: 0 }, { n: null, a: 0, s: 0 },
    { n: 41, a: 0, s: 1 }, { n: 38, a: 1, s: 0 }, { n: 34, a: 0, s: 0 }, { n: 31, a: 0, s: 0 },
  ],
  ebm: [
    { n: 36, a: 1, s: 0 }, { n: 36, a: 0, s: 0 }, { n: 48, a: 1, s: 0 }, { n: 36, a: 0, s: 0 },
    { n: 36, a: 1, s: 0 }, { n: 36, a: 0, s: 0 }, { n: 46, a: 1, s: 0 }, { n: 48, a: 0, s: 0 },
    { n: 36, a: 1, s: 0 }, { n: 36, a: 0, s: 0 }, { n: 48, a: 1, s: 1 }, { n: 43, a: 0, s: 0 },
    { n: 39, a: 1, s: 0 }, { n: 39, a: 0, s: 0 }, { n: 41, a: 1, s: 0 }, { n: 43, a: 1, s: 0 },
  ],
  minimal: [
    { n: 36, a: 1, s: 0 }, { n: null, a: 0, s: 0 }, { n: null, a: 0, s: 0 }, { n: 36, a: 0, s: 1 },
    { n: 37, a: 1, s: 0 }, { n: null, a: 0, s: 0 }, { n: 48, a: 1, s: 1 }, { n: 36, a: 0, s: 0 },
    { n: null, a: 0, s: 0 }, { n: 36, a: 0, s: 0 }, { n: 43, a: 1, s: 0 }, { n: null, a: 0, s: 0 },
    { n: 37, a: 0, s: 1 }, { n: 36, a: 1, s: 0 }, { n: null, a: 0, s: 0 }, { n: 46, a: 1, s: 0 },
  ],
});

export const DREAMY_PAD_CHORDS = Object.freeze([
  [48, 55, 58, 62], // Cm9
  [44, 51, 55, 60], // Abmaj7
  [41, 48, 51, 55], // Fm9
  [46, 53, 55, 62], // Bb6/9
  [48, 55, 60, 63], // Cm (open)
  [44, 51, 56, 62], // Abmaj9#11
  [41, 48, 53, 58], // Fm11
  [43, 50, 53, 60], // G7sus4
]);

export const JANGLE_GUITAR_CHORDS = Object.freeze([
  [40, 47, 52, 56, 59, 64], // E major open
  [45, 52, 57, 59, 64, 68], // Amaj9
  [49, 56, 59, 61, 64, 68], // C#m7
  [47, 54, 59, 61, 64, 66], // Bsus4
]);

export const DRUM_PATTERNS = Object.freeze({
  techno909: {
    bd: [2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 1],
    sd: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    cp: [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0],
    ch: [1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 2],
    oh: [0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0],
    cb: [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0],
  },
  electro808: {
    bd: [2, 0, 0, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 1, 0],
    sd: [0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 2, 0, 0, 1],
    cp: [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0],
    ch: [2, 0, 1, 1, 2, 0, 1, 1, 2, 0, 1, 1, 2, 1, 0, 1],
    oh: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0],
    cb: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  detroit: {
    bd: [2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0],
    sd: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    cp: [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0],
    ch: [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
    oh: [0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0],
    cb: [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1],
  },
  hardgroove: {
    bd: [2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 1, 0],
    sd: [0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0],
    cp: [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0],
    ch: [1, 1, 0, 2, 1, 1, 0, 2, 1, 1, 0, 2, 1, 1, 0, 2],
    oh: [0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0],
    cb: [0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
  },
});

export function cloneDrumPattern(pat) {
  return {
    bd: [...pat.bd],
    sd: [...pat.sd],
    cp: [...pat.cp],
    ch: [...pat.ch],
    oh: [...pat.oh],
    cb: [...pat.cb],
  };
}

export const isPadPattern = (val) => val === 'dreamy_pad' || val === 'detuned_saw_pad';
export const isGuitarPattern = (val) => val === 'jangle_guitar' || val === 'guitar_strum';
