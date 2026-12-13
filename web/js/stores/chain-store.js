/**
 * Auditioner Pedalboard Signal Chain & Saved Chains Store (`createChainStore`):
 *
 * Uses per-slot reactive signals (`slotSignals`: `[slotSig0, slotSig1, ...]`) so turning a knob
 * or toggling a footswitch on one stompbox updates ONLY that slot's signal and re-renders ONLY
 * that pedal card without touching sibling cards, the sidebar, or the topbar.
 */

import { clamp } from '../core/fp.js';
import { ZD2_DSP_BUDGET, isSlotMomentary } from '../core/dsp-params.js';
import { MAX_CHAIN_SLOTS, PRESETS, PRESET_OPTIONS } from '../core/constants.js';
import { SIGNAL_BRAND, batch, computed, signal, readonly } from '../core/signals.js';

export function buildSlotObject(id, fx, paramOverrides = null, bypassedOverride = null) {
  const values = {};
  for (const p of fx.params) {
    let val = p.default;
    if (paramOverrides && Object.prototype.hasOwnProperty.call(paramOverrides, p.name)) {
      const ov = Number(paramOverrides[p.name]);
      if (Number.isFinite(ov)) {
        val = clamp(p.min, p.max, Math.round(ov));
      }
    }
    values[p.index] = val;
  }
  const bypassed =
    typeof bypassedOverride === 'boolean'
      ? bypassedOverride
      : isSlotMomentary(fx, values);
  return Object.freeze({
    id,
    slug: fx.slug,
    effect: fx,
    values: Object.freeze(values),
    bypassed,
  });
}

function createSlotEntry(slotObj) {
  const raw = signal(slotObj);
  const view = Object.freeze({
    [SIGNAL_BRAND]: true,
    id: slotObj.id,
    get value() {
      return raw.value;
    },
    peek() {
      return raw.peek();
    },
    subscribe(fn) {
      return raw.subscribe(fn);
    },
  });
  return { raw, view };
}

export function createChainStore(catalogStore, initial = {}) {
  let nextSlotId = initial.nextSlotId ?? 1;
  // Map slotId -> { raw, view }
  const slotMap = new Map();
  const slotSignals = signal([]); // Array of read-only per-slot signal views
  const expandedSlotId = signal(initial.expandedSlotId ?? null);
  const savedChains = signal(Array.isArray(initial.savedChains) ? [...initial.savedChains] : []);
  const activeSavedChainName = signal(initial.activeSavedChainName ?? null);
  const activePresetId = signal(initial.activePresetId ?? null);
  const chainDirty = signal(Boolean(initial.chainDirty ?? false));
  const saveToastActive = signal(Boolean(initial.saveToastActive ?? false));
  const mobileAddedSlug = signal(initial.mobileAddedSlug ?? null);

  function buildEntries(bySlug, entries) {
    const built = [];
    for (const entry of entries) {
      if (built.length >= MAX_CHAIN_SLOTS) break;
      const slug = typeof entry === 'string' ? entry : entry?.slug;
      const fx = slug ? bySlug[slug] : null;
      if (!fx) continue;
      const params = typeof entry === 'string' ? null : entry.params || null;
      const bypassed =
        typeof entry === 'object' && typeof entry.bypassed === 'boolean'
          ? entry.bypassed
          : null;
      const obj = buildSlotObject(nextSlotId++, fx, params, bypassed);
      built.push(createSlotEntry(obj));
    }
    return built;
  }

  function replaceAllEntries(
    entries,
    { nextActiveSavedName = undefined, nextActivePresetId = undefined, dirty = false } = {}
  ) {
    slotMap.clear();
    for (const e of entries) {
      slotMap.set(e.view.id, e);
    }
    batch(() => {
      slotSignals.value = entries.map((e) => e.view);
      expandedSlotId.value = entries[0]?.view.id ?? null;
      if (nextActiveSavedName !== undefined) {
        activeSavedChainName.value = nextActiveSavedName;
      }
      if (nextActivePresetId !== undefined) {
        activePresetId.value = nextActivePresetId;
      }
      chainDirty.value = Boolean(dirty);
    });
  }

  // Convenience computed snapshot array `[{ id, slug, effect, values, bypassed }, ...]`
  const slots = computed(() => slotSignals.value.map((s) => s.value));

  const chainSummary = computed(() => {
    const list = slots.value;
    if (list.length === 0) return 'IN → (bypass) → OUT';
    return `IN → ${list.map((slot) => slot.effect.display).join(' → ')} → OUT`;
  });

  const chainBudget = computed(() => {
    const list = slots.value;
    let rawDspload = 0;
    for (const slot of list) {
      const v = Number(slot.effect?.dspload);
      if (Number.isFinite(v) && v > 0) rawDspload += v;
    }
    const pct = (rawDspload / ZD2_DSP_BUDGET) * 100;
    const status = pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok';
    return {
      slotCount: list.length,
      maxSlots: MAX_CHAIN_SLOTS,
      rawDspload,
      pct,
      status,
      text: `${list.length}/${MAX_CHAIN_SLOTS} slots · ${pct.toFixed(0)}% DSP`,
    };
  });

  const activeChainIdentity = computed(() => {
    const savedName = activeSavedChainName.value;
    const dirty = chainDirty.value;
    if (savedName) {
      return {
        kind: 'saved',
        name: savedName,
        dirty,
        selectValue: `saved:${savedName}`,
        label: `${savedName}${dirty ? ' *' : ''}`,
      };
    }
    const presetId = activePresetId.value;
    if (presetId) {
      const opt = PRESET_OPTIONS.find((p) => p.id === presetId);
      const shortName = opt ? opt.label.split(' (')[0] : presetId;
      return {
        kind: 'preset',
        name: shortName,
        dirty,
        selectValue: presetId,
        label: `${shortName}${dirty ? ' *' : ''}`,
      };
    }
    return {
      kind: 'custom',
      name: slots.value.length > 0 ? 'Custom Chain' : 'Empty',
      dirty: false,
      selectValue: '',
      label: slots.value.length > 0 ? 'Custom Chain' : 'Empty',
    };
  });

  const savedChainOptions = computed(() => {
    const bySlug = catalogStore.effectsBySlug.value;
    return savedChains.value
      .filter((ch) => ch && typeof ch.name === 'string' && Array.isArray(ch.slots))
      .map((ch) => {
        const summary = ch.slots
          .map((sl) => bySlug[sl.slug]?.display || sl.slug)
          .join(' → ');
        return {
          name: ch.name,
          value: `saved:${ch.name}`,
          label: `${ch.name} (${summary})`,
        };
      });
  });

  return {
    slotSignals: readonly(slotSignals),
    slots,
    expandedSlotId: readonly(expandedSlotId),
    savedChains: readonly(savedChains),
    activeSavedChainName: readonly(activeSavedChainName),
    activePresetId: readonly(activePresetId),
    chainDirty: readonly(chainDirty),
    saveToastActive: readonly(saveToastActive),
    mobileAddedSlug: readonly(mobileAddedSlug),
    chainSummary,
    chainBudget,
    activeChainIdentity,
    savedChainOptions,

    // ---- Action Methods ----
    hydrateFromCatalog(catalogData, initialSavedChains = null) {
      const bySlug = catalogStore.effectsBySlug.peek();
      batch(() => {
        if (Array.isArray(initialSavedChains)) {
          savedChains.value = initialSavedChains;
        }
        if (
          bySlug.datdesk &&
          bySlug.busglue &&
          bySlug.luxtape &&
          bySlug.peaklim &&
          PRESETS.mastering_bus
        ) {
          replaceAllEntries(buildEntries(bySlug, PRESETS.mastering_bus), {
            nextActiveSavedName: null,
            nextActivePresetId: 'mastering_bus',
            dirty: false,
          });
          return;
        }
        if (bySlug.dreamvb && PRESETS.detroit_mv2_lux) {
          replaceAllEntries(buildEntries(bySlug, PRESETS.detroit_mv2_lux), {
            nextActiveSavedName: null,
            nextActivePresetId: 'detroit_mv2_lux',
            dirty: false,
          });
          return;
        }
        const starter = bySlug.playvrb ? 'playvrb' : catalogData?.effects?.[0]?.slug;
        if (starter && bySlug[starter]) {
          replaceAllEntries(buildEntries(bySlug, [starter]), {
            nextActiveSavedName: null,
            nextActivePresetId: null,
            dirty: false,
          });
        }
      });
    },

    addEffectSlot(opts) {
      const slug = typeof opts === 'string' ? opts : opts?.slug;
      const replaceAll = Boolean(opts?.replaceAll);
      const insertIndex = opts?.insertIndex;
      const paramOverrides = opts?.params || null;
      const bypassedOverride = typeof opts?.bypassed === 'boolean' ? opts.bypassed : null;

      const fx = catalogStore.effectsBySlug.peek()[slug];
      if (!fx) return false;

      const currentViews = replaceAll ? [] : slotSignals.peek();
      if (currentViews.length >= MAX_CHAIN_SLOTS) return false;

      const entry = createSlotEntry(
        buildSlotObject(nextSlotId++, fx, paramOverrides, bypassedOverride)
      );
      if (replaceAll) {
        slotMap.clear();
      }
      slotMap.set(entry.view.id, entry);

      const idx =
        typeof insertIndex === 'number' && insertIndex >= 0 && insertIndex <= currentViews.length
          ? insertIndex
          : currentViews.length;
      const nextViews = [
        ...currentViews.slice(0, idx),
        entry.view,
        ...currentViews.slice(idx),
      ];

      batch(() => {
        slotSignals.value = nextViews;
        expandedSlotId.value = entry.view.id;
        if (replaceAll) {
          activeSavedChainName.value = null;
          activePresetId.value = null;
          chainDirty.value = false;
        } else {
          chainDirty.value = true;
        }
      });
      return true;
    },

    removeSlot(slotId) {
      if (!slotMap.has(slotId)) return;
      slotMap.delete(slotId);
      const nextViews = slotSignals.peek().filter((s) => s.id !== slotId);
      batch(() => {
        slotSignals.value = nextViews;
        if (expandedSlotId.peek() === slotId) {
          expandedSlotId.value = nextViews[0]?.id ?? null;
        }
        chainDirty.value = nextViews.length > 0;
        if (nextViews.length === 0) {
          activeSavedChainName.value = null;
          activePresetId.value = null;
        }
      });
    },

    moveSlotDelta(slotId, delta) {
      const cur = slotSignals.peek();
      const idx = cur.findIndex((s) => s.id === slotId);
      if (idx < 0) return;
      const target = idx + delta;
      if (target < 0 || target >= cur.length) return;
      const copy = [...cur];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      batch(() => {
        slotSignals.value = copy;
        chainDirty.value = true;
      });
    },

    moveSlotToIndex(slotId, insertIndex) {
      const cur = slotSignals.peek();
      const fromIdx = cur.findIndex((s) => s.id === slotId);
      if (fromIdx < 0) return;
      let toIdx = clamp(0, cur.length, insertIndex);
      if (toIdx > fromIdx) toIdx--;
      if (toIdx === fromIdx) return;
      const copy = [...cur];
      const [item] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, item);
      batch(() => {
        slotSignals.value = copy;
        chainDirty.value = true;
      });
    },

    toggleExpandSlot(slotId) {
      expandedSlotId.value = expandedSlotId.peek() === slotId ? null : slotId;
    },

    setSlotParam(slotId, paramIndex, value) {
      const entry = slotMap.get(slotId);
      if (!entry) return;
      const slot = entry.raw.peek();
      const param = slot.effect.params.find((pr) => pr.index === paramIndex);
      if (!param) return;
      const clamped = clamp(param.min, param.max, Math.round(value));
      if (slot.values[paramIndex] === clamped) return;

      const nextValues = Object.freeze({ ...slot.values, [paramIndex]: clamped });
      let bypassed = slot.bypassed;
      if (param.footswitchToggle && isSlotMomentary(slot.effect, nextValues)) {
        bypassed = true;
      }
      batch(() => {
        entry.raw.value = Object.freeze({ ...slot, values: nextValues, bypassed });
        chainDirty.value = true;
      });
    },

    setSlotBypass(slotId, bypassed) {
      const entry = slotMap.get(slotId);
      if (!entry) return;
      const slot = entry.raw.peek();
      const nextBypass = Boolean(bypassed);
      if (slot.bypassed === nextBypass) return;
      batch(() => {
        entry.raw.value = Object.freeze({ ...slot, bypassed: nextBypass });
        chainDirty.value = true;
      });
    },

    resetSlotParams(slotId) {
      const entry = slotMap.get(slotId);
      if (!entry) return;
      const slot = entry.raw.peek();
      const values = {};
      for (const param of slot.effect.params) {
        values[param.index] = param.default;
      }
      const frozenValues = Object.freeze(values);
      const bypassed = isSlotMomentary(slot.effect, frozenValues) ? true : slot.bypassed;
      batch(() => {
        entry.raw.value = Object.freeze({ ...slot, values: frozenValues, bypassed });
        chainDirty.value = true;
      });
    },

    clearChain() {
      if (slotSignals.peek().length === 0 && !activeSavedChainName.peek() && !activePresetId.peek()) return;
      slotMap.clear();
      batch(() => {
        slotSignals.value = [];
        expandedSlotId.value = null;
        activeSavedChainName.value = null;
        activePresetId.value = null;
        chainDirty.value = false;
      });
    },

    loadPreset(presetId) {
      const entries = PRESETS[presetId];
      if (!entries) return;
      const bySlug = catalogStore.effectsBySlug.peek();
      replaceAllEntries(buildEntries(bySlug, entries), {
        nextActiveSavedName: null,
        nextActivePresetId: presetId,
        dirty: false,
      });
    },

    loadSavedChain(name) {
      const found = savedChains.peek().find((c) => c && c.name === name);
      if (!found || !Array.isArray(found.slots)) return;
      const bySlug = catalogStore.effectsBySlug.peek();
      replaceAllEntries(buildEntries(bySlug, found.slots), {
        nextActiveSavedName: found.name,
        nextActivePresetId: null,
        dirty: false,
      });
    },

    commitSavedChains(nextSavedChains, nextActiveName = undefined) {
      batch(() => {
        savedChains.value = nextSavedChains;
        if (nextActiveName !== undefined) {
          activeSavedChainName.value = nextActiveName;
          if (nextActiveName) {
            activePresetId.value = null;
            chainDirty.value = false;
          }
        }
      });
    },

    setSaveToast(active) {
      saveToastActive.value = Boolean(active);
    },

    setMobileAddedSlug(slug) {
      mobileAddedSlug.value = slug;
    },
  };
}
