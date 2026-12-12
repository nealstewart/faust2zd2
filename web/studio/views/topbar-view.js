/**
 * Fine-Grained Signals + `lit-html` view for Studio Rescue Banner, Top Project Toolbar,
 * and 4-Step Progress Rail.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { watch } from '../../js/views/signal-directives.js';
import { STUDIO_STEPS } from '../stores/nav-store.js';

export const studioTopbarView = ({ stores, actions }) => {
  const { nav, pedal, project, preview, tests, build } = stores;

  return html`
    ${watch(() => {
      const locked = pedal.rescueLocked.value;
      const reason = pedal.rescueReason.value;
      return html`
        <div id="rescueBanner" class="rescue-banner${locked ? '' : ' hidden'}" role="alert">
          <div class="rescue-banner-content">
            <strong>DO NOT POWER CYCLE THE PEDAL!</strong>
            <span id="rescueBannerReason">
              ${reason || 'A transfer failed verification. Keep the pedal powered and run Rescue.'}
            </span>
          </div>
          <button
            id="bannerRescueBtn"
            type="button"
            class="btn btn-danger"
            @click=${() => actions.rescuePedal()}
          >Run Rescue Now</button>
        </div>
      `;
    })}

    <header class="topbar studio-topbar">
      <div class="brand">
        <div class="brand-logo">FX</div>
        <div>
          <h1>ZOOM FAUST FX STUDIO <span class="badge-wasm">KERNEL IDE</span></h1>
          <div class="subtitle">Faust DSP → Exact C674x Kernel WASM → Native Tests → .ZD2/.ZIC → Safe Pedal Install</div>
        </div>
      </div>

      ${watch(() => {
        const curSlug = project.slug.value;
        const effectsList = project.effects.value;
        const templatesList = project.templates.value;
        const badge = project.draftBadge.value;

        return html`
          <div class="project-toolbar">
            <select
              id="effectSelect"
              class="select-input"
              title="Load an existing effect from effects/*"
              .value=${curSlug}
              @change=${(e) => {
                const slug = e.target.value;
                if (slug) actions.loadEffect(slug);
              }}
            >
              <option value="">Load Effect…</option>
              ${effectsList.map((eff) => html`
                <option
                  value=${eff.slug}
                  ?disabled=${!eff.has_dsp}
                  .selected=${curSlug === eff.slug}
                >${eff.name} (${eff.slug})${eff.has_dsp ? '' : ' [C only]'}</option>
              `)}
            </select>

            <select
              id="templateSelect"
              class="select-input"
              title="Load a C674x-safe starter template"
              .value=${''}
              @change=${(e) => {
                const tid = e.target.value;
                if (tid) actions.selectTemplate(tid);
                e.target.value = '';
              }}
            >
              <option value="">Templates…</option>
              ${templatesList.map((tpl) => html`
                <option value=${tpl.id}>${tpl.name}</option>
              `)}
            </select>

            <button
              id="saveProjectBtn"
              type="button"
              class="btn btn-ghost btn-sm"
              title="Save draft to effects/<slug>/ (Ctrl+Shift+S)"
              @click=${() => actions.saveProject(false)}
            >💾 Save</button>

            <button
              id="saveAsProjectBtn"
              type="button"
              class="btn btn-ghost btn-sm"
              title="Save draft under a new slug"
              @click=${() => actions.saveProject(true)}
            >Save As…</button>

            <span
              id="draftStateBadge"
              class="status-pill ${badge.cls}"
            >${badge.text}</span>
          </div>
        `;
      })}

      <div class="studio-header-actions">
        ${watch(() => {
          const cap = pedal.capabilities.value;
          return html`
            <span
              id="capBadge"
              class="status-pill${cap.cls ? ` ${cap.cls}` : ''}"
            >${cap.text}</span>
          `;
        })}
        <a href="reference.html" class="btn btn-ghost btn-sm">📚 Reference</a>
        <a href="index.html" class="btn btn-ghost btn-sm">← Auditioner</a>
      </div>
    </header>

    ${watch(() => {
      const activeStep = nav.activeStep.value;
      const stepBadges = {
        draft: preview.stepBadge.value,
        test: tests.stepBadge.value,
        package: { text: project.packageStepBadge.value, cls: '' },
        deploy: build.stepBadge.value,
      };

      return html`
        <nav class="stepper-rail" aria-label="Studio Workflow Steps">
          ${STUDIO_STEPS.map((st, idx) => {
            const badge = stepBadges[st.id];
            return html`
              ${idx > 0 ? html`<span class="step-arrow" aria-hidden="true">→</span>` : null}
              <button
                type="button"
                class="step-pill${activeStep === st.id ? ' active' : ''}"
                data-step=${st.id}
                @click=${() => nav.setStep(st.id)}
              >
                <span class="step-num">${st.num}</span>
                <span class="step-label">${st.label}</span>
                <span
                  id="stepBadge-${st.id}"
                  class="step-badge mono${badge.cls ? ` ${badge.cls}` : ''}"
                >${badge.text}</span>
              </button>
            `;
          })}
        </nav>
      `;
    })}
  `;
};
