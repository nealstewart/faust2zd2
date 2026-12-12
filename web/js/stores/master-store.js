/**
 * Shared Master Mixer & Global A/B Bypass Store (`createMasterStore`):
 * Reused identically by both WebAssembly Auditioner and Studio IDE.
 * All mutations occur through explicit action methods with clamping.
 */

import { clamp } from '../core/fp.js';
import { batch, computed, readonly, signal } from '../core/signals.js';

export const formatSynthDrumBalanceLabel = (bal) => {
  if (bal <= 0) return 'SYN';
  if (bal >= 100) return 'DRM';
  return `${100 - bal}/${bal}`;
};

export const computeSynthDrumBalanceGains = (balPct) => {
  const bal = Number(balPct ?? 50) / 100;
  const synthGain = bal <= 0.5 ? 1.0 : Math.max(0.0, (1.0 - bal) * 2.0);
  const drumGain = bal >= 0.5 ? 1.0 : Math.max(0.0, bal * 2.0);
  return { synthGain, drumGain };
};

export function createMasterStore(initial = {}) {
  const globalBypass = signal(Boolean(initial.globalBypass ?? false));
  const inputGainPct = signal(clamp(0, 200, Number(initial.inputGainPct ?? 100)));
  const synthDrumBalance = signal(clamp(0, 100, Number(initial.synthDrumBalance ?? 50)));
  const masterMixPct = signal(clamp(0, 100, Number(initial.masterMixPct ?? 100)));
  const outputGainPct = signal(clamp(0, 150, Number(initial.outputGainPct ?? 90)));

  const balanceLabel = computed(() => formatSynthDrumBalanceLabel(synthDrumBalance.value));
  const balanceGains = computed(() => computeSynthDrumBalanceGains(synthDrumBalance.value));
  const workletMasterSnapshot = computed(() => ({
    globalBypass: globalBypass.value,
    inputGainPct: inputGainPct.value,
    outputGainPct: outputGainPct.value,
    masterMixPct: masterMixPct.value,
  }));

  function setInputGain(pct) {
    inputGainPct.value = clamp(0, 200, Math.round(Number(pct) || 0));
  }

  function setSynthDrumBalance(pct) {
    synthDrumBalance.value = clamp(0, 100, Math.round(Number(pct) || 0));
  }

  function resetSynthDrumBalance() {
    synthDrumBalance.value = 50;
  }

  function setMasterMix(pct) {
    masterMixPct.value = clamp(0, 100, Math.round(Number(pct) || 0));
  }

  function setOutputGain(pct) {
    outputGainPct.value = clamp(0, 150, Math.round(Number(pct) || 0));
  }

  function setGlobalBypass(bypassed) {
    globalBypass.value = Boolean(bypassed);
  }

  function toggleGlobalBypass() {
    globalBypass.value = !globalBypass.peek();
  }

  function setParam(patch) {
    if (!patch || typeof patch !== 'object') return;
    batch(() => {
      if (Object.prototype.hasOwnProperty.call(patch, 'globalBypass')) {
        setGlobalBypass(patch.globalBypass);
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'inputGainPct')) {
        setInputGain(patch.inputGainPct);
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'synthDrumBalance')) {
        setSynthDrumBalance(patch.synthDrumBalance);
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'masterMixPct')) {
        setMasterMix(patch.masterMixPct);
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'outputGainPct')) {
        setOutputGain(patch.outputGainPct);
      }
    });
  }

  return {
    globalBypass: readonly(globalBypass),
    inputGainPct: readonly(inputGainPct),
    synthDrumBalance: readonly(synthDrumBalance),
    masterMixPct: readonly(masterMixPct),
    outputGainPct: readonly(outputGainPct),
    balanceLabel,
    balanceGains,
    workletMasterSnapshot,

    // ---- Action Methods ----
    setInputGain,
    setSynthDrumBalance,
    resetSynthDrumBalance,
    setMasterMix,
    setOutputGain,
    setGlobalBypass,
    toggleGlobalBypass,
    setParam,
  };
}
