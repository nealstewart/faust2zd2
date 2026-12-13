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
import { deployStepView, confirmModalView } from './deploy-step-view.js';

export const studioAppView = (ctx) => html`
  ${knobSvgDefsView()}
  <div class="studio-shell">
    ${studioTopbarView(ctx)}
    ${studioBenchView(ctx)}
    <section class="studio-workflow" aria-label="Effect Build Workflow">
      ${studioStepperView(ctx)}
      <main class="studio-workspace">
        ${draftStepView(ctx)}
        ${testStepView(ctx)}
        ${packageStepView(ctx)}
        ${deployStepView(ctx)}
      </main>
    </section>
  </div>
  ${confirmModalView(ctx)}
`;
