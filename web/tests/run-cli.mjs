/**
 * CLI test runner entry for Node.js / Deno / Bun (`node web/tests/run-cli.mjs`).
 * Runs all pure non-DOM suites (Store, DSP Params, Auditioner Reducer & Effects,
 * Studio Reducer & Effects, Reference Allowlist, Highlighters, Report Parser, WebMIDI).
 * For full DOM + `lit-html` view/directive/gesture tests, open `/tests.html`.
 */

import { runAllTests } from './test-harness.js';
import './signals-and-auditioner.test.js';
import './auditioner-effects.test.js';
import './studio-and-reference.test.js';

const report = await runAllTests();
for (const r of report.results) {
  const icon = r.ok ? '✓' : '✕';
  console.log(`${icon} [${r.suite}] ${r.name} (${r.ms.toFixed(1)} ms)`);
  if (!r.ok && r.error) console.error(r.error);
}
console.log(`\n${report.passed}/${report.total} passed (${report.durationMs.toFixed(1)} ms)`);
if (report.failed > 0 && typeof process !== 'undefined') process.exitCode = 1;
