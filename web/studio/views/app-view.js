/**
 * Top-level Fine-Grained Signals + `lit-html` view composing the Zoom Faust FX Studio shell.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { knobSvgDefsView } from '../../js/views/knob-view.js';
import { studioStepperView, studioTopbarView } from './topbar-view.js';
import { studioBenchView } from './bench-view.js';
import { draftStepView } from './draft-step-view.js';
import { testStepView } from './test-step-view.js';
import { packageStepView } from './package-step-view.js';
import { buildStepView } from './build-step-view.js';
import { deployStepView, confirmModalView } from './deploy-step-view.js';

export const studioAppView = (ctx) => html`
  ${knobSvgDefsView()}
  <aside id="studioMobileGate" class="studio-mobile-gate" aria-label="Desktop browser required">
    <div class="studio-mobile-gate-card">
      <div class="studio-mobile-gate-badge">FX STUDIO · DESKTOP ONLY</div>
      <h1>Designed for Desktop Screens</h1>
      <p>
        Zoom Faust FX Studio combines a Faust DSP code editor, C674x hardware analyzer,
        1-bit LCD icon studio, and USB-MIDI pedal flasher, and is not supported on mobile screens.
      </p>
      <p class="studio-mobile-gate-sub">
        Open this page on a desktop or laptop browser (≥ 768 px wide) to author and build effects,
        or audition finished effects right now on mobile:
      </p>
      <div class="studio-mobile-gate-actions">
        <a href="./index.html" class="btn btn-cta">Open Mobile Auditioner →</a>
        <a href="./reference.html" class="btn btn-ghost">Hardware Reference</a>
      </div>
    </div>
  </aside>
  <div class="studio-shell">
    ${studioTopbarView(ctx)}
    ${studioBenchView(ctx)}
    <section class="studio-workflow" aria-label="Effect Build Workflow">
      ${studioStepperView(ctx)}
      <main class="studio-workspace">
        ${draftStepView(ctx)}
        ${testStepView(ctx)}
        ${packageStepView(ctx)}
        ${buildStepView(ctx)}
        ${deployStepView(ctx)}
      </main>
    </section>
  </div>
  ${confirmModalView(ctx)}
`;
