/**
 * Serverless Browser Faust DSP Engine for GitHub Pages Studio:
 *  - Client-side Zoom MS Plus allowlist & hardware constraint linter (`lintZoomFaustDsp`)
 *  - Browser Faust compilation via `@grame/faustwasm` (`compileBrowserFaust`)
 *  - Automated 4-check OfflineAudioContext DSP test suite (`runBrowserDspTests`)
 *  - Paste-ready AI Agent authoring prompt generator (`buildAgentAuthoringPrompt`)
 *  - Client-side `.dsp` and 1-bit PNG icon download helpers
 */

// Keep in sync with Containerfile's Debian Trixie `faust` (2.79.3).
const FAUSTWASM_CDN_ESM =
  'https://cdn.jsdelivr.net/npm/@grame/faustwasm@0.10.0/dist/esm/index.js';
const FAUSTWASM_CDN_LIB =
  'https://cdn.jsdelivr.net/npm/@grame/faustwasm@0.10.0/libfaust-wasm/libfaust-wasm.js';

let faustRuntimePromise = null;

function isPowerOfTwo(n) {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

/**
 * Fast static Zoom MS Plus allowlist & hardware constraint linter.
 */
export function lintZoomFaustDsp(dspCode) {
  const code = String(dspCode || '');
  const stripped = code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');

  const errors = [];
  const warnings = [];

  // 1. Blocked imports
  const importRe = /import\s*\(\s*"([^"]+)"\s*\)/g;
  let m;
  while ((m = importRe.exec(stripped)) !== null) {
    const lib = m[1].trim();
    if (lib !== 'stdfaust.lib' && lib !== 'pedal.lib') {
      errors.push(`Disallowed import("${lib}") — only stdfaust.lib and pedal.lib are permitted.`);
    }
  }

  // 2. Blocked constructs
  const blockedPatterns = [
    [/\b[hv]bargraph\s*\(/, 'hbargraph/vbargraph is not supported on Zoom MS Plus hardware.'],
    [/\b(ffunction|fvariable|fconstant)\b/, 'Raw C FFI (ffunction/fvariable/fconstant) is blocked.'],
    [/\b(pm|ho|sy|dx|wd|wa)\.[A-Za-z_]/, 'Blocked Faust library namespace (pm/ho/sy/dx/wd/wa).'],
    [/\bve\.klonCentaur\b/, 've.klonCentaur uses Wave Digital Filters and fails TI cl6x.'],
    [
      /\bre\.(stereo_freeverb|mono_freeverb|zita_rev1_stereo|jpverb|satrev|kb_rom_rev1)\b/,
      'Blocked heavy reverb (exceeds C674x state/SDRAM caps). Use re.dattorro_rev, re.jcrev, or pd_freeverb.',
    ],
  ];
  for (const [re, msg] of blockedPatterns) {
    if (re.test(stripped)) errors.push(msg);
  }

  // 3. Non-power-of-two delay buffer sizes
  const delayRe = /\bde\.f?delay[123]?\s*\(\s*(\d+)\s*,/g;
  while ((m = delayRe.exec(stripped)) !== null) {
    const n = Number(m[1]);
    if (!isPowerOfTwo(n)) {
      errors.push(
        `Non-power-of-two delay size de.delay(${n}, ...) emits integer modulo CALLP on C674x. Use a power of two (e.g. 1024, 2048, 4096, 8192, 16384, 32768).`
      );
    }
  }

  // 4. UI parameter count (1..10)
  const uiMatches = stripped.match(/\b(hslider|vslider|nentry|checkbox|button)\s*\(/g) || [];
  const paramCount = uiMatches.length;
  if (paramCount === 0) {
    errors.push('Effect defines 0 UI controls. Zoom .ZD2 scaffold requires 1 to 10 controls.');
  } else if (paramCount > 10) {
    errors.push(`Effect defines ${paramCount} UI controls (maximum is 10 on MS Plus).`);
  }

  // 5. Recommended headers
  if (!/declare\s+name\s+"/.test(stripped)) {
    warnings.push('Missing `declare name "...";` header.');
  }
  if (!/declare\s+(zd2_filename|filename)\s+"/.test(stripped)) {
    warnings.push('Missing `declare zd2_filename "XX...";` 8-character module filename.');
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    paramCount,
  };
}

/**
 * Inline `import("pedal.lib");` so browser faustwasm compiles identically without FS mount quirks.
 */
export function prepareBrowserDspSource(dspCode, pedalLibCode = '') {
  const code = String(dspCode || '');
  if (!pedalLibCode || !/import\s*\(\s*"zoom\.lib"\s*\)\s*;/.test(code)) {
    return code;
  }
  return code.replace(
    /import\s*\(\s*"zoom\.lib"\s*\)\s*;/g,
    `// --- inlined pedal.lib ---\n${pedalLibCode}\n// --- end pedal.lib ---\n`
  );
}

/**
 * Flatten `@grame/faustwasm` JSON UI tree into Studio parameter descriptors.
 */
export function extractFaustParams(uiTree = []) {
  const params = [];
  function walk(items) {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      if (Array.isArray(item.items)) {
        walk(item.items);
        continue;
      }
      if (
        item.type === 'hslider' ||
        item.type === 'vslider' ||
        item.type === 'nentry' ||
        item.type === 'checkbox' ||
        item.type === 'button'
      ) {
        const min = Number.isFinite(item.min) ? item.min : 0;
        const max = Number.isFinite(item.max) ? item.max : 1;
        const init = Number.isFinite(item.init) ? item.init : min;
        const step = Number.isFinite(item.step) && item.step > 0 ? item.step : 1;
        const meta = Object.assign({}, ...(item.meta || []));
        const idx = params.length;
        params.push({
          index: idx,
          slot: 5 + idx,
          name: item.label || `Param${idx + 1}`,
          address: item.address,
          min,
          max,
          default: init,
          step,
          unit: meta.unit || '',
          explanation: meta.tooltip || '',
          curve: meta.curve || '',
        });
      }
    }
  }
  walk(uiTree);
  return params;
}

async function loadFaustWasmRuntime() {
  if (!faustRuntimePromise) {
    faustRuntimePromise = (async () => {
      const mod = await import(/* @vite-ignore */ FAUSTWASM_CDN_ESM);
      const {
        instantiateFaustModuleFromFile,
        LibFaust,
        FaustCompiler,
        FaustMonoDspGenerator,
      } = mod;
      const faustModule = await instantiateFaustModuleFromFile(FAUSTWASM_CDN_LIB);
      const libFaust = new LibFaust(faustModule);
      const compiler = new FaustCompiler(libFaust);
      return { compiler, FaustMonoDspGenerator };
    })().catch((err) => {
      faustRuntimePromise = null;
      throw err;
    });
  }
  return faustRuntimePromise;
}

/**
 * Compile Faust `.dsp` directly in the browser via `@grame/faustwasm` and return an AudioWorkletNode.
 */
export async function compileBrowserFaust(dspCode, audioCtx, { pedalLibCode = '', dspName = 'studio_draft' } = {}) {
  const lint = lintZoomFaustDsp(dspCode);
  if (!lint.ok) {
    return {
      ok: false,
      stage: 'allowlist',
      message: lint.errors.join('\n'),
      suggestion: 'See Reference (reference.html) or llms-full.txt for supported Zoom MS Plus Faust constructs.',
    };
  }

  const { compiler, FaustMonoDspGenerator } = await loadFaustWasmRuntime();
  const source = prepareBrowserDspSource(dspCode, pedalLibCode);
  const safeName = String(dspName || 'studio_draft').replace(/[^A-Za-z0-9_]/g, '_') || 'studio_draft';
  const gen = new FaustMonoDspGenerator();

  try {
    const compiled = await gen.compile(compiler, safeName, source, '-ftz 2');
    if (!compiled) {
      return {
        ok: false,
        stage: 'faust',
        message: compiler.getErrorMessage?.() || 'Faust WASM compilation failed.',
      };
    }
    const node = await gen.createNode(audioCtx, safeName);
    if (!node) {
      return {
        ok: false,
        stage: 'worklet',
        message: 'Could not instantiate Faust AudioWorkletNode.',
      };
    }
    const dspMeta = typeof node.getJSON === 'function' ? JSON.parse(node.getJSON()) : {};
    const params = extractFaustParams(dspMeta.ui || []);
    return {
      ok: true,
      node,
      params,
      dspMeta,
      lintWarnings: lint.warnings,
    };
  } catch (err) {
    return {
      ok: false,
      stage: 'faust',
      message: String(err?.message || err),
    };
  }
}

/**
 * Run a 4-check automated DSP test suite in the browser using OfflineAudioContext + faustwasm.
 */
export async function runBrowserDspTests(dspCode, { pedalLibCode = '', dspName = 'studio_test' } = {}) {
  const lint = lintZoomFaustDsp(dspCode);
  const checks = [
    {
      name: 'Zoom Allowlist & Constraints',
      status: lint.ok ? 'pass' : 'fail',
      detail: lint.ok
        ? `Allowed (${lint.paramCount} UI param${lint.paramCount === 1 ? '' : 's'}${lint.warnings.length ? `; ${lint.warnings.join(' ')}` : ''})`
        : lint.errors.join(' | '),
    },
  ];
  if (!lint.ok) {
    return {
      ok: true,
      passed: false,
      summary: 'FAIL (allowlist)',
      metrics: [`${lint.paramCount} params`, 'Allowlist blocked'],
      checks,
    };
  }

  const sr = 44100;
  const durSec = 0.75;
  const nFrames = Math.round(sr * durSec);
  const OfflineCtx = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!OfflineCtx) {
    return {
      ok: false,
      error: 'OfflineAudioContext is not available in this browser.',
    };
  }

  // Render helper
  const renderThroughFaust = async (fillInputFn, paramOverrideFn = null) => {
    const offCtx = new OfflineCtx(2, nFrames, sr);
    const compiled = await compileBrowserFaust(dspCode, offCtx, { pedalLibCode, dspName });
    if (!compiled.ok) {
      throw new Error(compiled.message || 'Faust compile error');
    }
    const buf = offCtx.createBuffer(2, nFrames, sr);
    fillInputFn(buf.getChannelData(0), buf.getChannelData(1), sr);
    const src = offCtx.createBufferSource();
    src.buffer = buf;
    if (paramOverrideFn) paramOverrideFn(compiled.node, compiled.params);
    src.connect(compiled.node);
    compiled.node.connect(offCtx.destination);
    src.start(0);
    const rendered = await offCtx.startRendering();
    return { rendered, params: compiled.params };
  };

  try {
    // 1. Silence stability
    const { rendered: silBuf, params } = await renderThroughFaust(() => {});
    const sL = silBuf.getChannelData(0);
    const sR = silBuf.getChannelData(1);
    let silNan = 0;
    let silMax = 0;
    let silSum = 0;
    for (let i = 0; i < sL.length; i++) {
      const a = sL[i];
      const b = sR[i];
      if (!Number.isFinite(a) || !Number.isFinite(b)) silNan++;
      else {
        silMax = Math.max(silMax, Math.abs(a), Math.abs(b));
        silSum += a + b;
      }
    }
    const silDc = Math.abs(silSum / (2 * sL.length));
    const silOk = silNan === 0 && silMax < 0.05 && silDc < 0.01;
    checks.push({
      name: 'Silence Stability',
      status: silOk ? 'pass' : 'fail',
      detail: `NaN/Inf=${silNan}, peak=${silMax.toFixed(5)}, DC=${silDc.toFixed(5)}`,
    });

    // 2. Gain Staging & Headroom (0.24 RMS nominal bus)
    let inRmsAcc = 0;
    const { rendered: toneBuf } = await renderThroughFaust((chL, chR, rate) => {
      const amp = 0.24 * Math.SQRT2;
      for (let i = 0; i < chL.length; i++) {
        const v = amp * (0.7 * Math.sin((2 * Math.PI * 330 * i) / rate) + 0.3 * Math.sin((2 * Math.PI * 110 * i) / rate));
        chL[i] = v;
        chR[i] = v;
        inRmsAcc += v * v;
      }
    });
    const inRms = Math.sqrt(inRmsAcc / nFrames);
    const tL = toneBuf.getChannelData(0);
    const tR = toneBuf.getChannelData(1);
    const skip = Math.floor(nFrames * 0.2);
    let outRmsAcc = 0;
    let outPeak = 0;
    let clipCount = 0;
    let diffAcc = 0;
    for (let i = skip; i < nFrames; i++) {
      const a = tL[i];
      const b = tR[i];
      outRmsAcc += 0.5 * (a * a + b * b);
      outPeak = Math.max(outPeak, Math.abs(a), Math.abs(b));
      if (Math.abs(a) >= 0.999 || Math.abs(b) >= 0.999) clipCount++;
      const ref = 0.24 * Math.SQRT2 * (0.7 * Math.sin((2 * Math.PI * 330 * i) / sr) + 0.3 * Math.sin((2 * Math.PI * 110 * i) / sr));
      diffAcc += (a - ref) * (a - ref);
    }
    const evalN = nFrames - skip;
    const outRms = Math.sqrt(outRmsAcc / evalN);
    const gainDb = 20 * Math.log10(Math.max(1e-6, outRms) / Math.max(1e-6, inRms));
    const clipPct = (clipCount / evalN) * 100;
    const gainOk = outPeak < 1.0 && gainDb > -18 && gainDb < 18 && clipPct < 1.0;
    checks.push({
      name: 'Gain Staging & Headroom (0.24 RMS)',
      status: gainOk ? 'pass' : 'warn',
      detail: `gain=${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)} dB, peak=${outPeak.toFixed(3)}, clip=${clipPct.toFixed(2)}%`,
    });

    // 3. Signal Processing & Audibility
    const diffRms = Math.sqrt(diffAcc / evalN);
    const audibleOk = outRms > 0.005 && diffRms > 1e-4;
    checks.push({
      name: 'Signal Processing & Audibility',
      status: audibleOk ? 'pass' : 'warn',
      detail: `outRMS=${outRms.toFixed(3)}, deltaRMS=${diffRms.toFixed(4)}`,
    });

    // 4. Parameter Max-Range Sweep Stability
    const { rendered: maxBuf } = await renderThroughFaust(
      (chL, chR, rate) => {
        for (let i = 0; i < chL.length; i++) {
          const v = 0.2 * Math.sin((2 * Math.PI * 220 * i) / rate);
          chL[i] = v;
          chR[i] = v;
        }
      },
      (node, pList) => {
        for (const p of pList) {
          if (p.address && typeof node.setParamValue === 'function') {
            node.setParamValue(p.address, p.max);
          }
        }
      }
    );
    const mL = maxBuf.getChannelData(0);
    let maxNan = 0;
    let maxPk = 0;
    for (let i = 0; i < mL.length; i++) {
      if (!Number.isFinite(mL[i])) maxNan++;
      else maxPk = Math.max(maxPk, Math.abs(mL[i]));
    }
    const sweepOk = maxNan === 0 && maxPk < 4.0;
    checks.push({
      name: 'Parameter Sweep Stability',
      status: sweepOk ? 'pass' : 'fail',
      detail: `All ${params.length} params @ max: NaN=${maxNan}, peak=${maxPk.toFixed(3)}`,
    });

    const passed = checks.every((c) => c.status !== 'fail');
    return {
      ok: true,
      passed,
      summary: passed ? `PASS (${checks.length} browser checks)` : 'FAIL (browser checks)',
      metrics: [
        `${params.length} params`,
        `Gain ${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)} dB`,
        `Peak ${outPeak.toFixed(2)}`,
        'Browser WASM',
      ],
      checks,
    };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

/**
 * Generate a paste-ready AI agent authoring prompt pointing to the full spec & current draft.
 */
export function buildAgentAuthoringPrompt({
  baseUrl = '',
  name = '',
  filename = '',
  dspCode = '',
  diagnostic = null,
} = {}) {
  const origin =
    baseUrl ||
    (typeof window !== 'undefined'
      ? new URL('./', window.location.href).href
      : 'https://nealstewart.github.io/zoom-faust-fx/');

  const lines = [
    'Write a Zoom MS-70CDR+ (MS Plus) audio effect in Faust DSP (.dsp) that I can paste directly into the Zoom Faust FX Studio editor box.',
    '',
    '## Authoritative Spec & Library Docs (read these first if you can fetch URLs):',
    `- Full Authoring Manual: ${origin}llms-full.txt`,
    `- Structured JSON Spec: ${origin}dist/studio/faust-spec.json`,
    `- pedal.lib Source: ${origin}dist/studio/pedal.lib`,
    '',
    '## Hard Constraints (TI TMS320C674x / MS Plus):',
    '- Single self-contained .dsp file using only `import("stdfaust.lib");` and optionally `import("pedal.lib");`.',
    '- Include `declare name`, `declare zd2_filename "XX..."` (8 chars), `declare zd2_id "0700xxxx"`, `declare version "1.00"`, `declare zd2_display`, `declare zd2_badge` (2 chars), and `declare description`.',
    '- 1 to 10 UI controls (`hslider`, `nentry`, `checkbox`) with order tags `[1]..[10]`, `[unit:...]`, `[curve:stock_vol]` on Level (default 80 = unity), `[tooltip:...]`, and `: si.smoo` on continuous knobs.',
    '- Mono `process(x)` or stereo `process(l, r)` at 44.1 kHz, unity-calibrated around ~0.25 RMS nominal bus, with `fi.dcblocker` after nonlinear stages.',
    '- Power-of-two buffer sizes ONLY for `de.delay(N, ...)` / `de.fdelay(N, ...)` (e.g. 1024, 2048, 4096, 8192, 16384, 32768).',
    '- NO `hbargraph`/`vbargraph`, NO `ffunction`/`fvariable`/`fconstant`, NO `pm.*`/`ho.*`/`sy.*`/`dx.*`/`wd.*`/`wa.*`/`ve.klonCentaur`, and NO `re.stereo_freeverb`/`re.zita_rev1_stereo`/`re.jpverb` (use `re.dattorro_rev`, `re.jcrev`, or `pd_freeverb`).',
    '- Keep state <= 188 B and SDRAM <= 529,200 B.',
  ];

  if (diagnostic?.message) {
    lines.push(
      '',
      '## Fix This Compiler / Linter Diagnostic:',
      `[${diagnostic.stage || 'error'}] ${diagnostic.message}`
    );
  }

  if (dspCode && dspCode.trim()) {
    lines.push(
      '',
      `## Current Draft (${name || 'MyEffect'} / ${filename || 'XXEFFECT'}):`,
      '```faust',
      dspCode.trim(),
      '```'
    );
  }

  lines.push('', 'Return ONLY the complete, ready-to-paste `.dsp` code block.');
  return lines.join('\n');
}

/**
 * Trigger a client-side file download (Blob -> <a download>).
 */
export function downloadTextFile(filename, content, mime = 'text/plain;charset=utf-8') {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Export the 32x32 1-bit icon bitmap as a crisp monochrome PNG matching `pixel_icons.py` (`draw_chassis`):
 *   - Top (y0..y0+33 scaled): intentionally blank for MS-70CDR+ OS-rendered knobs
 *   - Middle (y0+35..y0+48 scaled): blank/title band below OS knobs
 *   - Bottom (ax0..ax1, ay0..ay1): crisp 1-bit artwork safe from OS knobs
 */
export function downloadIconPng(bitmap, filename, width = 72, height = 97) {
  if (typeof document === 'undefined' || !Array.isArray(bitmap)) return;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const sc = width / 72;
  const scY = height / 97;
  const pad = Math.max(1, Math.round(2 * sc));
  const r = Math.max(3, Math.round(4 * sc));
  const x0 = pad;
  const y0 = pad;
  const bw = width - 1 - pad * 2;
  const bh = height - 1 - pad * 2;

  // White LCD background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Rounded stompbox chassis border (matches pixel_icons.py draw_chassis)
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(1, Math.round(1.5 * sc));
  ctx.beginPath();
  ctx.moveTo(x0 + r, y0);
  ctx.lineTo(x0 + bw - r, y0);
  ctx.quadraticCurveTo(x0 + bw, y0, x0 + bw, y0 + r);
  ctx.lineTo(x0 + bw, y0 + bh - r);
  ctx.quadraticCurveTo(x0 + bw, y0 + bh, x0 + bw - r, y0 + bh);
  ctx.lineTo(x0 + r, y0 + bh);
  ctx.quadraticCurveTo(x0, y0 + bh, x0, y0 + bh - r);
  ctx.lineTo(x0, y0 + r);
  ctx.quadraticCurveTo(x0, y0, x0 + r, y0);
  ctx.closePath();
  ctx.stroke();

  // Bottom safe artwork box (ax0=x0+5, ay0=y0+49, ax1=x1-5, ay1=y1-4 scaled)
  const ax0 = x0 + Math.round(5 * sc);
  const ay0 = y0 + Math.round(49 * scY);
  const ax1 = width - 1 - pad - Math.round(5 * sc);
  const ay1 = height - 1 - pad - Math.round(4 * scY);
  const boxW = ax1 - ax0;
  const boxH = ay1 - ay0;
  const bmpH = Array.isArray(bitmap[0]) ? bitmap.length : 32;
  const bmpW = Array.isArray(bitmap[0]) ? bitmap[0].length : 32;
  const cell = Math.max(1, Math.floor(Math.min(boxW / bmpW, boxH / bmpH)));
  const artW = cell * bmpW;
  const artH = cell * bmpH;
  const ox = ax0 + Math.floor((boxW - artW) / 2);
  const oy = ay0 + Math.floor((boxH - artH) / 2);

  ctx.fillStyle = '#000000';
  for (let y = 0; y < bmpH; y++) {
    for (let x = 0; x < bmpW; x++) {
      const bit = Array.isArray(bitmap[y]) ? bitmap[y][x] : bitmap[y * bmpW + x];
      if (bit) {
        ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
      }
    }
  }

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}
