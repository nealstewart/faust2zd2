/**
 * Auditioner Root Store Graph, Reactive AudioWorklet Delta Sync, and Action Controller
 * (`createAuditionerStores`, `bindAuditionerEffects`, `createAuditionerActions`).
 */

import { MAX_CHAIN_SLOTS, SAVED_CHAINS_KEY } from '../core/constants.js';
import { paramToCoeff } from '../core/dsp-params.js';
import { batch, effect, effectScope } from '../core/signals.js';
import {
  bindBenchAudioEffects,
  createBenchActions,
  createBenchStores,
} from './bench-stores.js';
import { createCatalogStore } from './catalog-store.js';
import { createChainStore } from './chain-store.js';
import { createAuditionerUiStore } from './auditioner-ui-store.js';

function readSavedChainsFromStorage(storage) {
  try {
    const raw = storage?.getItem(SAVED_CHAINS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeSavedChainsToStorage(storage, chains, alertFn) {
  try {
    storage?.setItem(SAVED_CHAINS_KEY, JSON.stringify(chains));
    return true;
  } catch (err) {
    alertFn(`Could not save chain to browser storage: ${err?.message || err}`);
    return false;
  }
}

export function createAuditionerStores(initial = {}) {
  const scope = effectScope();
  const bench = createBenchStores(initial);
  const catalog = createCatalogStore(initial.catalog);
  const chain = createChainStore(catalog, initial.chain);
  const ui = createAuditionerUiStore(initial.ui);

  return {
    ...bench,
    catalog,
    chain,
    ui,
    scope,
    dispose: () => scope.dispose(),
    hydrateCatalog(catalogData, savedChains = []) {
      batch(() => {
        catalog.hydrate(catalogData);
        bench.sources.sample.hydrateDefaultUrl(catalogData?.samples);
        chain.hydrateFromCatalog(catalogData, savedChains);
      });
    },
  };
}

/**
 * Registers reactive `effect()`s for Auditioner:
 *  - Shared bench master/mix-bus/loop sync (`bindBenchAudioEffects`)
 *  - `document.body.classList.toggle('drawer-open')` on `ui.sidebarOpen`
 *  - Minimal per-slot `AudioWorklet` delta sync (`addSlot`, `removeSlot`, `reorderSlots`,
 *    `postSlotBypass`, `postSlotParam`, `postSlotBpm`)
 */
export function bindAuditionerEffects(stores, audio) {
  return stores.scope.run(() => {
    bindBenchAudioEffects(stores, audio);

    let firstDrawer = true;
    effect(() => {
      const open = stores.ui.sidebarOpen.value;
      if (firstDrawer) {
        firstDrawer = false;
        return;
      }
      if (typeof document !== 'undefined') {
        document.body?.classList.toggle('drawer-open', open);
      }
    });

    let prevItems = stores.chain.slots.peek();
    let prevBpm = stores.tempo.bpm.peek();
    let firstChain = true;

    effect(() => {
      const items = stores.chain.slots.value;
      const bpm = stores.tempo.bpm.value;

      if (firstChain) {
        firstChain = false;
        prevItems = items;
        prevBpm = bpm;
        return;
      }

      const oldItems = prevItems;
      const oldBpm = prevBpm;
      prevItems = items;
      prevBpm = bpm;

      if (!audio.isReady()) return;

      const chainChanged = items !== oldItems;
      const bpmChanged = bpm !== oldBpm;
      if (!chainChanged && !bpmChanged) return;

      if (items.length === 0) {
        if (oldItems.length > 0) audio.clearSlots();
        return;
      }

      const prevById = new Map(oldItems.map((sl) => [sl.id, sl]));
      const nextIds = new Set(items.map((sl) => sl.id));

      for (const oldSlot of oldItems) {
        if (!nextIds.has(oldSlot.id)) {
          audio.removeSlot(oldSlot.id);
        }
      }

      const prevSurviving = oldItems.filter((sl) => nextIds.has(sl.id)).map((sl) => sl.id);
      const nextSurviving = items.filter((sl) => prevById.has(sl.id)).map((sl) => sl.id);
      if (
        prevSurviving.length === nextSurviving.length &&
        prevSurviving.some((id, i) => id !== nextSurviving[i])
      ) {
        audio.reorderSlots(items.map((sl) => sl.id));
      }

      for (let idx = 0; idx < items.length; idx++) {
        const slot = items[idx];
        const prevSlot = prevById.get(slot.id);
        if (!prevSlot) {
          audio.addSlot(slot, idx, bpm);
          continue;
        }

        if (slot.bypassed !== prevSlot.bypassed) {
          audio.postSlotBypass(slot.id, slot.bypassed);
        }

        if (slot.values !== prevSlot.values) {
          for (const p of slot.effect.params) {
            if (slot.values[p.index] !== prevSlot.values[p.index]) {
              audio.postSlotParam(slot.id, p.slot, paramToCoeff(p, slot.values[p.index]));
            }
          }
        }

        if (bpmChanged) {
          audio.postSlotBpm(slot.id, bpm);
        }
      }
    });
  });
}

export function createAuditionerActions({ stores, audio }, deps = {}) {
  const {
    fetchFn = (...args) => fetch(...args),
    storage = typeof window !== 'undefined' ? window.localStorage : null,
    promptFn = (msg, def) => window.prompt(msg, def),
    confirmFn = (msg) => window.confirm(msg),
    alertFn = (msg) => window.alert(msg),
    isMobileViewport = () => typeof window !== 'undefined' && window.innerWidth <= 860,
  } = deps;

  const benchActions = createBenchActions({ bench: stores, audio }, deps);
  const { catalog, chain, ui } = stores;

  return {
    ...benchActions,

    async boot() {
      try {
        const res = await fetchFn('dist/effects.json');
        if (!res.ok) {
          catalog.setBootError('Failed to load dist/effects.json');
          return;
        }
        const catalogData = await res.json();
        const savedChains = readSavedChainsFromStorage(storage);
        stores.hydrateCatalog(catalogData, savedChains);
      } catch (err) {
        catalog.setBootError(`Failed to load dist/effects.json (${err?.message || err})`);
      }
    },

    addEffect(opts) {
      const slug = typeof opts === 'string' ? opts : opts?.slug;
      const replaceAll = Boolean(opts?.replaceAll);
      if (!replaceAll && chain.slotSignals.peek().length >= MAX_CHAIN_SLOTS) {
        alertFn(`Maximum ${MAX_CHAIN_SLOTS} effects in the chain.`);
        return;
      }
      const added = chain.addEffectSlot(opts);
      if (added && isMobileViewport()) {
        if (replaceAll) {
          ui.setSidebarOpen(false);
        } else {
          chain.setMobileAddedSlug(slug);
          setTimeout(() => {
            if (chain.mobileAddedSlug.peek() === slug) {
              chain.setMobileAddedSlug(null);
            }
          }, 700);
        }
      }
    },

    saveChain() {
      const items = chain.slots.peek();
      if (items.length === 0) {
        alertFn('Add at least one effect to the chain before saving.');
        return;
      }
      const defaultName =
        chain.activeSavedChainName.peek() ||
        items.map((sl) => sl.effect.display || sl.slug).join(' → ');
      const input = promptFn('Save signal chain as:', defaultName);
      if (input === null || input === undefined) return;
      const name = String(input).trim();
      if (!name) return;

      const slotsPayload = items.map((sl) => {
        const params = {};
        for (const pr of sl.effect.params) {
          const val = sl.values[pr.index];
          if (val !== undefined) params[pr.name] = val;
        }
        return {
          slug: sl.slug,
          bypassed: Boolean(sl.bypassed),
          params,
        };
      });

      const nextSaved = [
        { name, savedAt: Date.now(), slots: slotsPayload },
        ...chain.savedChains.peek().filter((c) => c && c.name !== name),
      ];
      if (!writeSavedChainsToStorage(storage, nextSaved, alertFn)) return;

      chain.commitSavedChains(nextSaved, name);
      chain.setSaveToast(true);
      setTimeout(() => chain.setSaveToast(false), 1200);
    },

    deleteActiveSavedChain() {
      const activeName = chain.activeSavedChainName.peek();
      if (!activeName) return;
      if (!confirmFn(`Delete saved chain "${activeName}"?`)) return;
      const nextSaved = chain.savedChains.peek().filter((c) => c && c.name !== activeName);
      writeSavedChainsToStorage(storage, nextSaved, alertFn);
      chain.commitSavedChains(nextSaved, null);
    },
  };
}
