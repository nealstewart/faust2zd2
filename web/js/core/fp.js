/**
 * Zero-dependency functional primitives (shared across Auditioner, Studio IDE, and Reference):
 *  - pipe: left-to-right function composition
 *  - clamp: numeric clamping
 *  - shallowEqual: shallow object key/value Object.is comparison
 *  - memoizeLast: single-entry shallow-dependency memoizer
 */

export const pipe = (...fns) => (initialValue) =>
  fns.reduce((acc, fn) => fn(acc), initialValue);

export const clamp = (min, max, val) => Math.max(min, Math.min(max, val));

export const shallowEqual = (a, b) => {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const k = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(b, k) || !Object.is(a[k], b[k])) return false;
  }
  return true;
};

export const memoizeLast = (getDeps, compute) => {
  let prevDeps = null;
  let prevResult;
  return (...args) => {
    const deps = getDeps(...args);
    if (
      prevDeps &&
      deps.length === prevDeps.length &&
      deps.every((d, i) => Object.is(d, prevDeps[i]))
    ) {
      return prevResult;
    }
    prevDeps = deps;
    prevResult = compute(...args);
    return prevResult;
  };
};
