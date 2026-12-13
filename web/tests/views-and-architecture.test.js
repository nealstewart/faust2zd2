/**
 * Browser DOM & Signals + `lit-html` Integration Tests:
 *  - `js/views/signal-directives.js` (`watch()` leaf-only DOM updates, `paintSignal()` reactive canvas painting)
 *  - `js/views/paint-directive.js` (`paint`, `syncValue` cursor preservation, `setInnerHtml`)
 *  - Auditioner full Signals DOM cycle (`mountAuditionerApp`, `#scopeCanvas` preservation,
 *    60 Hz meter leaf updates without parent re-renders, rotary knob drag, footswitch gestures)
 *  - Studio IDE & Reference full Signals DOM cycles (`mountStudioApp`, 4-step navigation,
 *    `#iconCanvas` pixel painting, shared bench SVG mini-knobs, and `mountReferenceApp` live filtering)
 */

import {
  assert,
  assertEqual,
  describe,
  it,
} from './test-harness.js';
import { html, render } from '../vendor/lit-html/lit-html.js';
import { signal } from '../js/core/signals.js';
import { paint, setInnerHtml, syncValue } from '../js/views/paint-directive.js';
import { paintSignal, watch } from '../js/views/signal-directives.js';
import { mountSignalShell } from '../js/views/render-shell.js';
import {
  createAuditionerActions,
  createAuditionerStores,
} from '../js/stores/auditioner-stores.js';
import { mountAuditionerApp } from '../js/views/render.js';
import {
  createStudioActions,
  createStudioStores,
} from '../studio/stores/studio-stores.js';
import { mountStudioApp } from '../studio/views/render.js';
import { createReferenceStore } from '../studio/reference/store.js';
import { mountReferenceApp } from '../studio/reference/view.js';
import { MOCK_CATALOG } from './signals-and-auditioner.test.js';

function firePointer(target, type, init = {}) {
  const ev = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    button: 0,
    clientX: 0,
    clientY: 0,
    ...init,
  });
  target.dispatchEvent(ev);
  return ev;
}

describe('views/signal-directives & views/paint-directive', () => {
  it('watch() and paintSignal() update leaf DOM attributes/canvases without re-running parent templates', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const meterSig = signal(25);
    const frameSig = signal({ mode: 'scope', tick: 1 });
    let parentRenders = 0;
    const drawCalls = [];

    const unmount = mountSignalShell(host, () => {
      parentRenders++;
      return html`
        <div id="meter" style=${watch(() => `width:${meterSig.value}%`)}>${watch(meterSig)}</div>
        <canvas
          id="cv"
          ${paintSignal(
            (canvas, data) => drawCalls.push({ tag: canvas.tagName, ...data }),
            frameSig
          )}
        ></canvas>
      `;
    });

    try {
      assertEqual(parentRenders, 1);
      assertEqual(drawCalls.length, 1);
      assertEqual(host.querySelector('#meter').getAttribute('style'), 'width:25%');

      // 60 Hz signal updates mutate ONLY the watched style/text/canvas — parentRenders stays 1!
      meterSig.value = 80;
      frameSig.value = { mode: 'scope', tick: 1 }; // shallow-equal -> skips drawFn
      assertEqual(parentRenders, 1, 'leaf watch() updates must never re-render parent view');
      assertEqual(host.querySelector('#meter').getAttribute('style'), 'width:80%');
      assertEqual(host.querySelector('#meter').textContent, '80');
      assertEqual(drawCalls.length, 1, 'shallow-equal paintSignal data must skip drawFn');

      frameSig.value = { mode: 'fft', tick: 2 };
      assertEqual(parentRenders, 1);
      assertEqual(drawCalls.length, 2);
    } finally {
      unmount();
      host.remove();
    }
  });

  it('paint(), syncValue() cursor preservation, and setInnerHtml() work cleanly', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const calls = [];
    const drawFn = (canvas, data) => calls.push({ tag: canvas.tagName, ...data });
    const tpl = (val, raw, data) => html`
      <canvas ${paint(drawFn, data)}></canvas>
      <input type="text" ${syncValue(val)} />
      <pre ${setInnerHtml(raw)}></pre>
    `;
    try {
      render(tpl('declare name', '<span>1</span>', { tick: 1 }), host);
      const input = host.querySelector('input');
      const pre = host.querySelector('pre');
      const span0 = pre.firstElementChild;
      assertEqual(calls.length, 1);

      input.focus();
      input.setSelectionRange(4, 4);
      render(tpl('declare name', '<span>1</span>', { tick: 1 }), host);
      assertEqual(input.selectionStart, 4, 'cursor position must not jump');
      assertEqual(pre.firstElementChild, span0, 'unchanged HTML string must not re-parse DOM');
      assertEqual(calls.length, 1);

      render(tpl('process = _;', '<span>2</span>', { tick: 2 }), host);
      assertEqual(input.value, 'process = _;');
      assertEqual(pre.textContent, '2');
      assertEqual(calls.length, 2);
    } finally {
      host.remove();
    }
  });
});

describe('Auditioner, Studio IDE, and Reference full Signals + lit-html DOM cycles', () => {
  it('mounts Auditioner, preserves #scopeCanvas across updates, and handles rotary knob & footswitch gestures', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const stores = createAuditionerStores();
    const mockAudio = {
      ensureStarted: async () => {},
      resetAllAudio: () => {},
    };
    const actions = createAuditionerActions({ stores, audio: mockAudio });
    const unmount = mountAuditionerApp(root, { stores, actions, audio: mockAudio });

    try {
      const scope0 = root.querySelector('#scopeCanvas');
      assert(Boolean(scope0), 'expected #scopeCanvas');

      stores.hydrateCatalog(MOCK_CATALOG, []);
      assertEqual(root.querySelector('#scopeCanvas'), scope0, '#scopeCanvas DOM instance must be preserved');
      assertEqual(root.querySelectorAll('.pedal-card').length, 2);

      // 60 Hz meter update writes directly to #meterInL style
      stores.telemetry.recordMeters({ inL: 0.8, inR: 0.2, outL: 0.7, outR: 0.7 });
      assert(root.querySelector('#meterInL').getAttribute('style').includes('scaleX('));

      // Drag first pedal rotary knob upward -> increases parameter value in chainStore
      const knobWrap = root.querySelector('.pedal-card .knob-wrap');
      const beforeVal = stores.chain.slots.value[0].values[0];
      firePointer(knobWrap, 'pointerdown', { clientY: 200 });
      firePointer(knobWrap, 'pointermove', { clientY: 140 });
      firePointer(knobWrap, 'pointerup', { clientY: 140 });
      assert(
        stores.chain.slots.value[0].values[0] > beforeVal,
        'dragging rotary knob upward must increase param via chain.setSlotParam'
      );

      // Click latching footswitch -> toggles slot bypass
      const fsw = root.querySelector('.pedal-card .footswitch-btn');
      assertEqual(stores.chain.slots.value[0].bypassed, false);
      firePointer(fsw, 'pointerdown');
      firePointer(fsw, 'pointerup');
      assertEqual(stores.chain.slots.value[0].bypassed, true);
    } finally {
      unmount();
      stores.dispose();
      root.remove();
    }
  });

  it('mounts Studio IDE & Reference, navigates all 4 workflow steps, paints #iconCanvas, and filters Reference rows', () => {
    const studioRoot = document.createElement('div');
    const refRoot = document.createElement('div');
    document.body.appendChild(studioRoot);
    document.body.appendChild(refRoot);

    const stores = createStudioStores();
    const mockAudio = {
      ensureStarted: async () => {},
      resetAllAudio: () => {},
      clearSlots: () => {},
    };
    const actions = createStudioActions(
      { stores, audio: mockAudio, root: studioRoot },
      { relay: { attachUnloadGuard() {}, detachUnloadGuard() {}, setTransferActive() {} } }
    );
    const unmountStudio = mountStudioApp(studioRoot, { stores, actions, audio: mockAudio });

    const refStore = createReferenceStore();
    const unmountRef = mountReferenceApp(refRoot, refStore);

    try {
      const iconCanvas0 = studioRoot.querySelector('#iconCanvas');
      assert(Boolean(iconCanvas0), 'expected #iconCanvas');

      // Step 1 (Draft): server mode renders all 4 code tabs and highlights exactly one CTA button
      assertEqual(studioRoot.querySelectorAll('#step-draft .editor-tab-btn').length, 4);
      assertEqual(studioRoot.querySelectorAll('#step-draft .btn-cta').length, 1);
      assert(studioRoot.querySelector('#wasmPreviewBtn').classList.contains('btn-cta'));

      // Step 2 (Test & Debug): unified verification workbench
      studioRoot.querySelector('.step-pill[data-step="test"]').click();
      assertEqual(stores.nav.activeStep.value, 'test');
      assert(studioRoot.querySelector('#step-test').classList.contains('active'));
      assert(Boolean(studioRoot.querySelector('#runTestsBtn')), 'expected unified Run Verification button');
      assertEqual(studioRoot.querySelectorAll('#step-test .btn-cta').length, 1);

      // Step 3 (Package): declare metadata + 1-bit icon studio
      studioRoot.querySelector('.step-pill[data-step="package"]').click();
      assertEqual(stores.nav.activeStep.value, 'package');
      assert(studioRoot.querySelector('#step-package').classList.contains('active'));
      assert(studioRoot.querySelector('#studioBenchBar').classList.contains('compact'));
      assertEqual(studioRoot.querySelector('#iconCanvas'), iconCanvas0, '#iconCanvas node preserved');
      assert(Boolean(studioRoot.querySelector('#fxDisplay')), 'expected synced zd2_display input');
      assert(Boolean(studioRoot.querySelector('#fxBadge')), 'expected synced zd2_badge input');
      assertEqual(studioRoot.querySelectorAll('#step-package .btn-cta').length, 1);

      // Step 4 (Build): dedicated .ZD2 container builder with 5-milestone progress bar & collapsible log
      studioRoot.querySelector('.step-pill[data-step="build"]').click();
      assertEqual(stores.nav.activeStep.value, 'build');
      assert(studioRoot.querySelector('#step-build').classList.contains('active'));
      assert(Boolean(studioRoot.querySelector('#buildBtn')), 'expected Build .ZD2 / .ZIC button in server mode');
      assertEqual(studioRoot.querySelectorAll('#step-build .build-milestone').length, 5);
      assert(studioRoot.querySelector('#stageList').classList.contains('hidden'), 'build log must be collapsed by default');
      assertEqual(studioRoot.querySelectorAll('#step-build .btn-cta').length, 1);

      // Step 5 (Copy to Pedal): integrated 4-step readiness checklist containing its own actions
      studioRoot.querySelector('.step-pill[data-step="deploy"]').click();
      assertEqual(stores.nav.activeStep.value, 'deploy');
      assert(studioRoot.querySelector('#step-deploy').classList.contains('active'));
      assertEqual(studioRoot.querySelectorAll('#step-deploy .readiness-item').length, 4);
      assert(Boolean(studioRoot.querySelector('#step-deploy .readiness-list #installBtn')), 'expected Install .ZD2 button inside readiness list');
      assert(Boolean(studioRoot.querySelector('#step-deploy .readiness-list #safeConnectBtn')), 'expected Safe Connect button inside readiness list');
      assertEqual(studioRoot.querySelectorAll('#step-deploy .step-split-deploy .btn-cta').length, 1);
      assert(Boolean(studioRoot.querySelector('#studioMobileGate')), 'expected desktop-only mobile gate element');

      // Switching to Serverless Mode trims C/Asm tabs and scopes server-only panels cleanly (0 duplicated logic)
      stores.pedal.setServerlessMode();
      assertEqual(
        studioRoot.querySelectorAll('#step-draft .editor-tab-btn').length,
        2,
        'serverless mode must trim Compiled C and C674x Asm tabs'
      );
      assert(
        studioRoot.querySelector('#step-deploy .step-split-deploy').classList.contains('hidden'),
        'serverless mode must hide browser SysEx install panel and show CLI hand-off'
      );

      assert(
        studioRoot.querySelectorAll('#studioBenchBar .mini-knob-svg').length >= 6,
        'Studio bench reuses shared SVG mini rotary knobs'
      );
      assert(
        Boolean(studioRoot.querySelector('#studioBenchBar #masterPauseBtn')),
        'Studio bench reuses shared Play/Pause #masterPauseBtn from sourceBarView'
      );
      assert(
        studioRoot.querySelectorAll('#studioBenchBar .tab-layer-toggle').length >= 3,
        'Studio bench reuses shared inline ▶/■ tab layer toggles'
      );
      assertEqual(
        studioRoot.querySelector('header.topbar #templateSelect'),
        null,
        'project/template controls must live in the workbench header rather than global topbar'
      );
      assert(
        Boolean(studioRoot.querySelector('.workbench-header .project-bar #templateSelect')),
        'template selector lives inside .workbench-header .project-bar'
      );

      // Reference live search
      const allCount = refRoot.querySelectorAll('.ref-row').length;
      assert(allCount > 30);

      refStore.setQuery('dattorro');
      assertEqual(refRoot.querySelectorAll('.ref-row').length, 2);
    } finally {
      unmountStudio();
      stores.dispose();
      unmountRef();
      refStore.dispose();
      studioRoot.remove();
      refRoot.remove();
    }
  });
});
