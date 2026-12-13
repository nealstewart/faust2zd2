/**
 * Static constants, presets, keyboard layout, and sequencer pattern banks
 * for the Stomphacks ZD2 WebAssembly Pedalboard Auditioner.
 */

export const MAX_CHAIN_SLOTS = 6;
export const SAVED_CHAINS_KEY = 'zoom_faust_fx_saved_chains_v1';

export const PRESETS = Object.freeze({
  mastering_bus: [
    {
      slug: 'datdesk',
      params: { Trim: 18, Low: 50, Mid: 50, High: 56, DAT: 28, Mix: 70, Level: 86 },
    },
    'busglue',
    {
      slug: 'luxtape',
      params: { Format: 0, Drive: 46, Bias: 68, Tone: 88, Bump: 22, Flutter: 8, Hiss: 10, Mix: 100, Level: 82 },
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
      params: { Trim: 18, Low: 50, Mid: 50, High: 56, DAT: 28, Mix: 70, Level: 92 },
    },
    {
      slug: 'luxtape',
      params: { Format: 0, Drive: 46, Bias: 68, Tone: 88, Bump: 22, Flutter: 8, Hiss: 10, Mix: 100, Level: 82 },
    },
  ],
  xa_lofi: ['playchp', 'playvrb'],
  xa_dub: ['playchp', 'playdly', 'playvrb'],
  xa_dream: ['playchr', 'playdly', 'playvrb'],
  fm_32bit: ['megachp', 'pcm8dly', 'ringvrb'],
  brr_16bit: ['superchp', 'firecho'],
  ebm_dirt: ['deskdrv', 'gnaw', 'tzflng'],
  glitch_pitch: ['cdskip', 'rackptch', 'popwg'],
  parallel_split: ['wfsplit', 'swedsaw', 'wfswap', 'playvrb', 'wfmerge'],
});

export const PRESET_OPTIONS = Object.freeze([
  { id: 'mastering_bus', label: 'Mastering Bus (DAT Desk → Bus Glue → Lux Tape → Peak Lim)' },
  { id: 'detroit_mv2_lux', label: 'Detroit Pad Space (MV2 → DAT Desk → Lux Hall → Lux Tape)' },
  { id: 'mastering_dat_tape', label: 'Mastering: DAT Desk → 30 IPS Tape (DAT Desk → Lux Tape)' },
  { id: 'xa_lofi', label: '32-Bit XA Lo-Fi Space (PLAY CHIP → Play Verb)' },
  { id: 'xa_dub', label: '32-Bit XA BBD Dub (PLAY CHIP → Play Delay → Play Verb)' },
  { id: 'xa_dream', label: '32-Bit XA Dream Pad (Play Chr → Play Delay → Play Verb)' },
  { id: 'fm_32bit', label: 'FM / PCM / SCSP (MEGA CHIP → PCM8 Delay → Ring Verb)' },
  { id: 'brr_16bit', label: '16-Bit BRR Echo (SUPER CHIP → FIR Echo)' },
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
  { id: 'acid_saw', label: 'TB-303 Acid Saw' },
  { id: 'acid_sqr', label: 'TB-303 Acid Square' },
  { id: 'sh101',    label: 'SH-101 Rubbery Bass' },
  { id: 'pluck',    label: 'Pluck' },
  { id: 'guitar',   label: 'Jangle Guitar (Single-Coil)' },
  { id: 'saw_pad',  label: 'Detuned Saw Pad' },
  { id: 'pad',      label: 'Dreamy Pad' },
]);

export const SYNTH_PATTERN_OPTIONS = Object.freeze([
  { id: 'acid1',           label: 'Acid 1 (Classic)' },
  { id: 'acid2',           label: 'Acid 2 (Phuture)' },
  { id: 'sh101',           label: 'SH-101 Electro Funk' },
  { id: 'ebm',             label: 'EBM Octave' },
  { id: 'minimal',         label: 'Dark Minimal' },
  { id: 'jangle_guitar',   label: 'Jangle Guitar (Arp & Chords)' },
  { id: 'detuned_saw_pad', label: 'Detuned Saw Pad' },
  { id: 'dreamy_pad',      label: 'Dreamy Pad (Long)' },
  { id: 'whole_saw',       label: 'Whole Note Saw (A2)' },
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
  { id: 'synth',  label: 'Test Synth' },
  { id: 'drums',  label: '808 / 909 Beat' },
  { id: 'sample', label: 'Dry Samples / File' },
  { id: 'mic',    label: 'Live Mic / Guitar' },
]);

export const STUDIO_SOURCE_TABS = Object.freeze([
  ...SOURCE_TABS,
  { id: 'signals', label: 'Test Signals' },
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
export const isGuitarPattern = (val) => val === 'jangle_guitar';
