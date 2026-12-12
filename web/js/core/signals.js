/**
 * Minimal Glitch-Free Local Signals Runtime (~160 lines, zero dependencies):
 *  - `signal(initialValue)`: reactive state cell (`.value` getter/setter, `.peek()`, `.subscribe(fn)`)
 *  - `readonly(sig)`: read-only projection enforcing action-method-only mutations outside stores
 *  - `computed(fn)`: lazy, diamond-safe memoized derived signal (recomputes only when upstream
 *    versions changed and propagates only when `!Object.is(prev, next)`)
 *  - `effect(fn)`: eager reactive side-effect runner with cleanup return & `dispose()`
 *  - `batch(fn)`: coalesces multiple signal writes into a single post-batch effect flush
 *  - `untracked(fn)`: reads signals without subscribing the enclosing `computed` or `effect`
 *  - `effectScope()`: groups effects created within `scope.run(fn)` for deterministic disposal
 */

export const SIGNAL_BRAND = Symbol('signal');

let activeConsumer = null;
let activeScope = null;
let batchDepth = 0;
let flushing = false;
const pendingEffects = [];

function trackDependency(producer) {
  if (activeConsumer !== null) {
    activeConsumer._recordDep(producer);
  }
}

function flushEffects() {
  if (batchDepth > 0 || flushing) return;
  flushing = true;
  let iterations = 0;
  try {
    while (pendingEffects.length > 0) {
      if (++iterations > 1000) {
        pendingEffects.length = 0;
        throw new Error('Infinite reactive signal effect cycle detected');
      }
      const eff = pendingEffects.shift();
      eff._run();
    }
  } finally {
    flushing = false;
  }
}

export function batch(fn) {
  batchDepth++;
  try {
    return fn();
  } finally {
    batchDepth--;
    if (batchDepth === 0) {
      flushEffects();
    }
  }
}

export function untracked(fn) {
  const prev = activeConsumer;
  activeConsumer = null;
  try {
    return fn();
  } finally {
    activeConsumer = prev;
  }
}

export function isSignal(val) {
  return Boolean(val && val[SIGNAL_BRAND] === true);
}

class SignalNode {
  constructor(initialValue) {
    this[SIGNAL_BRAND] = true;
    this._value = initialValue;
    this._version = 0;
    this._subs = new Set();
  }

  peek() {
    return this._value;
  }

  get value() {
    trackDependency(this);
    return this._value;
  }

  set value(nextValue) {
    if (Object.is(this._value, nextValue)) return;
    this._value = nextValue;
    this._version++;
    if (this._subs.size === 0) return;
    batch(() => {
      for (const sub of Array.from(this._subs)) {
        sub._notify();
      }
    });
  }

  subscribe(fn) {
    return effect(() => {
      fn(this.value);
    });
  }
}

class ComputedNode {
  constructor(computeFn) {
    this[SIGNAL_BRAND] = true;
    this._fn = computeFn;
    this._value = undefined;
    this._hasValue = false;
    this._version = 0;
    this._dirty = true;
    this._computing = false;
    this._deps = new Map(); // producer -> seenVersion
    this._subs = new Set();
  }

  _recordDep(producer) {
    if (!this._deps.has(producer)) {
      producer._subs.add(this);
    }
    this._deps.set(producer, producer._version);
  }

  _clearDeps() {
    for (const dep of this._deps.keys()) {
      dep._subs.delete(this);
    }
    this._deps.clear();
  }

  _notify() {
    if (this._dirty) return;
    this._dirty = true;
    for (const sub of Array.from(this._subs)) {
      sub._notify();
    }
  }

  _depsChanged() {
    if (!this._hasValue) return true;
    for (const [dep, seenVersion] of this._deps.entries()) {
      if (typeof dep._refresh === 'function') {
        dep._refresh();
      }
      if (dep._version !== seenVersion) {
        return true;
      }
    }
    return false;
  }

  _refresh() {
    if (!this._dirty) return false;
    if (this._computing) {
      throw new Error('Cycle detected in computed signal');
    }
    if (!this._depsChanged()) {
      this._dirty = false;
      return false;
    }

    this._computing = true;
    const prevConsumer = activeConsumer;
    this._clearDeps();
    activeConsumer = this;
    let nextValue;
    try {
      nextValue = this._fn();
    } finally {
      activeConsumer = prevConsumer;
      this._computing = false;
    }

    this._dirty = false;
    if (!this._hasValue || !Object.is(this._value, nextValue)) {
      this._value = nextValue;
      this._hasValue = true;
      this._version++;
      return true;
    }
    return false;
  }

  peek() {
    this._refresh();
    return this._value;
  }

  get value() {
    trackDependency(this);
    this._refresh();
    return this._value;
  }

  subscribe(fn) {
    return effect(() => {
      fn(this.value);
    });
  }
}

class EffectNode {
  constructor(effectFn, scope) {
    this._fn = effectFn;
    this._scope = scope;
    this._deps = new Map();
    this._cleanup = null;
    this._disposed = false;
    this._queued = false;
    this._firstRun = true;
    if (scope) {
      scope._effects.add(this);
    }
  }

  _recordDep(producer) {
    if (!this._deps.has(producer)) {
      producer._subs.add(this);
    }
    this._deps.set(producer, producer._version);
  }

  _clearDeps() {
    for (const dep of this._deps.keys()) {
      dep._subs.delete(this);
    }
    this._deps.clear();
  }

  _runCleanup() {
    if (typeof this._cleanup === 'function') {
      const fn = this._cleanup;
      this._cleanup = null;
      untracked(fn);
    }
  }

  _shouldRun() {
    if (this._firstRun) return true;
    for (const [dep, seenVersion] of this._deps.entries()) {
      if (typeof dep._refresh === 'function') {
        dep._refresh();
      }
      if (dep._version !== seenVersion) {
        return true;
      }
    }
    return false;
  }

  _notify() {
    if (this._disposed || this._queued) return;
    this._queued = true;
    pendingEffects.push(this);
    flushEffects();
  }

  _run() {
    this._queued = false;
    if (this._disposed) return;
    if (!this._shouldRun()) return;

    this._runCleanup();
    this._clearDeps();
    this._firstRun = false;

    const prevConsumer = activeConsumer;
    activeConsumer = this;
    try {
      const cleanup = this._fn();
      this._cleanup = typeof cleanup === 'function' ? cleanup : null;
    } finally {
      activeConsumer = prevConsumer;
    }
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._queued = false;
    this._runCleanup();
    this._clearDeps();
    if (this._scope) {
      this._scope._effects.delete(this);
      this._scope = null;
    }
  }
}

export function signal(initialValue) {
  return new SignalNode(initialValue);
}

export function computed(computeFn) {
  return new ComputedNode(computeFn);
}

export function readonly(sig) {
  if (!isSignal(sig)) {
    throw new TypeError('readonly() expects a signal or computed');
  }
  return Object.freeze({
    [SIGNAL_BRAND]: true,
    get value() {
      return sig.value;
    },
    peek() {
      return sig.peek();
    },
    subscribe(fn) {
      return sig.subscribe(fn);
    },
  });
}

export function effect(effectFn) {
  const node = new EffectNode(effectFn, activeScope);
  node._run();
  return () => node.dispose();
}

export function effectScope() {
  const scope = {
    _effects: new Set(),
    _children: new Set(),
    _parent: activeScope,
    _disposed: false,
    run(fn) {
      if (scope._disposed) {
        throw new Error('Cannot run inside a disposed effectScope');
      }
      const prev = activeScope;
      activeScope = scope;
      try {
        return fn();
      } finally {
        activeScope = prev;
      }
    },
    dispose() {
      if (scope._disposed) return;
      scope._disposed = true;
      for (const child of Array.from(scope._children)) {
        child.dispose();
      }
      scope._children.clear();
      for (const eff of Array.from(scope._effects)) {
        eff.dispose();
      }
      scope._effects.clear();
      if (scope._parent) {
        scope._parent._children.delete(scope);
        scope._parent = null;
      }
    },
  };
  if (activeScope) {
    activeScope._children.add(scope);
  }
  return scope;
}
