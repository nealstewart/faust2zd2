/**
 * Fine-Grained Signals + `lit-html` views for:
 *  1. `studioTopbarView`: Rescue Banner + shared `topbarView` (App Switcher + Master Scope/Meters/Bypass)
 *  2. `studioStepperView`: Studio Effect Project Bar (Load Effect / Starter Template / Import / Save / Toolchain)
 *     + 4-Stage Authoring Workflow Rail, grouped together at the top of the Effect Workbench.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { watch } from '../../js/views/signal-directives.js';
import { topbarView } from '../../js/views/topbar-view.js';
import { STUDIO_STEPS } from '../stores/nav-store.js';

export const studioTopbarView = (ctx) => {
  const { stores, actions } = ctx;
  const { pedal } = stores;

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

    ${topbarView({
      ...ctx,
      activeApp: 'studio',
      subtitle: 'Faust DSP → C674x Kernel WASM → .ZD2/.ZIC → Safe Pedal Install',
      showHealthLatch: true,
      bypassBtnId: 'abBypassBtn',
    })}
  `;
};

export const studioStepperView = ({ stores, actions }) => {
  const { nav, project, preview, tests, build, pedal } = stores;

  return html`
    <div class="workbench-header">
      <!-- Optional Dismissible Orientation Strip (at top of workbench so EFFECT + WORKFLOW stay joined) -->
      ${watch(() => {
        if (!nav.introVisible.value) return null;
        return html`
          <aside id="studioIntroBar" class="studio-intro-bar" aria-label="About Zoom Faust FX Studio">
            <div class="studio-intro-copy">
              <strong>Faust → Zoom MS Plus Workbench.</strong>
              Audition live audio from the compact transport bar above, then work through the 5 stages below:
              <strong>1.</strong> draft &amp; audition in WASM (<code>Ctrl+S</code>),
              <strong>2.</strong> verify headroom, time constants, aliasing &amp; C674x VLIW DSP load,
              <strong>3.</strong> set metadata &amp; draw the 1-bit LCD icon,
              <strong>4.</strong> build &amp; verify <code>.ZD2</code>, and
              <strong>5.</strong> safely copy to your pedal.
              <a href="./reference.html" class="studio-intro-link">See pedal.lib &amp; hardware rules →</a>
            </div>
            <button
              id="dismissIntroBtn"
              type="button"
              class="studio-intro-close"
              title="Dismiss guide (reopen anytime with ? Guide)"
              aria-label="Dismiss guide"
              @click=${() => nav.dismissIntro()}
            >×</button>
          </aside>
        `;
      })}

      <!-- Row 1: Effect Project Controls (left-aligned inside the authoring workbench) -->
      ${watch(() => {
        const curSlug = project.slug.value;
        const effectsList = project.effects.value;
        const templatesList = project.templates.value;
        const badge = project.draftBadge.value;
        const cap = pedal.capabilities.value;
        const introOpen = nav.introVisible.value;

        return html`
          <div class="project-bar" aria-label="Effect Project Controls">
            <div class="project-toolbar">
              <span class="workflow-rail-label">EFFECT</span>

              <select
                id="effectSelect"
                class="select-input select-sm"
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
                class="select-input select-sm"
                title="Load a C674x-safe starter template"
                .value=${''}
                @change=${(e) => {
                  const tid = e.target.value;
                  if (tid) actions.selectTemplate(tid);
                  e.target.value = '';
                }}
              >
                <option value="">Starter Template…</option>
                ${templatesList.map((tpl) => html`
                  <option value=${tpl.id}>${tpl.name}</option>
                `)}
              </select>

              <label
                class="btn btn-ghost btn-sm"
                title="Import a local .dsp file into the editor"
                style="cursor:pointer;"
              >
                Import .dsp
                <input
                  id="importDspInput"
                  type="file"
                  accept=".dsp,text/plain"
                  hidden
                  @change=${(e) => {
                    const f = e.target.files?.[0];
                    if (f) actions.importDspFile(f);
                    e.target.value = '';
                  }}
                />
              </label>

              <button
                id="saveProjectBtn"
                type="button"
                class="btn btn-ghost btn-sm"
                title="Save draft to effects/<slug>/ (Ctrl+Shift+S)"
                @click=${() => actions.saveProject(false)}
              >Save</button>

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

            <div class="project-bar-right">
              <span
                id="capBadge"
                class="status-pill${cap.cls ? ` ${cap.cls}` : ''}"
                title="Compiler toolchain availability"
              >${cap.text}</span>

              <button
                id="toggleIntroBtn"
                type="button"
                class="btn btn-ghost btn-sm${introOpen ? ' active' : ''}"
                title="Show or hide Studio overview"
                aria-expanded=${String(introOpen)}
                @click=${() => nav.toggleIntro()}
              >${introOpen ? 'Hide Guide' : '? Guide'}</button>
            </div>
          </div>
        `;
      })}

      <!-- Row 2: 5-Stage Build Workflow Stepper -->
      ${watch(() => {
        const activeStep = nav.activeStep.value;
        const isServerless = pedal.serverlessMode.value;
        const flowState = stores.flow.value;
        const buildBadge = isServerless
          ? flowState.stepDone.build
            ? { text: 'Exported ✓', cls: 'ok' }
            : { text: 'Export', cls: '' }
          : build.stepBadge.value;

        const stepBadges = {
          draft: preview.stepBadge.value,
          test: tests.stepBadge.value,
          package: { text: project.packageStepBadge.value, cls: '' },
          build: buildBadge,
          deploy: pedal.stepBadge.value,
        };

        return html`
          <nav class="stepper-rail" aria-label="Studio Workflow Steps">
            <span class="workflow-rail-label">WORKFLOW</span>
            ${STUDIO_STEPS.map((st, idx) => {
              const badge = stepBadges[st.id];
              const isActive = activeStep === st.id;
              const isDone = Boolean(flowState.stepDone[st.id]);
              const isNext = flowState.nextStepId === st.id;
              const pillCls = [
                'step-pill',
                isActive ? 'active' : '',
                isDone ? 'is-done' : '',
                isNext ? 'is-next-step' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return html`
                ${idx > 0
                  ? html`<span
                      class="step-arrow${isNext ? ' is-next-step' : ''}"
                      aria-hidden="true"
                    >→</span>`
                  : null}
                <button
                  type="button"
                  class=${pillCls}
                  data-step=${st.id}
                  @click=${() => nav.setStep(st.id)}
                >
                  <span class="step-num">${isDone && !isActive ? '✓' : st.num}</span>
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
    </div>
  `;
};
