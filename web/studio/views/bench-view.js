/**
 * Studio Multi-Source Audition Bar — thin wrapper reusing Auditioner's exact
 * `sourceBarView` (Play/Pause `#masterPauseBtn`, BPM/Tap, integrated `▶/■` tab
 * layer toggles, Synth/Drum balance, and compact collapsible source drawer).
 */

import { STUDIO_SOURCE_TABS } from '../../js/core/constants.js';
import { sourceBarView } from '../../js/views/source-bar-view.js';

export const studioBenchView = ({ stores, actions }) =>
  sourceBarView({
    stores,
    actions,
    id: 'studioBenchBar',
    extraClass: 'studio-bench-bar',
    tabs: STUDIO_SOURCE_TABS,
    samplesSignal: stores.project.samples,
    includeTestSignals: true,
    compactSignal: stores.nav.benchCompact,
    onToggleCompact: (collapsed) => stores.nav.setBenchCompact(collapsed),
  });

