/**
 * Auditioner Effect Catalog & Search/Category Filter Store (`createCatalogStore`).
 * Exposes read-only signals, memoized `categories`/`filteredEffects`/`samples` computeds,
 * and explicit action methods.
 */

import { batch, computed, readonly, signal } from '../core/signals.js';

export function createCatalogStore(initial = {}) {
  const bootError = signal(initial.bootError ?? null);
  const data = signal(initial.data ?? null);
  const effectsBySlug = signal(initial.effectsBySlug ?? {});
  const selectedCategory = signal(initial.selectedCategory ?? 'All');
  const searchQuery = signal(String(initial.searchQuery ?? ''));

  const samples = computed(() => data.value?.samples || []);

  const categories = computed(() => {
    const effects = data.value?.effects || [];
    return ['All', ...new Set(effects.map((e) => e.category))];
  });

  const filteredEffects = computed(() => {
    const effects = data.value?.effects || [];
    const cat = selectedCategory.value;
    const q = searchQuery.value.trim().toLowerCase();
    return effects.filter((fx) => {
      if (cat !== 'All' && fx.category !== cat) return false;
      if (!q) return true;
      return (
        fx.name.toLowerCase().includes(q) ||
        fx.display.toLowerCase().includes(q) ||
        fx.slug.toLowerCase().includes(q) ||
        fx.description.toLowerCase().includes(q) ||
        (fx.credits && fx.credits.toLowerCase().includes(q)) ||
        (fx.zd2 && fx.zd2.toLowerCase().includes(q))
      );
    });
  });

  return {
    bootError: readonly(bootError),
    data: readonly(data),
    effectsBySlug: readonly(effectsBySlug),
    selectedCategory: readonly(selectedCategory),
    searchQuery: readonly(searchQuery),
    samples,
    categories,
    filteredEffects,

    // ---- Action Methods ----
    setBootError(msg) {
      bootError.value = String(msg || 'Failed to load catalog');
    },

    hydrate(catalogData) {
      const bySlug = {};
      for (const fx of catalogData?.effects || []) {
        bySlug[fx.slug] = fx;
      }
      batch(() => {
        bootError.value = null;
        data.value = catalogData;
        effectsBySlug.value = bySlug;
      });
    },

    setCategory(cat) {
      selectedCategory.value = String(cat || 'All');
    },

    setSearchQuery(query) {
      searchQuery.value = String(query ?? '');
    },
  };
}
