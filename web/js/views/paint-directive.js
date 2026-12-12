/**
 * Declarative `lit-html` element directives:
 *   - `paint(drawFn, data)`: calls `drawFn(canvas, data)` only when `data` changes (shallow-equal)
 *     and automatically repaints on resize / tab-visibility changes via `ResizeObserver`.
 *   - `syncValue(val)`: sets `input.value = val` only when `input.value !== val`, preserving
 *     mid-string cursor selection during live user typing.
 *   - `setInnerHtml(htmlStr)`: sets `element.innerHTML = htmlStr` only when `htmlStr` changes,
 *     used for single-pass syntax-highlighted `<pre>` overlays and parsed report cards.
 */

import { Directive, directive } from '../../vendor/lit-html/directive.js';
import { noChange } from '../../vendor/lit-html/lit-html.js';
import { shallowEqual } from '../core/fp.js';

class PaintDirective extends Directive {
  constructor(partInfo) {
    super(partInfo);
    this._canvas = null;
    this._drawFn = null;
    this._data = undefined;
    this._ro = null;
  }

  render() {
    return noChange;
  }

  update(part, [drawFn, data]) {
    const canvas = part.element;
    const sameCanvas = this._canvas === canvas;
    const sameDraw = this._drawFn === drawFn;
    const sameData = shallowEqual(this._data, data);

    this._drawFn = drawFn;
    this._data = data;

    if (!sameCanvas) {
      this._ro?.disconnect();
      this._canvas = canvas;
      if (typeof ResizeObserver !== 'undefined') {
        this._ro = new ResizeObserver(() => {
          if (this._canvas && this._drawFn) this._drawFn(this._canvas, this._data);
        });
        this._ro.observe(canvas);
      }
    }

    if (canvas && drawFn && (!sameCanvas || !sameDraw || !sameData)) {
      drawFn(canvas, data);
    }
    return noChange;
  }
}

class SyncValueDirective extends Directive {
  render() {
    return noChange;
  }

  update(part, [val]) {
    const str = String(val ?? '');
    if (part.element && part.element.value !== str) {
      part.element.value = str;
    }
    return noChange;
  }
}

class SetInnerHtmlDirective extends Directive {
  constructor(partInfo) {
    super(partInfo);
    this._el = null;
    this._html = undefined;
  }

  render() {
    return noChange;
  }

  update(part, [htmlStr]) {
    const str = String(htmlStr ?? '');
    if (part.element && (this._el !== part.element || this._html !== str)) {
      this._el = part.element;
      this._html = str;
      part.element.innerHTML = str;
    }
    return noChange;
  }
}

export const paint = directive(PaintDirective);
export const syncValue = directive(SyncValueDirective);
export const setInnerHtml = directive(SetInnerHtmlDirective);
