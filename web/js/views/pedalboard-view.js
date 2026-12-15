/**
 * Fine-Grained Signals + `lit-html` view for the Main Stage Toolbar, Signal Chain Presets/Saved Chains,
 * Draggable Stompbox Pedalboard Cards, Rotary Knobs / Selectors, and Momentary/Latch Footswitches.
 *
 * Each pedal card subscribes exclusively to its own per-slot signal (`slotSig.value`), so turning
 * a knob or toggling a footswitch on one card never re-renders sibling cards or the toolbar.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { repeat } from '../../vendor/lit-html/directives/repeat.js';
import { PRESET_OPTIONS } from '../core/constants.js';
import { formatDspload, isSlotMomentary } from '../core/dsp-params.js';
import { pedalKnobView } from './knob-view.js';
import { watch } from './signal-directives.js';

function getDropInsertIndex(boardEl, clientX) {
  const cards = Array.from(boardEl.querySelectorAll('.pedal-card'));
  for (let i = 0; i < cards.length; i++) {
    const rect = cards[i].getBoundingClientRect();
    if (clientX < rect.left + rect.width / 2) return i;
  }
  return cards.length;
}

const selectorControlView = (slot, param, chain) => {
  const cur = slot.values[param.index];
  return html`
    <div class="param-cell wide" title=${param.explanation || param.name}>
      <div class="param-label">${param.name}</div>
      <div class="seg-group">
        ${param.values.map((vLabel, idx) => html`
          <button
            type="button"
            class="seg-btn${idx === cur ? ' active' : ''}"
            @click=${() => chain.setSlotParam(slot.id, param.index, idx)}
          >${vLabel}</button>
        `)}
      </div>
    </div>
  `;
};

const pedalCardView = (slotSig, idx, totalSlots, stores) =>
  watch(() => {
    const { chain, tempo, ui } = stores;
    const slot = slotSig.value;
    const fx = slot.effect;
    const isExpanded = chain.expandedSlotId.value === slot.id;
    const momentary = isSlotMomentary(fx, slot.values);
    const modeTag = momentary ? 'HOLD (UNLATCH)' : slot.bypassed ? 'BYPASSED' : 'ENGAGED';

    const dragPayload = ui.dragPayload.value;
    const isDragging = dragPayload?.kind === 'move' && dragPayload?.slotId === slot.id;
    const dropIdx = ui.dropInsertIndex.value;
    const dropBefore = dropIdx !== null && dropIdx === idx;
    const dropAfter = dropIdx !== null && idx === totalSlots - 1 && dropIdx >= totalSlots;
    const bpm = tempo.bpm.value;

    const cls = [
      'pedal-card',
      slot.bypassed ? 'bypassed' : '',
      isExpanded ? 'expanded' : 'collapsed',
      isDragging ? 'dragging' : '',
      dropBefore ? 'drop-before' : '',
      dropAfter ? 'drop-after' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const onFootswitchDown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (momentary) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
        chain.setSlotBypass(slot.id, false);
      } else {
        chain.setSlotBypass(slot.id, !slot.bypassed);
      }
    };

    const onFootswitchRelease = () => {
      if (momentary && !slotSig.peek().bypassed) {
        chain.setSlotBypass(slot.id, true);
      }
    };

    return html`
      <div class=${cls} data-slot-id=${String(slot.id)}>
        <div
          class="pedal-head"
          draggable="true"
          title="Drag to reorder · Tap to expand/collapse"
          aria-expanded=${String(isExpanded)}
          @click=${(e) => {
            if (e.target.closest('button')) return;
            chain.toggleExpandSlot(slot.id);
          }}
          @dragstart=${(e) => {
            if (e.target.closest('button')) {
              e.preventDefault();
              return;
            }
            ui.setDragPayload({ kind: 'move', slotId: slot.id });
            if (e.dataTransfer) {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('application/x-stomphacks-slot', String(slot.id));
              const cardEl = e.currentTarget.closest('.pedal-card');
              if (cardEl && e.dataTransfer.setDragImage) {
                e.dataTransfer.setDragImage(cardEl, 40, 20);
              }
            }
          }}
          @dragend=${() => ui.setDragPayload(null)}
        >
          <div class="pedal-title-wrap">
            <span class="drag-grip">⋮⋮</span>
            <button
              type="button"
              class="pedal-head-led mobile-only"
              title="Toggle effect bypass (hold for momentary UNLATCH)"
              aria-label="Toggle ${fx.display} bypass"
              @pointerdown=${onFootswitchDown}
              @pointerup=${onFootswitchRelease}
              @pointercancel=${onFootswitchRelease}
              @pointerleave=${onFootswitchRelease}
              @lostpointercapture=${onFootswitchRelease}
              @click=${(e) => e.stopPropagation()}
            >
              <span class="footswitch-led"></span>
            </button>
            <div class="pedal-head-icon mobile-only">
              ${fx.iconUrl
                ? html`<img src=${fx.iconUrl} alt=${fx.display} draggable="false" />`
                : fx.badge}
            </div>
            <div style="min-width:0">
              <div class="pedal-name">${fx.display}</div>
              <div class="pedal-zd2">${fx.zd2 || `${fx.filename}.ZD2`} · ${formatDspload(fx.dspload)}</div>
            </div>
            <span class="pedal-chevron mobile-only">${isExpanded ? '▾' : '▸'}</span>
          </div>

          <div class="pedal-tools">
            <button
              type="button"
              class="icon-btn"
              title="Move earlier in chain"
              ?disabled=${idx === 0}
              @click=${() => chain.moveSlotDelta(slot.id, -1)}
            >←</button>
            <button
              type="button"
              class="icon-btn"
              title="Move later in chain"
              ?disabled=${idx === totalSlots - 1}
              @click=${() => chain.moveSlotDelta(slot.id, 1)}
            >→</button>
            <button
              type="button"
              class="icon-btn"
              title="Reset parameters to defaults"
              @click=${() => chain.resetSlotParams(slot.id)}
            >↺</button>
            <button
              type="button"
              class="icon-btn danger"
              title="Remove from chain"
              @click=${() => chain.removeSlot(slot.id)}
            >×</button>
          </div>
        </div>

        <div class="pedal-hero">
          <div class="pedal-art">
            ${fx.iconUrl
              ? html`<img src=${fx.iconUrl} alt=${fx.display} draggable="false" />`
              : fx.badge}
          </div>
          <div class="pedal-hero-text">
            <div class="pedal-desc" title=${fx.description}>${fx.description}</div>
            ${fx.credits
              ? html`<div class="pedal-credits" title="Credits &amp; Thanks: ${fx.credits}">Thanks: ${fx.credits}</div>`
              : null}
          </div>
        </div>

        <div class="pedal-params">
          ${fx.params.map((p) =>
            Array.isArray(p.values) && p.values.length > 0
              ? selectorControlView(slot, p, chain)
              : pedalKnobView({
                  param: p,
                  value: slot.values[p.index],
                  bpm,
                  onChange: (val) => chain.setSlotParam(slot.id, p.index, val),
                })
          )}
        </div>

        <div class="pedal-footer">
          <button
            type="button"
            class="footswitch-btn"
            @pointerdown=${onFootswitchDown}
            @pointerup=${onFootswitchRelease}
            @pointercancel=${onFootswitchRelease}
            @pointerleave=${onFootswitchRelease}
            @lostpointercapture=${onFootswitchRelease}
          >
            <span class="footswitch-led"></span> ${modeTag}
          </button>
        </div>
      </div>
    `;
  });

export const pedalboardView = ({ stores, actions }) => {
  const { chain, ui } = stores;

  return html`
    <main class="stage">
      <div class=${watch(() => `stage-toolbar${ui.chainsDrawerOpen.value ? ' chains-open' : ''}`)}>
        <div class="chain-info">
          <button
            id="openSidebarBtn"
            type="button"
            class="btn btn-primary btn-sm mobile-only"
            @click=${() => ui.setSidebarOpen(true)}
          >+ Effects</button>
          <span class="chain-label">SIGNAL CHAIN</span>
          ${watch(() => {
            const b = chain.chainBudget.value;
            return html`
              <span
                id="chainBudget"
                class="budget-pill budget-${b.status} mono"
                title="MS-70CDR+ hardware slot &amp; DSP budget (${b.rawDspload} / 270)"
              >${b.text}</span>
            `;
          })}
          <span id="chainSummary" class="mono muted">${watch(chain.chainSummary)}</span>
          ${watch(() => {
            const open = ui.chainsDrawerOpen.value;
            const dirty = chain.activeChainIdentity.value.dirty;
            return html`
              <button
                id="mobileChainsToggleBtn"
                type="button"
                class="btn btn-sm mobile-only ${open ? 'btn-toggle active' : 'btn-ghost'}"
                aria-expanded=${String(open)}
                title="Load presets or save/clear pedalboard chain"
                @click=${() => ui.toggleChainsDrawerOpen()}
              >Chains${dirty ? '*' : ''} ${open ? '▴' : '▾'}</button>
            `;
          })}
        </div>

        ${watch(() => {
          const savedChainOptions = chain.savedChainOptions.value;
          const activeSavedChainName = chain.activeSavedChainName.value;
          const identity = chain.activeChainIdentity.value;
          const saveToastActive = chain.saveToastActive.value;

          return html`
            <div class="preset-group">
              <span
                id="activeChainBadge"
                class="chain-identity-badge${identity.dirty ? ' dirty' : ''}"
                title=${identity.dirty ? 'Chain has unsaved edits' : 'Current chain'}
              >${identity.label}</span>

              <select
                id="presetSelect"
                class="select-input select-sm"
                .value=${identity.selectValue}
                @change=${(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  if (val.startsWith('saved:')) {
                    chain.loadSavedChain(val.slice('saved:'.length));
                  } else {
                    chain.loadPreset(val);
                  }
                }}
              >
                <option value="" .selected=${identity.selectValue === ''}>Load preset / saved chain…</option>
                <optgroup id="savedChainsGroup" label="Saved Chains" ?hidden=${savedChainOptions.length === 0}>
                  ${savedChainOptions.map((opt) => html`
                    <option value=${opt.value} .selected=${identity.selectValue === opt.value}>${opt.label}</option>
                  `)}
                </optgroup>
                <optgroup label="Built-in Presets">
                  ${PRESET_OPTIONS.map((pr) => html`
                    <option value=${pr.id} .selected=${identity.selectValue === pr.id}>${pr.label}</option>
                  `)}
                </optgroup>
              </select>

              <div class="preset-actions">
                <button
                  id="saveChainBtn"
                  type="button"
                  class="btn btn-primary btn-sm"
                  title="Save current pedalboard chain to browser storage"
                  @click=${() => actions.saveChain()}
                >${saveToastActive ? '✓ Saved' : 'Save Chain'}</button>

                <button
                  id="deleteChainBtn"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  ?hidden=${!activeSavedChainName}
                  title=${activeSavedChainName ? `Delete saved chain "${activeSavedChainName}"` : 'Delete the currently loaded saved chain'}
                  @click=${() => actions.deleteActiveSavedChain()}
                >Delete</button>

                <button
                  id="clearChainBtn"
                  type="button"
                  class="btn btn-ghost btn-sm"
                  @click=${() => chain.clearChain()}
                >Clear Chain</button>
              </div>
            </div>
          `;
        })}
      </div>

      ${watch(() => {
        const slotList = chain.slotSignals.value;
        const dragOver = ui.dropInsertIndex.value !== null;

        return html`
          <div
            id="pedalboard"
            class="pedalboard${dragOver ? ' drag-over' : ''}"
            @dragover=${(e) => {
              const payload = ui.dragPayload.peek();
              if (!payload) return;
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer) {
                e.dataTransfer.dropEffect = payload.kind === 'new' ? 'copy' : 'move';
              }
              ui.setDropInsertIndex(getDropInsertIndex(e.currentTarget, e.clientX));
            }}
            @dragleave=${(e) => {
              if (!ui.dragPayload.peek()) return;
              if (!e.currentTarget.contains(e.relatedTarget)) {
                ui.setDropInsertIndex(null);
              }
            }}
            @drop=${(e) => {
              const payload = ui.dragPayload.peek();
              if (!payload) return;
              e.preventDefault();
              e.stopPropagation();
              const insertIndex = getDropInsertIndex(e.currentTarget, e.clientX);
              ui.setDragPayload(null);
              if (payload.kind === 'new') {
                actions.addEffect({ slug: payload.slug, replaceAll: false, insertIndex });
              } else if (payload.kind === 'move') {
                chain.moveSlotToIndex(payload.slotId, insertIndex);
              }
            }}
          >
            ${slotList.length === 0
              ? html`
                  <div class="empty-board">
                    <h3>Pedalboard Empty</h3>
                    <p>
                      <strong>Drag &amp; drop</strong> any ZD2 effect from the left onto this board,
                      click <strong>Load</strong> / <strong>+ Chain</strong>, or pick a preset above.
                    </p>
                  </div>
                `
              : repeat(
                  slotList,
                  (slotSig) => slotSig.id,
                  (slotSig, idx) => pedalCardView(slotSig, idx, slotList.length, stores)
                )}
          </div>
        `;
      })}

      ${watch(() => html`
        <div id="dropOverlay" class="drop-overlay${ui.fileDropActive.value ? '' : ' hidden'}">
          <div class="drop-box">Drop audio file (WAV / MP3 / OGG / FLAC) to audition</div>
        </div>
      `)}
    </main>
  `;
};
