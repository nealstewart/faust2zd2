/**
 * Studio Stepper & Editor Tab Navigation Store (`createStudioNavStore`).
 */

import { batch, computed, readonly, signal } from '../../js/core/signals.js';

export const STUDIO_STEPS = Object.freeze([
  { id: 'draft',   num: '1', label: 'Draft & Audition' },
  { id: 'test',    num: '2', label: 'Test & Debug' },
  { id: 'package', num: '3', label: 'Package' },
  { id: 'build',   num: '4', label: 'Build' },
  { id: 'deploy',  num: '5', label: 'Copy to Pedal' },
]);

const INTRO_DISMISSED_KEY = 'zoom-faust-studio:intro-dismissed';

function readIntroVisible(explicit) {
  if (typeof explicit === 'boolean') return explicit;
  try {
    return globalThis.localStorage?.getItem(INTRO_DISMISSED_KEY) !== '1';
  } catch {
    return true;
  }
}

function writeIntroDismissed(dismissed) {
  try {
    if (dismissed) globalThis.localStorage?.setItem(INTRO_DISMISSED_KEY, '1');
    else globalThis.localStorage?.removeItem(INTRO_DISMISSED_KEY);
  } catch {}
}

export function createStudioNavStore(initial = {}) {
  const activeStep = signal(initial.activeStep ?? 'draft');
  const activeEditorTab = signal(initial.activeEditorTab ?? 'dsp');
  const copyToast = signal(Boolean(initial.copyToast ?? false));
  const introVisible = signal(readIntroVisible(initial.introVisible));
  // Explicit user override for audio source drawer (`null` = auto: open on Draft/Test, collapsed on Package/Deploy)
  const benchCollapsedOverride = signal(
    typeof initial.benchCollapsed === 'boolean' ? initial.benchCollapsed : null
  );

  const benchCompact = computed(() => {
    const ov = benchCollapsedOverride.value;
    if (typeof ov === 'boolean') return ov;
    const step = activeStep.value;
    return step === 'package' || step === 'build' || step === 'deploy';
  });

  return {
    activeStep: readonly(activeStep),
    activeEditorTab: readonly(activeEditorTab),
    copyToast: readonly(copyToast),
    introVisible: readonly(introVisible),
    benchCompact,

    // ---- Action Methods ----
    setStep(step) {
      batch(() => {
        benchCollapsedOverride.value = null;
        activeStep.value = String(step || 'draft');
      });
    },

    setBenchCompact(collapsed) {
      benchCollapsedOverride.value = Boolean(collapsed);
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

    dismissIntro() {
      introVisible.value = false;
      writeIntroDismissed(true);
    },

    toggleIntro() {
      const next = !introVisible.value;
      introVisible.value = next;
      writeIntroDismissed(!next);
    },
  };
}
