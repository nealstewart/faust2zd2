/**
 * Pure declarative `lit-html` SVG rotary knob views:
 *  - `knobSvgDefsView`: shared SVG `#knobGrad` gradient definition
 *  - `pedalKnobView`: full-size stompbox parameter rotary knob (supports timeSync log curve,
 *    Shift fine-tune, mouse wheel, double-click reset, and touch double-tap reset)
 *  - `miniKnobView`: compact 0..100 rotary knob for Test Synth & 808/909 Drum Machine controls
 */

import { html, svg } from '../../vendor/lit-html/lit-html.js';
import { clamp } from '../core/fp.js';
import {
  computeKnobSvgGeometry,
  formatKnobValue,
  knobNormToVal,
  knobValToNorm,
  knobWheelStep,
} from '../core/dsp-params.js';

const dragStates = new WeakMap();

function getDragState(el) {
  let st = dragStates.get(el);
  if (!st) {
    st = { dragging: false, moved: false, startY: 0, startNorm: 0, lastTapTime: 0 };
    dragStates.set(el, st);
  }
  return st;
}

export const knobSvgDefsView = () => html`
  <svg aria-hidden="true" width="0" height="0" style="position:absolute;pointer-events:none">
    <defs>
      <linearGradient id="knobGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#3c434f" />
        <stop offset="100%" stop-color="#171a20" />
      </linearGradient>
    </defs>
  </svg>
`;

const knobSvgGraphic = (norm, extraClass = '') => {
  const g = computeKnobSvgGeometry(norm);
  const cls = extraClass ? `knob-svg ${extraClass}` : 'knob-svg';
  return html`
    <svg viewBox="0 0 60 60" class=${cls}>
      ${svg`
        <path class="knob-track" d=${g.trackPath}></path>
        <path class="knob-arc" d=${g.arcPath}></path>
        <circle class="knob-cap" cx="30" cy="30" r="15"></circle>
        <line class="knob-pointer" x1=${g.x1} y1=${g.y1} x2=${g.x2} y2=${g.y2}></line>
      `}
    </svg>
  `;
};

export const pedalKnobView = ({ param, value, bpm, onChange }) => {
  const norm = knobValToNorm(param, value);
  const displayVal = formatKnobValue(param, value, bpm);

  const onPointerDown = (e) => {
    e.preventDefault();
    const st = getDragState(e.currentTarget);
    st.dragging = true;
    st.moved = false;
    st.startY = e.clientY;
    st.startNorm = knobValToNorm(param, value);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const onPointerMove = (e) => {
    const st = getDragState(e.currentTarget);
    if (!st.dragging) return;
    const dy = st.startY - e.clientY;
    if (Math.abs(dy) > 4) st.moved = true;
    const sensitivity = e.shiftKey ? 450 : 150;
    const nextVal = knobNormToVal(param, st.startNorm + dy / sensitivity);
    if (nextVal !== value) onChange(nextVal);
  };

  const endDrag = (e) => {
    const st = getDragState(e.currentTarget);
    if (!st.dragging) return;
    st.dragging = false;
    if (e.type === 'pointerup' && !st.moved && e.pointerType === 'touch') {
      const now = performance.now();
      if (now - st.lastTapTime < 320) {
        onChange(param.default);
        st.lastTapTime = 0;
      } else {
        st.lastTapTime = now;
      }
    }
  };

  const onWheel = {
    handleEvent(e) {
      e.preventDefault();
      const next = knobWheelStep(param, value, e.deltaY);
      if (next !== value) onChange(next);
    },
    passive: false,
  };

  return html`
    <div class="param-cell" title=${param.explanation || param.name}>
      <div class="param-label">${param.name}</div>
      <div
        class="knob-wrap"
        @pointerdown=${onPointerDown}
        @pointermove=${onPointerMove}
        @pointerup=${endDrag}
        @pointercancel=${endDrag}
        @lostpointercapture=${endDrag}
        @wheel=${onWheel}
        @dblclick=${() => onChange(param.default)}
      >
        ${knobSvgGraphic(norm)}
      </div>
      <div class="param-val">${displayVal}</div>
    </div>
  `;
};

export const miniKnobView = ({ id, label, title, value, defaultValue = 50, min = 0, max = 100, onChange }) => {
  const span = Math.max(1, max - min);
  const norm = clamp(0, 1, (value - min) / span);

  const onPointerDown = (e) => {
    e.preventDefault();
    const st = getDragState(e.currentTarget);
    st.dragging = true;
    st.moved = false;
    st.startY = e.clientY;
    st.startNorm = norm;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const onPointerMove = (e) => {
    const st = getDragState(e.currentTarget);
    if (!st.dragging) return;
    const dy = st.startY - e.clientY;
    const sens = e.shiftKey ? 320 : 120;
    const next = clamp(min, max, Math.round(min + clamp(0, 1, st.startNorm + dy / sens) * span));
    if (next !== value) onChange(next);
  };

  const stopDrag = (e) => {
    const st = getDragState(e.currentTarget);
    st.dragging = false;
  };

  const onWheel = {
    handleEvent(e) {
      e.preventDefault();
      const step = Math.max(1, Math.round(span * 0.03));
      const next = clamp(min, max, value + (e.deltaY < 0 ? step : -step));
      if (next !== value) onChange(next);
    },
    passive: false,
  };

  return html`
    <div class="mini-knob-slot" data-label=${label} title=${title}>
      <input id=${id} type="hidden" .value=${String(value)} />
      <div class="mini-knob-label">${label}</div>
      <div
        class="knob-wrap mini-knob-wrap"
        @pointerdown=${onPointerDown}
        @pointermove=${onPointerMove}
        @pointerup=${stopDrag}
        @pointercancel=${stopDrag}
        @lostpointercapture=${stopDrag}
        @wheel=${onWheel}
        @dblclick=${() => onChange(defaultValue)}
      >
        ${knobSvgGraphic(norm, 'mini-knob-svg')}
      </div>
      <div class="mini-knob-val mono">${value}</div>
    </div>
  `;
};
