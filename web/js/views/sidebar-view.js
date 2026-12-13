/**
 * Fine-Grained Signals + `lit-html` view for the Left Sidebar ZD2 Effect Catalog.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { repeat } from '../../vendor/lit-html/directives/repeat.js';
import { formatDsploadShort } from '../core/dsp-params.js';
import { syncValue } from './paint-directive.js';
import { watch } from './signal-directives.js';

export const sidebarView = ({ stores, actions }) => {
  const { catalog, chain, ui } = stores;

  return watch(() => {
    const sidebarOpen = ui.sidebarOpen.value;
    const selectedCategory = catalog.selectedCategory.value;
    const searchQuery = catalog.searchQuery.value;
    const categories = catalog.categories.value;
    const filteredEffects = catalog.filteredEffects.value;
    const dragPayload = ui.dragPayload.value;
    const mobileAddedSlug = chain.mobileAddedSlug.value;

    return html`
      <div
        id="sidebarBackdrop"
        class="sidebar-backdrop${sidebarOpen ? ' visible' : ''}"
        aria-hidden="true"
        @click=${() => ui.setSidebarOpen(false)}
      ></div>

      <aside id="sidebar" class="sidebar${sidebarOpen ? ' open' : ''}">
        <div class="sidebar-head">
          <div class="sidebar-head-row">
            <h2>Effects Library (<span id="effectCount">${filteredEffects.length}</span>)</h2>
            <button
              id="closeSidebarBtn"
              type="button"
              class="icon-btn mobile-only"
              aria-label="Close effects catalog"
              @click=${() => ui.setSidebarOpen(false)}
            >×</button>
          </div>

          <input
            id="searchInput"
            type="search"
            class="search-input"
            placeholder="Search effects..."
            ${syncValue(searchQuery)}
            @input=${(e) => catalog.setSearchQuery(e.target.value)}
          />

          <div id="categoryPills" class="category-pills">
            ${categories.map((cat) => html`
              <button
                type="button"
                class="cat-pill${cat === selectedCategory ? ' active' : ''}"
                @click=${() => catalog.setCategory(cat)}
              >${cat}</button>
            `)}
          </div>
        </div>

        <div id="effectList" class="effect-list">
          ${repeat(
            filteredEffects,
            (fx) => fx.slug,
            (fx) => {
              const creditTip = fx.credits ? `\nCredits: ${fx.credits}` : '';
              const tip = `${fx.description}${creditTip}\n\nTip: Drag onto the pedalboard to insert into the chain.`;
              const isDragging = dragPayload?.kind === 'new' && dragPayload?.slug === fx.slug;
              const addedFlash = mobileAddedSlug === fx.slug;

              return html`
                <div
                  class="effect-item${isDragging ? ' dragging' : ''}"
                  title=${tip}
                  draggable="true"
                  @dragstart=${(e) => {
                    ui.setDragPayload({ kind: 'new', slug: fx.slug });
                    if (e.dataTransfer) {
                      e.dataTransfer.effectAllowed = 'copy';
                      e.dataTransfer.setData('application/x-stomphacks-effect', fx.slug);
                    }
                  }}
                  @dragend=${() => ui.setDragPayload(null)}
                >
                  <span class="drag-grip">⋮⋮</span>
                  <div class="effect-icon">
                    ${fx.iconUrl
                      ? html`<img src=${fx.iconUrl} alt=${fx.badge} draggable="false" />`
                      : fx.badge}
                  </div>
                  <div class="effect-meta">
                    <div class="effect-title">${fx.name}</div>
                    <div class="effect-sub">
                      <span>${fx.zd2 || `${fx.filename}.ZD2`}</span>
                      <span>${fx.params.length}p</span>
                      <span>${formatDsploadShort(fx.dspload)}</span>
                    </div>
                    <div class="effect-desc mobile-only">${fx.description}</div>
                  </div>
                  <div class="effect-actions">
                    <button
                      type="button"
                      class="btn btn-sm btn-primary"
                      title="Audition this effect alone"
                      @click=${() => actions.addEffect({ slug: fx.slug, replaceAll: true })}
                    >Load</button>
                    <button
                      type="button"
                      class="btn btn-sm btn-ghost"
                      title="Append to signal chain"
                      @click=${() => actions.addEffect({ slug: fx.slug, replaceAll: false })}
                    >${addedFlash ? 'Added ✓' : '+ Chain'}</button>
                  </div>
                </div>
              `;
            }
          )}
        </div>
      </aside>
    `;
  });
};
