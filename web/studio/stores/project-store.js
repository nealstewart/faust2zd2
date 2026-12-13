/**
 * Studio Project Draft, Server Catalogs (`effects`, `templates`, `samples`),
 * and Compiler Diagnostics Store (`createProjectStore`).
 */

import { batch, computed, readonly, signal } from '../../js/core/signals.js';
import { highlightFaust } from '../highlighter.js';

export const DRAFT_STORAGE_KEY = 'zoom_faust_studio_draft_v4';

export const DEFAULT_DSP = `declare name "RoomVerb";
declare zd2_filename "XXRMVERB";
declare zd2_id "07001995";
declare version "1.00";
declare zd2_display "ROOM VRB";
declare zd2_badge "RV";
declare description "9-knob stereo Schroeder room reverb with pre-delay, size, damping, width, and level.";

import("stdfaust.lib");

decay  = hslider("Decay[1][unit:%][tooltip:Reverb tail length (0..100).]", 65, 0, 100, 1) : /(100.0) : si.smoo;
predly = hslider("PreDly[2][unit:ms][tooltip:Pre-delay before early reflections (0..120 ms).]", 18, 0, 120, 1) : si.smoo;
size   = hslider("Size[3][unit:%][tooltip:Room size scaling (30..100).]", 75, 30, 100, 1) : /(100.0) : si.smoo;
damp   = hslider("Damp[4][unit:%][tooltip:High-frequency tail damping (0..100).]", 42, 0, 100, 1) : /(100.0) : si.smoo;
lowcut = hslider("LowCut[5][unit:Hz][tooltip:Pre-tank high-pass filter (40..500 Hz).]", 110, 40, 500, 1) : si.smoo;
tone   = hslider("Tone[6][unit:%][tooltip:Wet return brightness (0..100).]", 72, 0, 100, 1) : /(100.0) : si.smoo;
width  = hslider("Width[7][unit:%][tooltip:Stereo width of wet reverb (0..100).]", 85, 0, 100, 1) : /(100.0) : si.smoo;
mix    = hslider("Mix[8][unit:%][tooltip:Dry/wet reverb mix (0..100).]", 40, 0, 100, 1) : /(100.0) : si.smoo;
level  = hslider("Level[9][curve:stock_vol][tooltip:Output level (80 is unity).]", 80, 0, 100, 1) : /(80.0) : si.smoo;

// Feedback, damping & power-of-two delay scaling (C674x-safe)
fb       = 0.52 + decay * 0.40;
d        = 0.06 + damp * 0.80;
lp       = 1100.0 + tone * 8200.0;
preSamps = min(6000.0, predly * ma.SR / 1000.0);

preDelay = de.fdelay(8192, preSamps);
comb(n)  = (+ : de.fdelay(2048, n * size) : *(1.0 - d) : (+ ~ *(d))) ~ *(fb);
apf(n)   = fi.allpass_comb(1024, n, 0.5);

tankL = fi.highpass(1, lowcut) : preDelay
      <: (comb(1116), comb(1188), comb(1277), comb(1356)) :> *(0.28)
      : apf(225) : apf(556) : fi.lowpass(1, lp);

tankR = fi.highpass(1, lowcut) : preDelay
      <: (comb(1139), comb(1211), comb(1300), comb(1379)) :> *(0.28)
      : apf(248) : apf(579) : fi.lowpass(1, lp);

// Mid/Side stereo width on wet return
msWidth(w, l, r) = (mid + side * w), (mid - side * w)
with {
    mid  = 0.5 * (l + r);
    side = 0.5 * (l - r);
};

wetTank = (tankL, tankR) : msWidth(width);
process = ef.dryWetMixer(mix, wetTank) : (*(level), *(level));
`;

export function buildLineGutter(text) {
  const n = (text || '').split('\n').length;
  let g = '';
  for (let i = 1; i <= n; i++) g += i + (i < n ? '\n' : '');
  return g;
}

export function createProjectStore(initial = {}) {
  const effects = signal(Array.isArray(initial.effects) ? [...initial.effects] : []);
  const templates = signal(Array.isArray(initial.templates) ? [...initial.templates] : []);
  const samples = signal(Array.isArray(initial.samples) ? [...initial.samples] : []);

  const slug = signal(initial.slug ?? '');
  const dspCode = signal(initial.dspCode ?? DEFAULT_DSP);
  const name = signal(initial.name ?? 'RoomVerb');
  const filename = signal(initial.filename ?? 'XXRMVERB');
  const id = signal(initial.id ?? '07001995');
  const version = signal(initial.version ?? '1.00');
  const description = signal(initial.description ?? 'Stereo Schroeder room reverb with damping, tone, and mix.');
  const dirty = signal(Boolean(initial.dirty ?? false));
  const badgeOverride = signal(initial.badgeOverride ?? null);
  const diagnostic = signal(initial.diagnostic ?? null);

  const draftBadge = computed(() => {
    const isDirty = dirty.value;
    const cls = isDirty ? 'warn' : 'ok';
    const override = badgeOverride.value;
    const curSlug = slug.value;
    if (override) return { text: override, cls };
    if (curSlug) {
      return { text: isDirty ? `${curSlug} • unsaved` : `${curSlug} ✓`, cls };
    }
    return { text: isDirty ? 'Draft • unsaved' : 'Draft', cls };
  });

  const packageStepBadge = computed(() => filename.value.trim() || '—');

  const dspEditorModel = computed(() => {
    const code = dspCode.value;
    return {
      gutter: buildLineGutter(code),
      highlightedHtml: highlightFaust(code),
    };
  });

  const manifestOverride = computed(() => {
    const fxIdVal = (id.value.trim() || '07001000').replace(/^0x/i, '');
    return {
      name: name.value.trim() || 'MyGain',
      filename: filename.value.trim() || 'XXMYGAIN',
      id: fxIdVal,
      author: 'waveformer',
      version: version.value.trim() || '1.00',
      description: description.value.trim() || '',
    };
  });

  const draftPersistPayload = computed(() => ({
    slug: slug.value,
    dsp: dspCode.value,
    name: name.value,
    filename: filename.value,
    id: id.value,
    version: version.value,
    desc: description.value,
  }));

  function setDiagnostic(diag) {
    if (!diag) {
      diagnostic.value = null;
      return;
    }
    diagnostic.value = {
      stage: diag.stage || 'error',
      message: diag.message || 'Unknown error',
      line: typeof diag.line === 'number' && diag.line > 0 ? diag.line : null,
      column: diag.column || null,
      suggestion: diag.suggestion || null,
    };
  }

  return {
    effects: readonly(effects),
    templates: readonly(templates),
    samples: readonly(samples),
    slug: readonly(slug),
    dspCode: readonly(dspCode),
    name: readonly(name),
    filename: readonly(filename),
    id: readonly(id),
    version: readonly(version),
    description: readonly(description),
    dirty: readonly(dirty),
    badgeOverride: readonly(badgeOverride),
    diagnostic: readonly(diagnostic),
    draftBadge,
    packageStepBadge,
    dspEditorModel,
    manifestOverride,
    draftPersistPayload,

    // ---- Action Methods ----
    setCatalogEffects(list) {
      effects.value = Array.isArray(list) ? list : [];
    },

    setCatalogTemplates(list) {
      templates.value = Array.isArray(list) ? list : [];
    },

    setCatalogSamples(list) {
      samples.value = Array.isArray(list) ? list : [];
    },

    hydrateDraft(raw) {
      if (!raw || typeof raw !== 'object') return;
      batch(() => {
        const s = raw.slug || '';
        slug.value = s;
        dspCode.value = typeof raw.dsp === 'string' && raw.dsp.trim() ? raw.dsp : DEFAULT_DSP;
        if (raw.name) name.value = raw.name;
        if (raw.filename) filename.value = raw.filename;
        if (raw.id) id.value = raw.id;
        if (raw.version) version.value = raw.version;
        if (typeof raw.desc === 'string') description.value = raw.desc;
        dirty.value = false;
        badgeOverride.value = s ? `${s} (restored)` : 'Draft (restored)';
      });
    },

    updateField(patch) {
      if (!patch || typeof patch !== 'object') return;
      batch(() => {
        if (patch.slug !== undefined) slug.value = String(patch.slug);
        if (patch.dspCode !== undefined) dspCode.value = String(patch.dspCode);
        if (patch.name !== undefined) name.value = String(patch.name);
        if (patch.filename !== undefined) filename.value = String(patch.filename);
        if (patch.id !== undefined) id.value = String(patch.id);
        if (patch.version !== undefined) version.value = String(patch.version);
        if (patch.description !== undefined) description.value = String(patch.description);
        dirty.value = true;
        badgeOverride.value = null;
      });
    },

    assignNextId(hexId) {
      id.value = String(hexId ?? '').replace(/^0x/i, '');
    },

    applyLoadedEffect(data) {
      if (!data) return;
      const m = data.manifest || {};
      const nextSlug = data.slug || '';
      batch(() => {
        slug.value = nextSlug;
        dspCode.value = data.dsp_code || '';
        name.value = m.name || nextSlug;
        filename.value = m.filename || `XX${nextSlug.toUpperCase().slice(0, 6)}`;
        if (m.id) id.value = String(m.id).replace(/^0x/i, '');
        if (m.version) version.value = m.version;
        description.value = m.description || '';
        dirty.value = false;
        badgeOverride.value = null;
        diagnostic.value = null;
      });
    },

    applyTemplate(templateId) {
      const tpl = templates.peek().find((t) => t.id === templateId);
      if (!tpl) return false;
      batch(() => {
        slug.value = '';
        dspCode.value = tpl.dsp_code;
        name.value = tpl.name.replace(/\s+/g, '').slice(0, 12);
        filename.value = tpl.filename;
        description.value = tpl.description;
        dirty.value = true;
        badgeOverride.value = `Template: ${tpl.name}`;
        diagnostic.value = null;
      });
      return true;
    },

    markSaved(savedSlug) {
      batch(() => {
        slug.value = savedSlug;
        dirty.value = false;
        badgeOverride.value = `Saved effects/${savedSlug}/`;
      });
    },

    setDiagnostic,

    clearDiagnostic() {
      diagnostic.value = null;
    },
  };
}
