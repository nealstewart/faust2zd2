/**
 * Zero-dependency ES Module test harness (runs identically in Browser & Node/Deno/Bun).
 * Includes `deepFreeze` to guarantee strict immutability across every reducer transition.
 */

export function deepFreeze(obj, seen = new WeakSet()) {
  if (obj === null || typeof obj !== 'object' || seen.has(obj)) return obj;
  if (ArrayBuffer.isView(obj) || obj instanceof ArrayBuffer) return obj;
  seen.add(obj);
  for (const key of Reflect.ownKeys(obj)) {
    deepFreeze(obj[key], seen);
  }
  return Object.freeze(obj);
}

export function assert(cond, msg = 'Assertion failed') {
  if (!cond) throw new Error(msg);
}

export function assertEqual(actual, expected, msg = '') {
  if (!Object.is(actual, expected)) {
    const prefix = msg ? `${msg}: ` : '';
    throw new Error(`${prefix}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

export function assertApprox(actual, expected, eps = 1e-4, msg = '') {
  if (typeof actual !== 'number' || Number.isNaN(actual) || Math.abs(actual - expected) > eps) {
    const prefix = msg ? `${msg}: ` : '';
    throw new Error(`${prefix}expected ~${expected} (±${eps}), got ${actual}`);
  }
}

export function assertDeepEqual(actual, expected, msg = '') {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) {
    const prefix = msg ? `${msg}: ` : '';
    throw new Error(`${prefix}expected ${b}, got ${a}`);
  }
}

const suites = [];
let currentSuite = null;

export function describe(name, fn) {
  const suite = { name, tests: [] };
  suites.push(suite);
  const prev = currentSuite;
  currentSuite = suite;
  try {
    fn();
  } finally {
    currentSuite = prev;
  }
}

export function it(name, fn) {
  if (!currentSuite) throw new Error('it() must be called inside describe()');
  currentSuite.tests.push({ name, fn });
}

export async function runAllTests() {
  const results = [];
  let passed = 0;
  let failed = 0;
  const t0 = performance.now();

  for (const suite of suites) {
    for (const test of suite.tests) {
      const start = performance.now();
      try {
        await test.fn();
        passed++;
        results.push({
          suite: suite.name,
          name: test.name,
          ok: true,
          ms: performance.now() - start,
        });
      } catch (err) {
        failed++;
        results.push({
          suite: suite.name,
          name: test.name,
          ok: false,
          ms: performance.now() - start,
          error: err?.stack || err?.message || String(err),
        });
      }
    }
  }

  return {
    passed,
    failed,
    total: passed + failed,
    durationMs: performance.now() - t0,
    results,
  };
}
