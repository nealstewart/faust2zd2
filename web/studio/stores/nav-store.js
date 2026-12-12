/**
 * Studio Stepper & Editor Tab Navigation Store (`createStudioNavStore`).
 */

import { batch, computed, readonly, signal } from '../../js/core/signals.js';

export const STUDIO_STEPS = Object.freeze([
  { id: 'draft',   num: '1', label: 'Draft & Audition' },
  { id: 'test',    num: '2', label: 'Test & Debug' },
  { id: 'package', num: '3', label: 'Package & Icon' },
  { id: 'deploy',  num: '4', label: 'Build & Pedal' },
]);

export function createStudioNavStore(initial = {}) {
  const activeStep = signal(initial.activeStep ?? 'draft');
  const activeEditorTab = signal(initial.activeEditorTab ?? 'dsp');
  const copyToast = signal(Boolean(initial.copyToast ?? false));

  const benchCompact = computed(() => {
    const step = activeStep.value;
    return step === 'package' || step === 'deploy';
  });

  return {
    activeStep: readonly(activeStep),
    activeEditorTab: readonly(activeEditorTab),
    copyToast: readonly(copyToast),
    benchCompact,

    // ---- Action Methods ----
    setStep(step) {
      activeStep.value = String(step || 'draft');
    },

    setEditorTab(tab) {
      activeEditorTab.value = String(tab || 'dsp');
    },

    inspectAsmShortcut() {
      batch(() => {
        activeStep.value = 'draft';
        activeEditorTab.value = 'asm';
      });
    },

    setCopyToast(active) {
      copyToast.value = Boolean(active);
    },
  };
}
