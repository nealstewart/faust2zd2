/**
 * Studio Project Draft, Bidirectional `.dsp` `declare` Metadata Sync, Content Hashes,
 * Server Catalogs (`effects`, `templates`, `samples`), and Compiler Diagnostics Store.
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
import("pedal.lib");

decay    = hslider("Decay[1][unit:%][tooltip:Reverb tail length (0..100).]", 65, 0, 100, 1) : /(100.0) : si.smoo;
predly   = hslider("PreDly[2][unit:ms][tooltip:Pre-delay before early reflections (0..120 ms).]", 18, 0, 120, 1) : si.smoo;
size     = hslider("Size[3][unit:%][tooltip:Room size scaling (30..100).]", 75, 30, 100, 1) : /(100.0) : si.smoo;
damp_raw = hslider("Damp[4][unit:%][tooltip:High-frequency tail damping (0..100).]", 42, 0, 100, 1) : /(100.0);
lowcut   = hslider("LowCut[5][unit:Hz][tooltip:Pre-tank high-pass filter (40..500 Hz).]", 110, 40, 500, 1) : si.smoo;
tone     = hslider("Tone[6][unit:%][tooltip:Wet return brightness (0..100).]", 72, 0, 100, 1) : /(100.0) : si.smoo;
width    = hslider("Width[7][unit:%][tooltip:Stereo width of wet reverb (0..100).]", 85, 0, 100, 1) : /(100.0) : si.smoo;
mix      = hslider("Mix[8][unit:%][tooltip:Dry/wet reverb mix (0..100).]", 40, 0, 100, 1) : /(100.0) : si.smoo;
level    = hslider("Level[9][curve:stock_vol][tooltip:Output level (80 is unity).]", 80, 0, 100, 1) : si.smoo;

// Feedback, Hz-scaled damping & pedal.lib time helpers (C674x-safe)
fb       = 0.52 + decay * 0.40;
dampHz   = 1200.0 + (1.0 - damp_raw) * 9500.0;
d        = exp(-2.0 * ma.PI * dampHz / ma.SR) : si.smoo;
lp       = 1100.0 + tone * 8200.0;
preSamps = pd_ms2samp(predly);

preDelay = de.fdelay(8192, preSamps);
comb(ms) = (+ : de.fdelay(2048, pd_ms2samp(ms) * size) : *(1.0 - d) : (+ ~ *(d))) ~ *(fb);
apf(ms)  = fi.allpass_comb(1022, int(pd_ms2samp(ms) + 0.5), 0.5);

tankL = fi.highpass(1, lowcut) : preDelay
      <: (comb(25.31), comb(26.94), comb(28.96), comb(30.75)) :> *(0.28)
      : apf(5.10) : apf(12.61) : fi.lowpass(1, lp);

tankR = fi.highpass(1, lowcut) : preDelay
      <: (comb(25.83), comb(27.46), comb(29.48), comb(31.27)) :> *(0.28)
      : apf(5.62) : apf(13.13) : fi.lowpass(1, lp);

// Mid/Side stereo width & unity-dry pedal blend
msWidth(w, l, r) = (mid + side * w), (mid - side * w)
with {
    mid  = 0.5 * (l + r);
    side = 0.5 * (l - r);
};

wetTank = (tankL, tankR) : msWidth(width);
dryG    = min(1.0, 2.0 * (1.0 - mix));
wetG    = min(1.0, 2.0 * mix);
mixOut(l, r, wl, wr) = ((l * dryG + wl * wetG) * level), ((r * dryG + wr * wetG) * level);
process(l, r) = (l, r, wetTank(l, r)) : mixOut;
`;

export function buildLineGutter(text) {
  const n = (text || '').split('\n').length;
  let g = '';
  for (let i = 1; i <= n; i++) g += i + (i < n ? '\n' : '');
  return g;
}

export function fnv1aHex(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const COSMETIC_DECLARE_LINE_RE =
  /^\s*declare\s+(?:name|zd2_filename|filename|zd2_id|id|version|zd2_display|zd2_badge|description|zd2_dspload|author)\s+"[^"]*"\s*;\s*$/gm;

export function computeDspBodyHash(code) {
  const stripped = String(code || '').replace(COSMETIC_DECLARE_LINE_RE, '');
  const norm = stripped
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0)
    .join('\n');
  return fnv1aHex(norm);
}

/**
 * Parse `declare <key> "<val>";` headers out of Faust `.dsp` code.
 */
export function parseDspDeclares(code) {
  const out = {};
  const re = /^\s*declare\s+([A-Za-z0-9_]+)\s+"([^"]*)"\s*;/gm;
  let m;
  while ((m = re.exec(String(code || ''))) !== null) {
    out[m[1]] = m[2];
  }
  return {
    name: out.name,
    filename: out.zd2_filename ?? out.filename,
    id: out.zd2_id ?? out.id,
    version: out.version,
    display: out.zd2_display,
    badge: out.zd2_badge,
    description: out.description,
    intentionalAliasing:
      typeof out.zd2_intentional_aliasing === 'string'
        ? /^(true|yes|1)$/i.test(out.zd2_intentional_aliasing.trim())
        : undefined,
  };
}

const DECLARE_KEY_MAP = Object.freeze({
  name: ['name'],
  filename: ['zd2_filename', 'filename'],
  id: ['zd2_id', 'id'],
  version: ['version'],
  display: ['zd2_display'],
  badge: ['zd2_badge'],
  description: ['description'],
});

/**
 * Patch `declare <key> "<val>";` headers directly inside `dspCode` so `.dsp` stays the single source of truth.
 */
export function patchDspDeclares(code, patch) {
  let next = String(code || '');
  const escapeVal = (v) => String(v ?? '').replace(/\\/g, '').replace(/"/g, "'").replace(/\r?\n/g, ' ');

  for (const [field, aliases] of Object.entries(DECLARE_KEY_MAP)) {
    if (patch[field] === undefined) continue;
    const canonical = aliases[0];
    const val = escapeVal(patch[field]);
    const aliasGroup = aliases.join('|');
    const lineRe = new RegExp(`^(\\s*declare\\s+)(?:${aliasGroup})(\\s+)"[^"]*"(\\s*;)`, 'm');
    if (lineRe.test(next)) {
      next = next.replace(lineRe, `$1${canonical}$2"${val}"$3`);
    } else if (val.length > 0) {
      // Insert after last existing top `declare ...;` line, or at top of file
      const allDeclRe = /^\s*declare\s+[A-Za-z0-9_]+\s+"[^"]*"\s*;\s*$/gm;
      let lastEnd = -1;
      let match;
      while ((match = allDeclRe.exec(next)) !== null) {
        lastEnd = match.index + match[0].length;
      }
      const newLine = `declare ${canonical} "${val}";`;
      if (lastEnd >= 0) {
        next = next.slice(0, lastEnd) + '\n' + newLine + next.slice(lastEnd);
      } else {
        next = newLine + '\n' + next;
      }
    }
  }

  if (patch.intentionalAliasing !== undefined) {
    const on = Boolean(patch.intentionalAliasing);
    const iaRe = /^\s*declare\s+zd2_intentional_aliasing\s+"[^"]*"\s*;\s*\n?/m;
    if (!on) {
      next = next.replace(iaRe, '');
    } else if (iaRe.test(next)) {
      next = next.replace(iaRe, 'declare zd2_intentional_aliasing "true";\n');
    } else {
      const allDeclRe = /^\s*declare\s+[A-Za-z0-9_]+\s+"[^"]*"\s*;\s*$/gm;
      let lastEnd = -1;
      let match;
      while ((match = allDeclRe.exec(next)) !== null) {
        lastEnd = match.index + match[0].length;
      }
      const newLine = 'declare zd2_intentional_aliasing "true";';
      if (lastEnd >= 0) {
        next = next.slice(0, lastEnd) + '\n' + newLine + next.slice(lastEnd);
      } else {
        next = newLine + '\n' + next;
      }
    }
  }

  return next;
}

export function createProjectStore(initial = {}) {
  const effects = signal(Array.isArray(initial.effects) ? [...initial.effects] : []);
  const templates = signal(Array.isArray(initial.templates) ? [...initial.templates] : []);
  const samples = signal(Array.isArray(initial.samples) ? [...initial.samples] : []);

  const initCode = initial.dspCode ?? DEFAULT_DSP;
  const initDecl = parseDspDeclares(initCode);

  const slug = signal(initial.slug ?? '');
  const dspCode = signal(initCode);
  const name = signal(initial.name ?? initDecl.name ?? 'RoomVerb');
  const filename = signal(initial.filename ?? initDecl.filename ?? 'XXRMVERB');
  const id = signal(initial.id ?? initDecl.id ?? '07001995');
  const version = signal(initial.version ?? initDecl.version ?? '1.00');
  const display = signal(initial.display ?? initDecl.display ?? 'ROOM VRB');
  const badge = signal(initial.badge ?? initDecl.badge ?? 'RV');
  const description = signal(
    initial.description ??
      initDecl.description ??
      '9-knob stereo Schroeder room reverb with pre-delay, size, damping, width, and level.'
  );
  const intentionalAliasing = signal(
    Boolean(initial.intentionalAliasing ?? initDecl.intentionalAliasing ?? false)
  );
  const dirty = signal(Boolean(initial.dirty ?? false));
  const badgeOverride = signal(initial.badgeOverride ?? null);
  const diagnostic = signal(initial.diagnostic ?? null);

  function syncSignalsFromDsp(code) {
    const d = parseDspDeclares(code);
    if (d.name !== undefined) name.value = d.name;
    if (d.filename !== undefined) filename.value = d.filename;
    if (d.id !== undefined) id.value = d.id.replace(/^0x/i, '');
    if (d.version !== undefined) version.value = d.version;
    if (d.display !== undefined) display.value = d.display;
    if (d.badge !== undefined) badge.value = d.badge;
    if (d.description !== undefined) description.value = d.description;
    intentionalAliasing.value = Boolean(d.intentionalAliasing);
  }

  const dspBodyHash = computed(() => computeDspBodyHash(dspCode.value));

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
    const out = {
      name: name.value.trim() || 'MyGain',
      filename: filename.value.trim() || 'XXMYGAIN',
      id: fxIdVal,
      author: 'waveformer',
      version: version.value.trim() || '1.00',
      description: description.value.trim() || '',
    };
    const disp = display.value.trim();
    const bdg = badge.value.trim();
    if (disp) out.display = disp;
    if (bdg) out.badge = bdg;
    return out;
  });

  const draftPersistPayload = computed(() => ({
    slug: slug.value,
    dsp: dspCode.value,
    name: name.value,
    filename: filename.value,
    id: id.value,
    version: version.value,
    display: display.value,
    badge: badge.value,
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
    display: readonly(display),
    badge: readonly(badge),
    description: readonly(description),
    intentionalAliasing: readonly(intentionalAliasing),
    dirty: readonly(dirty),
    badgeOverride: readonly(badgeOverride),
    diagnostic: readonly(diagnostic),
    dspBodyHash,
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
        let code = typeof raw.dsp === 'string' && raw.dsp.trim() ? raw.dsp : DEFAULT_DSP;
        // Auto-upgrade legacy unscaled RoomVerb starter drafts saved in localStorage
        const isLegacyRoomVerb =
          !s &&
          /declare\s+name\s+"RoomVerb"\s*;/.test(code) &&
          (code.includes('comb(1116)') || code.includes('0.06 + damp * 0.80'));
        if (isLegacyRoomVerb) {
          code = DEFAULT_DSP;
        }
        dspCode.value = code;
        syncSignalsFromDsp(code);
        if (!isLegacyRoomVerb) {
          if (raw.name) name.value = raw.name;
          if (raw.filename) filename.value = raw.filename;
          if (raw.id) id.value = raw.id;
          if (raw.version) version.value = raw.version;
          if (raw.display) display.value = raw.display;
          if (raw.badge) badge.value = raw.badge;
          if (typeof raw.desc === 'string') description.value = raw.desc;
        }
        dirty.value = false;
        badgeOverride.value = isLegacyRoomVerb
          ? 'Template: Room Reverb'
          : s
          ? `${s} (restored)`
          : 'Draft (restored)';
      });
    },

    updateField(patch) {
      if (!patch || typeof patch !== 'object') return;
      batch(() => {
        if (patch.slug !== undefined) slug.value = String(patch.slug);

        let curCode = patch.dspCode !== undefined ? String(patch.dspCode) : dspCode.peek();
        if (patch.dspCode !== undefined) {
          syncSignalsFromDsp(curCode);
        }

        const metaPatch = {};
        if (patch.name !== undefined) {
          name.value = String(patch.name);
          metaPatch.name = name.value;
        }
        if (patch.filename !== undefined) {
          filename.value = String(patch.filename);
          metaPatch.filename = filename.value;
        }
        if (patch.id !== undefined) {
          id.value = String(patch.id).replace(/^0x/i, '');
          metaPatch.id = id.value;
        }
        if (patch.version !== undefined) {
          version.value = String(patch.version);
          metaPatch.version = version.value;
        }
        if (patch.display !== undefined) {
          display.value = String(patch.display);
          metaPatch.display = display.value;
        }
        if (patch.badge !== undefined) {
          badge.value = String(patch.badge);
          metaPatch.badge = badge.value;
        }
        if (patch.description !== undefined) {
          description.value = String(patch.description);
          metaPatch.description = description.value;
        }
        if (patch.intentionalAliasing !== undefined) {
          intentionalAliasing.value = Boolean(patch.intentionalAliasing);
          metaPatch.intentionalAliasing = intentionalAliasing.value;
        }

        if (Object.keys(metaPatch).length > 0) {
          curCode = patchDspDeclares(curCode, metaPatch);
        }
        if (curCode !== dspCode.peek()) {
          dspCode.value = curCode;
        }

        dirty.value = true;
        badgeOverride.value = null;
      });
    },

    assignNextId(hexId) {
      const clean = String(hexId ?? '').replace(/^0x/i, '');
      batch(() => {
        id.value = clean;
        dspCode.value = patchDspDeclares(dspCode.peek(), { id: clean });
      });
    },

    applyLoadedEffect(data) {
      if (!data) return;
      const m = data.manifest || {};
      const nextSlug = data.slug || '';
      const rawCode = data.dsp_code || '';
      batch(() => {
        slug.value = nextSlug;
        dspCode.value = rawCode;
        syncSignalsFromDsp(rawCode);
        if (m.name) name.value = m.name;
        else if (!parseDspDeclares(rawCode).name) name.value = nextSlug;
        if (m.filename) filename.value = m.filename;
        else if (!parseDspDeclares(rawCode).filename) filename.value = `XX${nextSlug.toUpperCase().slice(0, 6)}`;
        if (m.id) id.value = String(m.id).replace(/^0x/i, '');
        if (m.version) version.value = m.version;
        if (m.display) display.value = m.display;
        if (m.badge) badge.value = m.badge;
        if (m.description !== undefined) description.value = m.description || '';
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
        syncSignalsFromDsp(tpl.dsp_code);
        const decl = parseDspDeclares(tpl.dsp_code);
        if (!decl.name) name.value = tpl.name.replace(/\s+/g, '').slice(0, 12);
        if (!decl.filename) filename.value = tpl.filename;
        if (!decl.description) description.value = tpl.description;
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
