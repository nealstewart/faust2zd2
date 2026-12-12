/**
 * Fine-Grained Signals + `lit-html` Root Mount Shell (`mountSignalShell`),
 * shared across Auditioner, Studio IDE, and Reference.
 *
 * Wraps the mounted view tree in an `effectScope()` so every nested `watch()` / `paintSignal()`
 * directive is deterministically disposable via the returned `dispose()` handle.
 */

import { render } from '../../vendor/lit-html/lit-html.js';
import { effectScope } from '../core/signals.js';
import { watch } from './signal-directives.js';

export function mountSignalShell(root, viewFn, parentScope = null) {
  const runInScope = (fn) => {
    if (parentScope) {
      return parentScope.run(fn);
    }
    const ownScope = effectScope();
    ownScope.run(fn);
    return () => ownScope.dispose();
  };

  let part = null;
  const disposeOwn = runInScope(() => {
    part = render(watch(viewFn), root);
  });

  return () => {
    part?.setConnected?.(false);
    if (typeof disposeOwn === 'function') {
      disposeOwn();
    }
  };
}
