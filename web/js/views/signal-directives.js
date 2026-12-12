/**
 * Fine-Grained Reactive Signal Directives for `lit-html`:
 *  - `watch(sigOrFn)`: binds a Signal, Computed, or reactive `() => value | TemplateResult`
 *    directly to a single `ChildPart` or single-expression `AttributePart` / `PropertyPart` /
 *    `BooleanAttributePart` so signal updates mutate ONLY that DOM slot without re-rendering parents.
 *  - `paintSignal(drawFn, getDataFn)`: binds a `<canvas>` directly to a signal-reading `getDataFn()`,
 *    repainting only when `!shallowEqual(prev, next)` or when `ResizeObserver` fires.
 */

import { Directive, PartType, directive } from '../../vendor/lit-html/directive.js';
import { noChange } from '../../vendor/lit-html/lit-html.js';
import { shallowEqual } from '../core/fp.js';
import { effect, effectScope, isSignal } from '../core/signals.js';

class WatchDirective extends Directive {
  constructor(partInfo) {
    super(partInfo);
    if (
      partInfo.type === PartType.ATTRIBUTE &&
      Array.isArray(partInfo.strings) &&
      partInfo.strings.length > 2
    ) {
      throw new Error('watch() in attributes must wrap the entire attribute expression');
    }
    this._partType = partInfo.type;
    this._source = undefined;
    this._part = null;
    this._scope = null;
    this._wasConnected = false;
  }

  _dispose() {
    if (this._scope) {
      this._scope.dispose();
      this._scope = null;
    }
  }

  // Called automatically by lit-html when a directive in a part is replaced
  _$AO(isConnected) {
    if (!isConnected) {
      this._dispose();
    }
  }

  _isDetached() {
    const part = this._part;
    if (!part) return true;
    if (this._partType === PartType.CHILD) {
      const start = part.startNode;
      if (start && !start.parentNode) return true;
      if (start && start.isConnected) {
        this._wasConnected = true;
      } else if (this._wasConnected) {
        return true;
      }
      return false;
    }
    const el = part.element;
    if (!el) return true;
    if (el.isConnected) {
      this._wasConnected = true;
    } else if (this._wasConnected) {
      return true;
    }
    return false;
  }

  render(source) {
    return isSignal(source) ? source.peek() : source();
  }

  update(part, [source]) {
    if (this._part === part && this._source === source && this._scope) {
      return noChange;
    }

    this._dispose();
    this._part = part;
    this._source = source;
    this._wasConnected =
      this._partType === PartType.CHILD
        ? Boolean(part.startNode?.isConnected)
        : Boolean(part.element?.isConnected);

    const getter = isSignal(source) ? () => source.value : source;
    const scope = effectScope();
    this._scope = scope;

    let initialValue;
    let syncing = true;
    scope.run(() => {
      effect(() => {
        if (!syncing && this._isDetached()) {
          this._dispose();
          return;
        }
        const val = getter();
        if (syncing) {
          initialValue = val;
        } else {
          part._$AI(val, this);
        }
      });
    });
    syncing = false;
    return initialValue;
  }
}

class PaintSignalDirective extends Directive {
  constructor(partInfo) {
    super(partInfo);
    this._canvas = null;
    this._drawFn = null;
    this._getData = null;
    this._lastData = undefined;
    this._hasData = false;
    this._disposeEffect = null;
    this._ro = null;
    this._wasConnected = false;
  }

  _dispose() {
    if (this._disposeEffect) {
      this._disposeEffect();
      this._disposeEffect = null;
    }
    if (this._ro) {
      this._ro.disconnect();
      this._ro = null;
    }
  }

  _$AO(isConnected) {
    if (!isConnected) {
      this._dispose();
    }
  }

  render() {
    return noChange;
  }

  update(part, [drawFn, getData]) {
    const canvas = part.element;
    if (
      this._canvas === canvas &&
      this._drawFn === drawFn &&
      this._getData === getData &&
      this._disposeEffect
    ) {
      return noChange;
    }

    this._dispose();
    this._canvas = canvas;
    this._drawFn = drawFn;
    this._getData = getData;
    this._hasData = false;
    this._wasConnected = Boolean(canvas?.isConnected);

    if (canvas && typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => {
        if (this._canvas && this._drawFn && this._hasData) {
          this._drawFn(this._canvas, this._lastData);
        }
      });
      this._ro.observe(canvas);
    }

    let first = true;
    this._disposeEffect = effect(() => {
      if (!first && canvas) {
        if (canvas.isConnected) {
          this._wasConnected = true;
        } else if (this._wasConnected) {
          this._dispose();
          return;
        }
      }
      const data = isSignal(getData) ? getData.value : getData();
      if (!this._hasData || !shallowEqual(this._lastData, data)) {
        this._lastData = data;
        this._hasData = true;
        if (canvas && drawFn) {
          drawFn(canvas, data);
        }
      }
      first = false;
    });

    return noChange;
  }
}

export const watch = directive(WatchDirective);
export const paintSignal = directive(PaintSignalDirective);
