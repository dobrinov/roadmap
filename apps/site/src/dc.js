// Renders a Claude Design page (`*.dc.html`) with React, so the landing page can be
// edited in that format and served as a plain static site.
//
// The format: markup inside <x-dc> with `{{ dotted.path }}` holes, <sc-if value> and
// <sc-for list as> blocks, <helmet> for head content, and a <script type="text/x-dc">
// that defines `class Component extends DCLogic` whose renderVals() supplies the holes.
import { Component as ReactComponent, createElement, Fragment } from 'react';

const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
const ONLY_HOLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;

const EVENTS = {};
for (const n of ['Click', 'Change', 'Input', 'KeyDown', 'KeyUp', 'Wheel', 'TouchStart', 'TouchEnd', 'TouchMove',
  'PointerDown', 'PointerMove', 'PointerUp', 'PointerLeave', 'PointerEnter', 'MouseEnter', 'MouseLeave', 'Focus', 'Blur', 'Submit']) {
  EVENTS['on' + n.toLowerCase()] = 'on' + n;
}
const RENAME = {
  class: 'className', for: 'htmlFor', tabindex: 'tabIndex', readonly: 'readOnly', maxlength: 'maxLength',
  autocomplete: 'autoComplete', autofocus: 'autoFocus', spellcheck: 'spellCheck', colspan: 'colSpan', rowspan: 'rowSpan',
};
const BOOL = new Set(['checked', 'disabled', 'readOnly', 'autoFocus', 'hidden', 'open']);
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

/** The base class page scripts extend: React-like state with merging setState. */
export class DCLogic {
  constructor(props) { this.props = props; this.state = {}; this.__rerender = null; }
  setState(patch) {
    const p = typeof patch === 'function' ? patch(this.state, this.props) : patch;
    this.state = Object.assign({}, this.state, p);
    if (this.__rerender) this.__rerender();
  }
}

function lookup(path, scope) {
  if (path === 'true') return true;
  if (path === 'false') return false;
  if (path === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
  let v = scope;
  for (const k of path.split('.')) { if (v == null) return undefined; v = v[k]; }
  return v;
}

const fill = (text, scope) => text.replace(HOLE, (_, p) => { const v = lookup(p, scope); return v == null || v === false ? '' : String(v); });

function styleObject(css) {
  const o = {};
  for (const decl of css.split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim(), val = decl.slice(i + 1).trim();
    if (!prop || !val) continue;
    o[prop.startsWith('--') ? prop : camel(prop.replace(/^-ms-/, 'ms-').replace(/^-(webkit|moz)-/, (m, v) => v[0].toUpperCase() + v.slice(1) + '-'))] = val;
  }
  return o;
}

function props(el, scope, inSvg, key) {
  const out = { key };
  for (const { name, value } of Array.from(el.attributes)) {
    if (name.startsWith('hint-')) continue;
    const m = ONLY_HOLE.exec(value);
    let v = m ? lookup(m[1], scope) : value.includes('{{') ? fill(value, scope) : value;
    let n = EVENTS[name] || RENAME[name] || name;
    if (inSvg && !name.startsWith('aria-') && !name.startsWith('data-') && name.includes('-')) n = camel(name);
    if (n === 'style') { out.style = typeof v === 'string' ? styleObject(v) : v; continue; }
    if (BOOL.has(n)) { out[n] = m ? !!v : true; continue; }
    if (v == null || v === false) continue;
    if (v === true) v = n.startsWith('aria-') ? 'true' : '';
    out[n] = v;
  }
  // Inputs with a value but no handler would be read-only in React.
  if (el.localName === 'input' && 'value' in out && !out.onChange) { out.defaultValue = out.value; delete out.value; }
  if (el.localName === 'input' && 'checked' in out && !out.onChange) { out.defaultChecked = out.checked; delete out.checked; }
  return out;
}

function children(node, scope, inSvg) {
  const out = [];
  node.childNodes.forEach((c, i) => { const r = build(c, scope, inSvg, i); if (r != null) out.push(r); });
  return out;
}

function build(node, scope, inSvg, key) {
  if (node.nodeType === 3) {
    const t = node.nodeValue;
    if (!t.includes('{{')) return t;
    return fill(t, scope);
  }
  if (node.nodeType !== 1) return null;
  const tag = node.localName;
  if (tag === 'sc-if') {
    const m = ONLY_HOLE.exec(node.getAttribute('value') || '');
    return m && lookup(m[1], scope) ? createElement(Fragment, { key }, ...children(node, scope, inSvg)) : null;
  }
  if (tag === 'sc-for') {
    const m = ONLY_HOLE.exec(node.getAttribute('list') || '');
    const list = (m && lookup(m[1], scope)) || [];
    const as = node.getAttribute('as') || 'item';
    // key="field" keys each item by item[field], so an item keeps its elements when the list changes shape
    const by = node.getAttribute('key');
    return createElement(Fragment, { key }, ...list.map((item, i) =>
      createElement(Fragment, { key: by && item && item[by] != null ? 'k:' + item[by] : i }, ...children(node, Object.assign(Object.create(scope), { [as]: item }), inSvg))));
  }
  const svg = inSvg || tag === 'svg';
  const kids = children(node, scope, svg);
  return createElement(node.tagName.includes('-') || svg ? node.tagName : tag, props(node, scope, svg, key), ...(kids.length ? kids : []));
}

/**
 * Parses a `.dc.html` source. Returns the head markup (from <helmet>) and a React
 * component that renders the page.
 */
export function loadPage(source, props = {}) {
  const doc = new DOMParser().parseFromString(source, 'text/html');
  const xdc = doc.querySelector('x-dc');
  const helmet = xdc.querySelector('helmet');
  const head = helmet ? helmet.innerHTML : '';
  if (helmet) helmet.remove();
  const script = doc.querySelector('script[type="text/x-dc"]');
  const defaults = {};
  try {
    const spec = JSON.parse(script.getAttribute('data-props') || '{}');
    for (const [k, v] of Object.entries(spec)) if (!k.startsWith('$') && v && 'default' in v) defaults[k] = v.default;
  } catch { /* no props */ }
  // eslint-disable-next-line no-new-func
  const Logic = new Function('DCLogic', `${script.textContent}\nreturn Component;`)(DCLogic);

  class Page extends ReactComponent {
    constructor(p) {
      super(p);
      this.logic = new Logic(Object.assign({}, defaults, props, p));
      this.logic.__rerender = () => this.forceUpdate();
    }
    componentDidMount() { if (this.logic.componentDidMount) this.logic.componentDidMount(); }
    componentWillUnmount() { this.logic.__rerender = null; if (this.logic.componentWillUnmount) this.logic.componentWillUnmount(); }
    render() { return createElement(Fragment, null, ...children(xdc, this.logic.renderVals(), false)); }
  }
  return { head, Page };
}
