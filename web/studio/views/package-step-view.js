/**
 * Fine-Grained Signals + `lit-html` view for Studio Step 3: Effect Metadata & 32x32 1-Bit OLED Icon Editor.
 * Both `#iconCanvas` and `#iconPreviewCanvas` bind directly to `icon.activeBitmap` via `paintSignal()`,
 * so 60 fps pixel drawing repaints ONLY the two canvases without re-rendering the form or toolbar!
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { clamp } from '../../js/core/fp.js';
import { syncValue } from '../../js/views/paint-directive.js';
import { paintSignal, watch } from '../../js/views/signal-directives.js';
import {
  ICON_SIZE,
  drawIconEditorCanvas,
  drawIconPreviewCanvas,
} from '../core/icon-bitmap.js';
import { ICON_TOOLS } from '../stores/icon-store.js';

const iconDragMap = new WeakMap();

function getIconDrag(el) {
  let bag = iconDragMap.get(el);
  if (!bag) {
    bag = { drawing: false, start: null };
    iconDragMap.set(el, bag);
  }
  return bag;
}

function canvasCoords(canvas, evt) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: clamp(0, ICON_SIZE - 1, Math.floor(((evt.clientX - rect.left) / Math.max(1, rect.width)) * ICON_SIZE)),
    y: clamp(0, ICON_SIZE - 1, Math.floor(((evt.clientY - rect.top) / Math.max(1, rect.height)) * ICON_SIZE)),
  };
}

export const packageStepView = ({ stores, actions }) => {
  const { nav, project, icon } = stores;

  const onCanvasPointerDown = (e) => {
    e.preventDefault();
    const canvas = e.currentTarget;
    const pt = canvasCoords(canvas, e);
    const curTool = icon.tool.peek();
    if (curTool === 'fill') {
      icon.floodFill(pt.x, pt.y);
      return;
    }

    const bag = getIconDrag(canvas);
    bag.drawing = true;
    bag.start = pt;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}

    icon.pushUndo();
    if (curTool === 'draw' || curTool === 'erase') {
      icon.drawPixel(pt.x, pt.y, curTool === 'draw' ? 1 : 0);
    } else {
      icon.previewShape(pt, pt);
    }
  };

  const onCanvasPointerMove = (e) => {
    const canvas = e.currentTarget;
    const bag = getIconDrag(canvas);
    if (!bag.drawing) return;
    const pt = canvasCoords(canvas, e);
    const curTool = icon.tool.peek();
    if (curTool === 'draw' || curTool === 'erase') {
      icon.drawPixel(pt.x, pt.y, curTool === 'draw' ? 1 : 0);
    } else if (bag.start) {
      icon.previewShape(bag.start, pt);
    }
  };

  const onCanvasPointerEnd = (e) => {
    const canvas = e.currentTarget;
    const bag = getIconDrag(canvas);
    if (!bag.drawing) return;
    const curTool = icon.tool.peek();
    if (bag.start && curTool !== 'draw' && curTool !== 'erase') {
      icon.commitShape(bag.start, canvasCoords(canvas, e));
    }
    bag.drawing = false;
    bag.start = null;
  };

  return html`
    <section
      id="step-package"
      class=${watch(() => `step-view${nav.activeStep.value === 'package' ? ' active' : ''}`)}
    >
      <div class="step-centered">
        <div class="step-split-package">
          ${watch(() => html`
            <div class="studio-card">
              <div class="card-head">
                <h2>Effect Metadata &amp; Manifest</h2>
              </div>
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
                    <button
                      id="nextIdBtn"
                      type="button"
                      class="btn btn-ghost btn-sm"
                      title="Assign next free DIY ID"
                      @click=${() => actions.allocateNextId()}
                    >Next Free</button>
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
              </div>
              <label class="full-label">Description
                <input
                  id="fxDesc"
                  type="text"
                  ${syncValue(project.description.value)}
                  @input=${(e) => project.updateField({ description: e.target.value })}
                />
              </label>

              <div class="step-footer" style="margin-top:auto;">
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  data-goto-step="test"
                  @click=${() => nav.setStep('test')}
                >← Back to Test</button>
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  data-goto-step="deploy"
                  @click=${() => nav.setStep('deploy')}
                >Continue: Build &amp; Pedal →</button>
              </div>
            </div>
          `)}

          <div class="studio-card">
            <div class="card-head">
              <h2>1-Bit Pedal OLED Icon (32×32)</h2>
              <div class="oled-preview-wrap" title="Actual 1:1 Pedal OLED Size (32×32)">
                <span class="muted" style="font-size:10px;">1:1 OLED</span>
                <canvas
                  id="iconPreviewCanvas"
                  width="32"
                  height="32"
                  class="icon-oled-preview"
                  ${paintSignal(drawIconPreviewCanvas, () => ({
                    bitmap: icon.activeBitmap.value,
                  }))}
                ></canvas>
              </div>
            </div>

            <div class="icon-editor-wrap">
              ${watch(() => {
                const curTool = icon.tool.value;
                const canUndo = icon.canUndo.value;
                const canRedo = icon.canRedo.value;
                return html`
                  <div class="card-actions icon-tools">
                    ${ICON_TOOLS.map((t) => html`
                      <button
                        id=${t.btnId}
                        type="button"
                        class="btn btn-ghost btn-sm${curTool === t.id ? ' active' : ''}"
                        data-tool=${t.id}
                        @click=${() => icon.setTool(t.id)}
                      >${t.label}</button>
                    `)}
                    <button
                      id="iconUndoBtn"
                      type="button"
                      class="btn btn-ghost btn-sm"
                      title="Undo"
                      ?disabled=${!canUndo}
                      @click=${() => icon.undo()}
                    >↩</button>
                    <button
                      id="iconRedoBtn"
                      type="button"
                      class="btn btn-ghost btn-sm"
                      title="Redo"
                      ?disabled=${!canRedo}
                      @click=${() => icon.redo()}
                    >↪</button>
                    <button
                      id="iconInvertBtn"
                      type="button"
                      class="btn btn-ghost btn-sm"
                      @click=${() => icon.invert()}
                    >Inv</button>
                    <button
                      id="iconClearBtn"
                      type="button"
                      class="btn btn-ghost btn-sm"
                      @click=${() => icon.clear()}
                    >Clr</button>
                    <label class="btn btn-ghost btn-sm file-upload-btn" title="Import PNG as 1-bit icon">
                      PNG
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
                  </div>
                `;
              })}

              <canvas
                id="iconCanvas"
                width="320"
                height="320"
                class="icon-canvas"
                ${paintSignal(drawIconEditorCanvas, () => ({
                  bitmap: icon.activeBitmap.value,
                }))}
                @pointerdown=${onCanvasPointerDown}
                @pointermove=${onCanvasPointerMove}
                @pointerup=${onCanvasPointerEnd}
                @pointercancel=${onCanvasPointerEnd}
                @lostpointercapture=${onCanvasPointerEnd}
              ></canvas>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
};
