/**
 * Studio Toolchain Capabilities, Zoom MS Plus MIDI Pedal Session, Rescue Lock,
 * and SAFETY.md Anti-Bricking Confirmation Modal Store (`createPedalStore`).
 */

import { batch, computed, readonly, signal } from '../../js/core/signals.js';
import { isChecklistComplete } from '../../webmidi.js';

const EMPTY_CHECKLIST = Object.freeze({
  autosave_off_confirmed: false,
  backup_confirmed: false,
  unsaved_patch_only_confirmed: false,
  no_power_cycle_confirmed: false,
});

export function createPedalStore(buildStore, initial = {}) {
  const capabilities = signal(initial.capabilities ?? { text: 'Checking server…', cls: '' });
  const serverlessMode = signal(Boolean(initial.serverlessMode ?? false));
  const midiPortBadge = signal(initial.midiPortBadge ?? { text: 'Scanning…', cls: '' });
  const connected = signal(Boolean(initial.connected ?? false));
  const autosaveOffConfirmed = signal(Boolean(initial.autosave_off_confirmed ?? false));
  const backupCompleted = signal(Boolean(initial.backup_completed ?? false));
  const rescueLocked = signal(Boolean(initial.rescue_locked ?? false));
  const rescueReason = signal(initial.rescue_reason ?? '');
  const transportMode = signal(initial.transport_mode ?? 'auto');
  const directMidiAvailable = signal(Boolean(initial.direct_midi_available ?? false));
  const webMidiReady = signal(Boolean(initial.web_midi_ready ?? false));
  const installedBuildId = signal(initial.installed_build_id ?? null);
  const logs = signal(Array.isArray(initial.logs) ? [...initial.logs] : []);
  const confirmModal = signal({
    open: false,
    action: '',
    title: 'Confirm Pedal Mutation',
    detailsText: '',
    token: '',
    checklist: { ...EMPTY_CHECKLIST },
    ...(initial.confirmModal || {}),
  });

  const modalCanConfirm = computed(() => isChecklistComplete(confirmModal.value.checklist));

  const stepBadge = computed(() => {
    if (rescueLocked.value) return { text: 'RESCUE!', cls: 'fail' };
    if (serverlessMode.value) return { text: 'Local CLI', cls: '' };
    if (connected.value && autosaveOffConfirmed.value && backupCompleted.value) {
      return { text: 'Ready ✓', cls: 'ok' };
    }
    if (connected.value) return { text: 'Connected', cls: 'warn' };
    return { text: 'Offline', cls: '' };
  });

  const uiModel = computed(() => {
    const curJob = buildStore.job.value;
    const isConnected = connected.value;
    const isAutosaveOff = autosaveOffConfirmed.value;
    const isBackedUp = backupCompleted.value;
    const isLocked = rescueLocked.value;
    const mode = transportMode.value;
    const ready = isConnected && isAutosaveOff;
    const needsWebMidi = mode === 'webmidi' || (mode === 'auto' && !directMidiAvailable.value);

    return {
      backupDisabled: !ready || isLocked,
      installDisabled: !(ready && isBackedUp && !isLocked && curJob && curJob.installable),
      uninstallDisabled: !(ready && isBackedUp && !isLocked && curJob),
      showWebMidiBtn: mode !== 'direct',
      needsWebMidi,
      webMidiReady: webMidiReady.value,
      isConnectedReady: ready,
      isBackedUp,
      isInstalled: Boolean(
        curJob &&
          curJob.installable &&
          installedBuildId.value &&
          installedBuildId.value === curJob.build_id
      ),
      autosaveText: isAutosaveOff ? 'Autosave: OFF (ACK)' : 'Autosave: Unconfirmed',
      autosaveCls: isAutosaveOff ? 'ok' : '',
    };
  });

  function patchState(st) {
    if (!st || typeof st !== 'object') return;
    batch(() => {
      if (st.connected !== undefined) connected.value = Boolean(st.connected);
      if (st.autosave_off_confirmed !== undefined) {
        autosaveOffConfirmed.value = Boolean(st.autosave_off_confirmed);
      }
      if (st.backup_completed !== undefined) {
        backupCompleted.value = Boolean(st.backup_completed);
      }
      if (st.rescue_locked !== undefined) {
        rescueLocked.value = Boolean(st.rescue_locked);
      }
      if (st.rescue_reason !== undefined) {
        rescueReason.value = String(st.rescue_reason || '');
      }
      if (st.transport_mode !== undefined) {
        transportMode.value = String(st.transport_mode || 'auto');
      }
      if (st.direct_midi_available !== undefined) {
        directMidiAvailable.value = Boolean(st.direct_midi_available);
      }
      if (st.web_midi_ready !== undefined) {
        webMidiReady.value = Boolean(st.web_midi_ready);
      }
      if (st.installed_build_id !== undefined) {
        installedBuildId.value = st.installed_build_id ?? null;
      }
    });
  }

  return {
    capabilities: readonly(capabilities),
    serverlessMode: readonly(serverlessMode),
    midiPortBadge: readonly(midiPortBadge),
    connected: readonly(connected),
    autosaveOffConfirmed: readonly(autosaveOffConfirmed),
    backupCompleted: readonly(backupCompleted),
    rescueLocked: readonly(rescueLocked),
    rescueReason: readonly(rescueReason),
    transportMode: readonly(transportMode),
    directMidiAvailable: readonly(directMidiAvailable),
    webMidiReady: readonly(webMidiReady),
    installedBuildId: readonly(installedBuildId),
    logs: readonly(logs),
    confirmModal: readonly(confirmModal),
    modalCanConfirm,
    stepBadge,
    uiModel,

    // ---- Action Methods ----
    setCapabilities(caps) {
      if (!caps) return;
      const parts = [
        caps.faust_available ? 'Faust ✓' : 'Faust ✗',
        caps.zig_available ? 'Zig ✓' : 'Zig ✗',
        caps.ti_cgt_available ? 'TI CGT ✓' : 'TI CGT ✗',
      ];
      const capCls = caps.faust_available && caps.zig_available ? 'ok' : 'warn';

      const mp = caps.midi_ports || {};
      let midiText = 'Web MIDI only';
      let midiCls = '';
      if (mp.zoom_inputs && mp.zoom_inputs.length > 0) {
        midiText = `USB: ${mp.zoom_inputs[0]}`;
        midiCls = 'ok';
      } else if (mp.available) {
        midiText = `Direct MIDI OK (${(mp.inputs || []).length} ports)`;
      }

      batch(() => {
        serverlessMode.value = false;
        if (caps.pedal) patchState(caps.pedal);
        capabilities.value = { text: parts.join(' · '), cls: capCls };
        midiPortBadge.value = { text: midiText, cls: midiCls };
      });
    },

    setServerlessMode() {
      batch(() => {
        serverlessMode.value = true;
        capabilities.value = { text: 'Browser WASM (Serverless)', cls: 'ok' };
        midiPortBadge.value = { text: 'Local CLI required for .ZD2', cls: '' };
      });
    },

    setServerOffline() {
      batch(() => {
        serverlessMode.value = true;
        capabilities.value = { text: 'Browser WASM (Serverless)', cls: 'ok' };
      });
    },

    patchState,

    markWebMidiReady(ready = true) {
      webMidiReady.value = Boolean(ready);
    },

    markInstalled(buildId) {
      installedBuildId.value = buildId ? String(buildId) : null;
    },

    appendLog(message, level = 'info') {
      logs.value = [...logs.peek(), { level: level || 'info', message: String(message ?? '') }].slice(-200);
    },

    setRescueLock(locked, reason = '') {
      batch(() => {
        rescueLocked.value = Boolean(locked);
        rescueReason.value =
          reason || 'Transfer failed verification. Keep the pedal powered and run Rescue.';
      });
    },

    openConfirmModal({ action, title, detailsText, token }) {
      confirmModal.value = {
        open: true,
        action: String(action || ''),
        title: String(title || 'Confirm Pedal Mutation'),
        detailsText: String(detailsText || ''),
        token: String(token || ''),
        checklist: { ...EMPTY_CHECKLIST },
      };
    },

    closeConfirmModal() {
      const cur = confirmModal.peek();
      if (!cur.open) return;
      confirmModal.value = { ...cur, open: false };
    },

    toggleModalCheck(key, checked) {
      const cur = confirmModal.peek();
      confirmModal.value = {
        ...cur,
        checklist: {
          ...cur.checklist,
          [key]: Boolean(checked),
        },
      };
    },
  };
}
