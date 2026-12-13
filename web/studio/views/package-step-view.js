/**
 * Fine-Grained Signals + `lit-html` view for Studio Stage 3: Package.
 *
 * Focuses purely on effect packaging inputs:
 *   1. Bidirectionally synced `.dsp` `declare` Metadata Form
 *   2. 48x32 1-Bit Pedal LCD Icon Studio (with 60 fps `paintSignal` & `72x97` Zoom tile preview)
 *   3. Consistent step navigation footer leading to Stage 4: Build
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { clamp } from '../../js/core/fp.js';
import { setInnerHtml, syncValue } from '../../js/views/paint-directive.js';
import { paintSignal, watch } from '../../js/views/signal-directives.js';
import {
  ICON_HEIGHT,
  ICON_SCALE,
  ICON_WIDTH,
  drawIconEditorCanvas,
  drawStompboxTilePreview,
} from '../core/icon-bitmap.js';
import { ICON_STAMPS, ICON_TOOLS } from '../stores/icon-store.js';

const iconDragMap = new WeakMap();

function getIconDrag(el) {
  let bag = iconDragMap.get(el);
  if (!bag) {
    bag = { drawing: false, start: null, prev: null, paintVal: 1 };
    iconDragMap.set(el, bag);
  }
  return bag;
}

function canvasCoords(canvas, evt) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: clamp(0, ICON_WIDTH - 1, Math.floor(((evt.clientX - rect.left) / Math.max(1, rect.width)) * ICON_WIDTH)),
    y: clamp(0, ICON_HEIGHT - 1, Math.floor(((evt.clientY - rect.top) / Math.max(1, rect.height)) * ICON_HEIGHT)),
  };
}

export const packageStepView = ({ stores, actions }) => {
  const { nav, project, icon, build, pedal } = stores;

  const onCanvasPointerDown = (e) => {
    e.preventDefault();
    const canvas = e.currentTarget;
    const pt = canvasCoords(canvas, e);
    icon.setHoverCell(pt);
    const isRightClick = e.button === 2;
    const curTool = isRightClick ? 'erase' : icon.tool.peek();

    if (curTool === 'fill') {
      icon.floodFill(pt.x, pt.y);
      return;
    }

    const bag = getIconDrag(canvas);
    bag.drawing = true;
    bag.start = pt;
    bag.prev = pt;
    bag.paintVal = curTool === 'erase' ? 0 : 1;
    bag.activeTool = curTool;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}

    icon.pushUndo();
    if (curTool === 'draw' || curTool === 'erase') {
      icon.drawPixel(pt.x, pt.y, bag.paintVal);
    } else {
      icon.previewShape(pt, pt);
    }
  };

  const onCanvasPointerMove = (e) => {
    const canvas = e.currentTarget;
    const pt = canvasCoords(canvas, e);
    icon.setHoverCell(pt);
    const bag = getIconDrag(canvas);
    if (!bag.drawing) return;
    const curTool = bag.activeTool || icon.tool.peek();
    if (curTool === 'draw' || curTool === 'erase') {
      icon.drawStroke(bag.prev || pt, pt, bag.paintVal);
      bag.prev = pt;
    } else if (bag.start) {
      icon.previewShape(bag.start, pt);
    }
  };

  const onCanvasPointerEnd = (e) => {
    const canvas = e.currentTarget;
    const bag = getIconDrag(canvas);
    if (!bag.drawing) return;
    const curTool = bag.activeTool || icon.tool.peek();
    if (bag.start && curTool !== 'draw' && curTool !== 'erase') {
      icon.commitShape(bag.start, canvasCoords(canvas, e));
    }
    bag.drawing = false;
    bag.start = null;
    bag.prev = null;
  };

  return html`
    <section
      id="step-package"
      class=${watch(() => `step-view${nav.activeStep.value === 'package' ? ' active' : ''}`)}
    >
      <div class="step-centered" style="gap:14px;">
        <!-- Top Row: Synced Metadata Form + 48x32 1-Bit LCD Icon Studio -->
        <div class="step-split-package">
          ${watch(() => html`
            <div class="studio-card">
              <div class="card-head">
                <h2>Effect Metadata (<code>declare</code> Sync)</h2>
              </div>
              <p class="step-lead">
                Reads and updates the <code>declare</code> headers at the top of your <code>.dsp</code> file directly.
              </p>
              <div class="form-grid">
                <label>Effect Name
                  <input
                    id="fxName"
                    type="text"
                    maxlength="12"
                    ${syncValue(project.name.value)}
                    @input=${(e) => project.updateField({ name: e.target.value })}
                  />
                </label>
                <label>Filename (8 chars)
                  <input
                    id="fxFilename"
                    type="text"
                    maxlength="8"
                    ${syncValue(project.filename.value)}
                    @input=${(e) => project.updateField({ filename: e.target.value })}
                  />
                </label>
                <label>DIY Effect ID (hex)
                  <div style="display:flex;gap:6px;align-items:center;">
                    <input
                      id="fxId"
                      type="text"
                      pattern="(0x)?[0-9a-fA-F]{8}"
                      title="8 hex digits, e.g. 07001000"
                      style="flex:1;min-width:0;"
                      ${syncValue(project.id.value)}
                      @input=${(e) => project.updateField({ id: e.target.value })}
                    />
                    ${pedal.serverlessMode.value
                      ? null
                      : html`
                          <button
                            id="nextIdBtn"
                            type="button"
                            class="btn ${stores.flow.value.actionId === 'next-id' ? 'btn-cta' : 'btn-ghost'} btn-sm"
                            title="Assign next free DIY ID"
                            @click=${() => actions.allocateNextId()}
                          >Next Free</button>
                        `}
                  </div>
                </label>
                <label>Version
                  <input
                    id="fxVersion"
                    type="text"
                    maxlength="6"
                    ${syncValue(project.version.value)}
                    @input=${(e) => project.updateField({ version: e.target.value })}
                  />
                </label>
                <label>Pedal LCD Title
                  <input
                    id="fxDisplay"
                    type="text"
                    maxlength="11"
                    ${syncValue(project.display.value)}
                    @input=${(e) => project.updateField({ display: e.target.value })}
                  />
                </label>
                <label>2-Char Badge
                  <input
                    id="fxBadge"
                    type="text"
                    maxlength="2"
                    ${syncValue(project.badge.value)}
                    @input=${(e) => project.updateField({ badge: e.target.value })}
                  />
                </label>
              </div>
              <label class="full-label">Description
                <input
                  id="fxDesc"
                  type="text"
                  ${syncValue(project.description.value)}
                  @input=${(e) => project.updateField({ description: e.target.value })}
                />
              </label>
            </div>
          `)}

          <div class="studio-card">
            <div class="card-head">
              <h2>1-Bit Pedal LCD Icon (48×32)</h2>
              <span class="muted mono" style="font-size:11px;">
                ${watch(() => {
                  const h = icon.hoverCell.value;
                  return h ? `(${h.x}, ${h.y}) · Right-click to erase` : 'Left-drag draw · Right-drag erase';
                })}
              </span>
            </div>
            <p class="step-lead">Drawn inside the safe bottom artwork zone of the MS Plus 72×97 tile, below the OS-rendered 4-knob overlay.</p>

            <div class="icon-studio-grid">
              ${watch(() => {
                const curTool = icon.tool.value;
                const drawTools = ICON_TOOLS.filter((t) => t.group === 'draw');
                const waveTools = ICON_TOOLS.filter((t) => t.group === 'wave');
                return html`
                  <div class="icon-tool-rail">
                    <div class="icon-rail-label">Tools</div>
                    <div class="icon-tool-grid">
                      ${drawTools.map((t) => html`
                        <button
                          id=${t.btnId}
                          type="button"
                          class="btn btn-ghost btn-sm${curTool === t.id ? ' active' : ''}"
                          data-tool=${t.id}
                          @click=${() => icon.setTool(t.id)}
                        >${t.label}</button>
                      `)}
                    </div>

                    <div class="icon-rail-label">Waves</div>
                    <div class="icon-tool-grid">
                      ${waveTools.map((t) => html`
                        <button
                          id=${t.btnId}
                          type="button"
                          class="btn btn-ghost btn-sm${curTool === t.id ? ' active' : ''}"
                          data-tool=${t.id}
                          @click=${() => icon.setTool(t.id)}
                        >${t.label}</button>
                      `)}
                    </div>

                    <div class="icon-rail-label">Stamps</div>
                    <div class="icon-stamp-grid">
                      ${ICON_STAMPS.map((st) => html`
                        <button
                          type="button"
                          class="btn btn-ghost btn-sm"
                          title="Load ${st.label} starter icon"
                          @click=${() => icon.applyStamp(st.id)}
                        >${st.label}</button>
                      `)}
                    </div>
                  </div>
                `;
              })}

              <div class="icon-canvas-col">
                <canvas
                  id="iconCanvas"
                  width=${String(ICON_WIDTH * ICON_SCALE)}
                  height=${String(ICON_HEIGHT * ICON_SCALE)}
                  class="icon-canvas"
                  ${paintSignal(drawIconEditorCanvas, () => ({
                    bitmap: icon.activeBitmap.value,
                    hover: icon.hoverCell.value,
                    mirrorX: icon.mirrorX.value,
                  }))}
                  @contextmenu=${(e) => e.preventDefault()}
                  @pointerdown=${onCanvasPointerDown}
                  @pointermove=${onCanvasPointerMove}
                  @pointerup=${onCanvasPointerEnd}
                  @pointercancel=${onCanvasPointerEnd}
                  @pointerleave=${() => icon.setHoverCell(null)}
                  @lostpointercapture=${onCanvasPointerEnd}
                ></canvas>
              </div>

              <div class="icon-preview-rail">
                <div class="icon-rail-label">Zoom LCD Preview (72×97)</div>
                <div class="icon-stompbox-wrap" title="Live 1:1 Zoom MS Plus browser tile preview">
                  <canvas
                    id="iconPreviewCanvas"
                    width="72"
                    height="97"
                    class="icon-stompbox-canvas"
                    ${paintSignal(drawStompboxTilePreview, () => ({
                      bitmap: icon.activeBitmap.value,
                      label: project.display.value || project.name.value || 'EFFECT',
                    }))}
                  ></canvas>
                </div>

                ${watch(() => {
                  const canUndo = icon.canUndo.value;
                  const canRedo = icon.canRedo.value;
                  const mirrorOn = icon.mirrorX.value;
                  return html`
                    <div class="icon-rail-label">Transform</div>
                    <div class="icon-tool-grid">
                      <button
                        id="iconMirrorBtn"
                        type="button"
                        class="btn btn-ghost btn-sm${mirrorOn ? ' active' : ''}"
                        title="Mirror horizontal strokes across center"
                        @click=${() => icon.toggleMirrorX()}
                      >⇄ Mirror</button>
                      <button
                        id="iconFlipBtn"
                        type="button"
                        class="btn btn-ghost btn-sm"
                        title="Flip artwork horizontally"
                        @click=${() => icon.flipH()}
                      >↔ Flip</button>
                      <button
                        id="iconUndoBtn"
                        type="button"
                        class="btn btn-ghost btn-sm"
                        title="Undo"
                        ?disabled=${!canUndo}
                        @click=${() => icon.undo()}
                      >↩ Undo</button>
                      <button
                        id="iconRedoBtn"
                        type="button"
                        class="btn btn-ghost btn-sm"
                        title="Redo"
                        ?disabled=${!canRedo}
                        @click=${() => icon.redo()}
                      >↪ Redo</button>
                      <button
                        id="iconInvertBtn"
                        type="button"
                        class="btn btn-ghost btn-sm"
                        @click=${() => icon.invert()}
                      >◐ Invert</button>
                      <button
                        id="iconClearBtn"
                        type="button"
                        class="btn btn-ghost btn-sm"
                        @click=${() => icon.clear()}
                      >✕ Clear</button>
                    </div>

                    <div class="icon-nudge-pad" title="Nudge artwork 1px">
                      <button type="button" class="btn btn-ghost btn-sm" @click=${() => icon.nudge(-1, 0)}>←</button>
                      <button type="button" class="btn btn-ghost btn-sm" @click=${() => icon.nudge(0, -1)}>↑</button>
                      <button type="button" class="btn btn-ghost btn-sm" @click=${() => icon.nudge(0, 1)}>↓</button>
                      <button type="button" class="btn btn-ghost btn-sm" @click=${() => icon.nudge(1, 0)}>→</button>
                    </div>

                    <div class="icon-rail-label">Image I/O</div>
                    <div class="icon-tool-grid">
                      <label class="btn btn-ghost btn-sm file-upload-btn" title="Import PNG as 1-bit icon">
                        Import
                        <input
                          id="iconImportInput"
                          type="file"
                          accept="image/*"
                          hidden
                          @change=${(e) => {
                            const file = e.target.files?.[0];
                            if (file) actions.importIconPng(file);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        id="iconExportPngBtn"
                        type="button"
                        class="btn btn-ghost btn-sm"
                        title="Download 72x97 and 102x128 PNG icons"
                        @click=${() => actions.downloadIconPngs()}
                      >↓ PNG</button>
                    </div>
                  `;
                })}
              </div>
            </div>
          </div>
        </div>

        <!-- Bottom Step Navigation Footer -->
        ${watch(() => {
          const isServerless = pedal.serverlessMode.value;
          const flowState = stores.flow.value;
          const isNextCta = flowState.actionId === 'goto-build';
          return html`
            <div class="step-footer-card">
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                data-goto-step="test"
                @click=${() => nav.setStep('test')}
              >← Back to Test &amp; Debug</button>
              <div class="step-footer-hint">${flowState.hint}</div>
              <div class="step-footer-actions">
                ${!isServerless
                  ? html`
                      <button
                        type="button"
                        class="btn btn-ghost btn-sm"
                        title="Save .dsp and icon to effects/<slug>/"
                        @click=${() => actions.saveProject(false)}
                      >Save to Workspace</button>
                    `
                  : null}
                <button
                  type="button"
                  class="btn ${isNextCta ? 'btn-cta' : 'btn-ghost'} btn-sm"
                  data-goto-step="build"
                  @click=${() => nav.setStep('build')}
                >Continue: Build →</button>
              </div>
            </div>
          `;
        })}
      </div>
    </section>
  `;
};
