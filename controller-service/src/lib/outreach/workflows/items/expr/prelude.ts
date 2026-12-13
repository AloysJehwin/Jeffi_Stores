// JavaScript run inside the QuickJS sandbox before any expression: data accessors ($json, $input, $('Node')...), Luxon
// handles, and the data-transformation functions on strings, numbers, arrays, objects and dates. Host calls: __hd (data),
// __hl (dates), __hh (hash), __hj (jmespath), __hn (number format), __hlog (console).

export const PRELUDE = String.raw`
'use strict';
const __G = globalThis;
const __def = (proto, name, fn) => Object.defineProperty(proto, name, { value: fn, writable: true, configurable: true, enumerable: false });
const __call = (fn, a, b) => { const r = JSON.parse(fn(a, b)); if (r.e !== undefined) throw new Error(r.e); return r.v; };

// ---- dates ----
const __fnCache = new Map();
function __lux(req) { return __revive(__call(__hl, JSON.stringify(req))); }
function __revive(v) {
  if (Array.isArray(v)) return v.map(__revive);
  if (v && typeof v === 'object') {
    if (typeof v.$lux === 'number') return __wrap(v.$lux, v.k);
    const keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === '$date') return v.$date === null ? new Date(NaN) : new Date(v.$date);
    const o = {};
    for (const k of keys) o[k] = __revive(v[k]);
    return o;
  }
  return v;
}
function __enc(v) {
  if (v && typeof v === 'object' && v.__luxId) return { $lux: v.__luxId };
  if (v instanceof Date) return { $date: isNaN(v.getTime()) ? null : v.toISOString() };
  if (Array.isArray(v)) return v.map(__enc);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = __enc(v[k]); return o; }
  return v;
}
function __wrap(id, kind) {
  return new Proxy({}, {
    get(_t, p) {
      if (p === '__luxId') return id;
      if (p === '__luxKind') return kind;
      if (p === Symbol.toPrimitive) return hint => hint === 'string' ? __lux({ op: 'call', id, m: 'toString', a: [] }) : __lux({ op: 'call', id, m: 'valueOf', a: [] });
      if (p === 'toJSON') return () => __lux({ op: 'call', id, m: 'toJSON', a: [] });
      if (typeof p === 'symbol' || p === 'then') return undefined;
      const key = kind + '.' + p;
      let isFn = __fnCache.get(key);
      if (isFn === undefined) { isFn = __lux({ op: 'isFn', id, m: p }); __fnCache.set(key, isFn); }
      if (isFn) return (...a) => __lux({ op: 'call', id, m: p, a: __enc(a) });
      return __lux({ op: 'get', id, p });
    },
    has(_t, p) { return p === '__luxId' || p === '__luxKind'; },
    set() { return false; },
  });
}
const __isLux = v => !!(v && typeof v === 'object' && v.__luxId);
const __cls = cls => new Proxy({}, { get(_t, p) {
  if (typeof p === 'symbol' || p === 'then') return undefined;
  if (/^[A-Z_0-9]+$/.test(p)) return __lux({ op: 'sget', cls, p });
  return (...a) => __lux({ op: 'static', cls, m: p, a: __enc(a) });
} });
__G.DateTime = __cls('DateTime');
__G.Duration = __cls('Duration');
__G.Interval = __cls('Interval');
const __toDT = (v, f) => __lux({ op: 'parse', s: __enc(v), f: f === undefined ? null : f });

// ---- data ----
let __itemIndex = 0, __extra = {}, __cache = {}, __static = null;
function __data(kind, args) { return __call(__hd, kind, JSON.stringify(args === undefined ? null : args)); }
function __memo(key, fn) { if (!(key in __cache)) __cache[key] = fn(); return __cache[key]; }
function __setItem(i, extraJson) { __itemIndex = i; __cache = {}; __extra = extraJson ? __revive(JSON.parse(extraJson)) : {}; }
function __st() { if (!__static) __static = __data('static'); return __static; }
const __cur = () => __memo('cur', () => __data('item', { i: __itemIndex }));
const __getter = (name, fn) => Object.defineProperty(__G, name, { get: fn, configurable: true, enumerable: false });
__getter('$json', () => { const it = __cur(); return it ? it.json : undefined; });
__getter('$binary', () => { const it = __cur(); return (it && it.binary) || {}; });
__getter('$itemIndex', () => __itemIndex);
__getter('$runIndex', () => __st().runIndex);
__getter('$workflow', () => __st().workflow);
__getter('$execution', () => __st().execution);
__getter('$vars', () => __st().vars);
__getter('$parameter', () => __st().parameter);
__getter('$prevNode', () => __st().prevNode);
__getter('$nodeId', () => __st().nodeId);
__getter('$now', () => __lux({ op: 'now' }));
__getter('$today', () => __lux({ op: 'today' }));
__getter('$response', () => __extra.$response);
__getter('$pageCount', () => __extra.$pageCount);
__getter('$request', () => __extra.$request);
__getter('$env', () => ({}));
const __list = (kind, args) => __memo(kind + JSON.stringify(args), () => __data(kind, args));
__G.$input = {
  get item() { return __cur(); },
  all(branch, run) { return __list('input', { b: branch, r: run }); },
  first(branch, run) { const a = this.all(branch, run); return a[0]; },
  last(branch, run) { const a = this.all(branch, run); return a[a.length - 1]; },
  get params() { return __st().parameter; },
  get context() { return __data('context'); },
};
function __nodeRef(name) {
  if (typeof name !== 'string') throw new Error('$() needs a node name');
  return {
    get item() { return __data('paired', { node: name, i: __itemIndex }); },
    itemMatching(i) { return __data('paired', { node: name, i: Number(i) }); },
    pairedItem(i) { return __data('paired', { node: name, i: i === undefined ? __itemIndex : Number(i) }); },
    all(branch, run) { return __list('nodeItems', { node: name, b: branch, r: run }); },
    first(branch, run) { const a = this.all(branch, run); return a[0]; },
    last(branch, run) { const a = this.all(branch, run); return a[a.length - 1]; },
    get params() { return __data('nodeParams', { node: name }); },
    get isExecuted() { return __data('isExecuted', { node: name }); },
    get context() { return __data('nodeContext', { node: name }); },
  };
}
__G.$ = __nodeRef;
__G.$node = new Proxy({}, { get(_t, name) {
  if (typeof name === 'symbol') return undefined;
  return {
    get json() { const it = __data('sameIndex', { node: name, i: __itemIndex }); return it ? it.json : undefined; },
    get binary() { const it = __data('sameIndex', { node: name, i: __itemIndex }); return it ? it.binary || {} : undefined; },
    get parameter() { return __data('nodeParams', { node: name }); },
    get runIndex() { return __data('nodeRunIndex', { node: name }); },
    get context() { return __data('nodeContext', { node: name }); },
  };
} });
__G.$items = (name, branch, run) => name === undefined ? $input.all(branch, run) : __nodeRef(name).all(branch, run);
__G.$item = i => ({ $node: new Proxy({}, { get(_t, name) { return { get json() { const it = __data('sameIndex', { node: name, i }); return it ? it.json : undefined; } }; } }) });
__G.$jmespath = (obj, expr) => __call(__hj, JSON.stringify(__enc(obj)), String(expr));
__G.$if = (c, a, b) => c ? a : b;
__G.$ifEmpty = (v, d) => (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) || (v && typeof v === 'object' && !Array.isArray(v) && !__isLux(v) && Object.keys(v).length === 0)) ? d : v;
__G.$max = (...a) => Math.max(...a.flat());
__G.$min = (...a) => Math.min(...a.flat());
__G.$fromAI = (key, _d, _t, def) => { const v = __data('fromAI', { key }); return v === undefined || v === null ? def : v; };
let __wsd = null, __wsdLast = null;
__G.__lastStatics = () => __ser(__wsdLast);
__G.$getWorkflowStaticData = type => {
  if (!__wsd) throw new Error('Static data is only available in the Code node');
  const k = type === 'global' ? 'global' : 'node';
  if (!__wsd[k] || typeof __wsd[k] !== 'object') __wsd[k] = {};
  return __wsd[k];
};
const __fmt = v => typeof v === 'string' ? v : (() => { try { return JSON.stringify(v, null, 2); } catch (e) { return String(v); } })();
__G.console = { log: (...a) => __hlog(a.map(__fmt).join(' ')) };
console.info = console.debug = console.log;
console.warn = (...a) => __hlog('warn: ' + a.map(__fmt).join(' '));
console.error = (...a) => __hlog('error: ' + a.map(__fmt).join(' '));

// ---- functions on values (n8n's data transformation functions) ----
const __isEmptyVal = v => v === undefined || v === null || v === '';
const __words = s => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);
const S = String.prototype;
__def(S, 'isEmpty', function () { return this.length === 0; });
__def(S, 'isNotEmpty', function () { return this.length > 0; });
__def(S, 'isBlank', function () { return this.trim().length === 0; });
__def(S, 'isEmail', function () { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(this); });
__def(S, 'isUrl', function () { return /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(this); });
__def(S, 'isDomain', function () { return /^(?!-)([a-z0-9-]{1,63}\.)+[a-z]{2,}$/i.test(this); });
__def(S, 'isNumeric', function () { return this.trim() !== '' && !isNaN(Number(this)); });
__def(S, 'toTitleCase', function () { return this.toLowerCase().replace(/(^|[\s\-_])(\S)/g, (m, a, b) => a + b.toUpperCase()); });
__def(S, 'toSentenceCase', function () { const s = this.toLowerCase(); return s.replace(/(^\s*\S|[.!?]\s+\S)/g, m => m.toUpperCase()); });
__def(S, 'toSnakeCase', function () { return __words(this).map(w => w.toLowerCase()).join('_'); });
__def(S, 'toKebabCase', function () { return __words(this).map(w => w.toLowerCase()).join('-'); });
__def(S, 'toCamelCase', function () { return __words(this).map((w, i) => i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()).join(''); });
__def(S, 'extractEmail', function () { const m = this.match(/[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"'.]+/); return m ? m[0] : undefined; });
__def(S, 'extractUrl', function () { const m = this.match(/https?:\/\/[^\s"'<>]+/i); return m ? m[0] : undefined; });
__def(S, 'extractDomain', function () { const m = String(this).match(/^(?:[a-z]+:\/\/)?(?:[^@\/\n]+@)?([^:\/?#\n]+)/i); if (!m) return undefined; return this.includes('@') && !this.includes('/') ? this.split('@').pop() : m[1].replace(/^www\./, ''); });
__def(S, 'extractUrlPath', function () { const m = this.match(/^[a-z]+:\/\/[^\/?#]+([^?#]*)/i); return m ? (m[1] || '/') : undefined; });
__def(S, 'removeTags', function () { return this.replace(/<[^>]*>/g, ''); });
__def(S, 'removeMarkdown', function () { return this.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_~#>` + '`' + String.raw`]+/g, '').replace(/^\s*[-+*]\s+/gm, '').trim(); });
__def(S, 'replaceSpecialChars', function () { return this.normalize('NFD').replace(/[̀-ͯ]/g, ''); });
__def(S, 'quote', function (mark) { const q = mark === undefined ? '"' : String(mark); return q + this.split(q).join('\\' + q) + q; });
__def(S, 'toNumber', function () { const n = Number(this.trim()); if (isNaN(n)) throw new Error('"' + this + '" is not a number'); return n; });
__def(S, 'toInt', function () { const n = parseInt(this, 10); if (isNaN(n)) throw new Error('"' + this + '" is not a number'); return n; });
__def(S, 'toFloat', function () { const n = parseFloat(this); if (isNaN(n)) throw new Error('"' + this + '" is not a number'); return n; });
__def(S, 'toBoolean', function () { const s = this.trim().toLowerCase(); return !(s === '' || s === 'false' || s === '0' || s === 'no' || s === 'n' || s === 'f' || s === 'off'); });
__def(S, 'toDateTime', function (f) { return __toDT(String(this), f); });
__def(S, 'toDate', function () { return new Date(String(this)); });
__def(S, 'parseJson', function () { return JSON.parse(this); });
__def(S, 'toJsonString', function () { return JSON.stringify(String(this)); });
__def(S, 'hash', function (algo) { return __hh(String(algo || 'md5').toLowerCase(), String(this), 'hex'); });
__def(S, 'base64Encode', function () { return __hh('base64encode', String(this), ''); });
__def(S, 'base64Decode', function () { return __hh('base64decode', String(this), ''); });
__def(S, 'urlEncode', function (all) { return all ? encodeURI(this) : encodeURIComponent(this); });
__def(S, 'urlDecode', function (all) { return all ? decodeURI(this) : decodeURIComponent(this); });

const N = Number.prototype;
__def(N, 'round', function (d) { const p = Math.pow(10, d || 0); return Math.round(this * p) / p; });
__def(N, 'floor', function () { return Math.floor(this); });
__def(N, 'ceil', function () { return Math.ceil(this); });
__def(N, 'abs', function () { return Math.abs(this); });
__def(N, 'isEven', function () { return Number.isInteger(+this) && this % 2 === 0; });
__def(N, 'isOdd', function () { return Number.isInteger(+this) && Math.abs(this % 2) === 1; });
__def(N, 'isInteger', function () { return Number.isInteger(+this); });
__def(N, 'toBoolean', function () { return +this !== 0; });
__def(N, 'toDateTime', function (f) { return __toDT(+this, f); });
__def(N, 'format', function (locale, opts) { return __hn(+this, locale === undefined ? null : String(locale), JSON.stringify(opts || {})); });
__def(N, 'isEmpty', function () { return false; });
__def(N, 'isNotEmpty', function () { return true; });

const B = Boolean.prototype;
__def(B, 'toNumber', function () { return this.valueOf() ? 1 : 0; });
__def(B, 'toInt', function () { return this.valueOf() ? 1 : 0; });
__def(B, 'isEmpty', function () { return false; });

const A = Array.prototype;
const __num = a => a.filter(x => typeof x === 'number' && !isNaN(x));
const __eqKey = (x, fields) => JSON.stringify(fields && fields.length ? fields.map(f => x == null ? undefined : x[f]) : x);
__def(A, 'sum', function () { return __num(this).reduce((a, b) => a + b, 0); });
__def(A, 'average', function () { const n = __num(this); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : NaN; });
__def(A, 'max', function () { return Math.max(...__num(this)); });
__def(A, 'min', function () { return Math.min(...__num(this)); });
__def(A, 'first', function () { return this[0]; });
__def(A, 'last', function () { return this[this.length - 1]; });
__def(A, 'isEmpty', function () { return this.length === 0; });
__def(A, 'isNotEmpty', function () { return this.length > 0; });
__def(A, 'unique', function (...fields) { const seen = new Set(); return this.filter(x => { const k = __eqKey(x, fields); if (seen.has(k)) return false; seen.add(k); return true; }); });
__def(A, 'removeDuplicates', A.unique);
__def(A, 'compact', function () { return this.filter(x => !__isEmptyVal(x) && !(x && typeof x === 'object' && !Array.isArray(x) && !__isLux(x) && Object.keys(x).length === 0)); });
__def(A, 'chunk', function (n) { const out = []; const s = Math.max(1, n | 0); for (let i = 0; i < this.length; i += s) out.push(this.slice(i, i + s)); return out; });
__def(A, 'difference', function (other) { const o = new Set((other || []).map(x => JSON.stringify(x))); return this.filter(x => !o.has(JSON.stringify(x))); });
__def(A, 'intersection', function (other) { const o = new Set((other || []).map(x => JSON.stringify(x))); return this.filter(x => o.has(JSON.stringify(x))).unique(); });
__def(A, 'union', function (other) { return this.concat(other || []).unique(); });
__def(A, 'pluck', function (...fields) { return this.map(x => x == null ? undefined : fields.length === 1 ? x[fields[0]] : fields.length ? Object.fromEntries(fields.map(f => [f, x[f]])) : x); });
__def(A, 'randomItem', function () { return this[Math.floor(Math.random() * this.length)]; });
__def(A, 'smartJoin', function (k, v) { const o = {}; for (const x of this) if (x && typeof x === 'object') o[x[k]] = x[v]; return o; });
__def(A, 'merge', function (...more) { return Object.assign({}, ...this.concat(...more).filter(x => x && typeof x === 'object')); });
__def(A, 'append', function (...more) { return this.concat(more); });
__def(A, 'renameKeys', function (from, to) { return this.map(x => { if (!x || typeof x !== 'object') return x; const o = Object.assign({}, x); if (from in o) { o[to] = o[from]; delete o[from]; } return o; }); });
__def(A, 'toJsonString', function () { return JSON.stringify(this); });

const O = Object.prototype;
__def(O, 'isEmpty', function () { return Object.keys(this).length === 0; });
__def(O, 'isNotEmpty', function () { return Object.keys(this).length > 0; });
__def(O, 'hasField', function (f) { return Object.prototype.hasOwnProperty.call(this, f); });
__def(O, 'removeField', function (f) { const o = Object.assign({}, this); delete o[f]; return o; });
__def(O, 'removeFieldsContaining', function (v) { return Object.fromEntries(Object.entries(this).filter(([, x]) => !(typeof x === 'string' && x.includes(String(v))))); });
__def(O, 'keepFieldsContaining', function (v) { return Object.fromEntries(Object.entries(this).filter(([, x]) => typeof x === 'string' && x.includes(String(v)))); });
__def(O, 'compact', function () { return Object.fromEntries(Object.entries(this).filter(([, x]) => !__isEmptyVal(x))); });
__def(O, 'toJsonString', function () { return JSON.stringify(this); });
__def(O, 'urlEncode', function () { return Object.entries(this).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v == null ? '' : String(v))).join('&'); });
__def(O, 'keys', function () { return Object.keys(this); });
__def(O, 'values', function () { return Object.values(this); });

const D = Date.prototype;
__def(D, 'toDateTime', function () { return __toDT(this); });
__def(D, 'isEmpty', function () { return false; });

// ---- evaluation ----
function __ser(v) {
  if (v === undefined || typeof v === 'function' || typeof v === 'symbol') return '{"u":1}';
  const seen = [];
  return JSON.stringify({ v }, function (k, x) {
    if (typeof x === 'bigint') return String(x);
    if (typeof x === 'number' && !isFinite(x)) return isNaN(x) ? '__NaN__' : (x > 0 ? '__Inf__' : '__-Inf__');
    if (x && typeof x === 'object' && !__isLux(x)) { if (seen.indexOf(x) >= 0) return '[Circular]'; seen.push(x); }
    return x;
  });
}
__G.__evalOne = function (fn) { return __ser(fn()); };
__G.__setItem = __setItem;
__G.__runCode = async function (src, mode, cof, statics) {
  __wsd = statics || null;
  __wsdLast = null;
  try { return await __runCodeInner(src, mode, cof); } finally { __wsdLast = __wsd; __wsd = null; }
};
const __runCodeInner = async function (src, mode, cof) {
  const AsyncFunction = (async function () {}).constructor;
  const fn = new AsyncFunction(src);
  const items = $input.all();
  const shape = (r, i, each) => {
    if (r === undefined || r === null) return null;
    if (__isLux(r) || typeof r !== 'object' || Array.isArray(r)) throw new Error(each ? 'Code doesn\'t return an object (item ' + i + ')' : 'Code doesn\'t return items properly: return an array of objects');
    const it = r.json && typeof r.json === 'object' && !Array.isArray(r.json) ? { json: r.json } : { json: r };
    if (r.json && r.binary) it.binary = r.binary;
    if (r.pairedItem !== undefined) it.pairedItem = r.pairedItem;
    else if (each) it.pairedItem = { item: i };
    return it;
  };
  if (mode === 'each') {
    const out = [];
    for (let i = 0; i < items.length; i++) {
      __itemIndex = i; __cache = { 'cur': items[i], 'input{}': items };
      let r;
      try { r = await fn(); } catch (e) {
        if (!cof) throw e;
        const message = String((e && e.message) || e);
        out.push({ json: { error: message }, error: { message: message }, pairedItem: { item: i } });
        continue;
      }
      if (Array.isArray(r)) { for (const x of r) { const s = shape(x, i, true); if (s) out.push(s); } }
      else { const s = shape(r, i, true); if (s) out.push(s); }
    }
    return __ser({ items: out, statics: __wsd });
  }
  __cache = { 'input{}': items };
  const r = await fn();
  const list = Array.isArray(r) ? r : (r === undefined || r === null ? [] : [r]);
  const out = list.map((x, i) => shape(x, i, false)).filter(Boolean);
  if (out.length === items.length) out.forEach((x, i) => { if (x.pairedItem === undefined) x.pairedItem = { item: i }; });
  else if (items.length === 1) out.forEach(x => { if (x.pairedItem === undefined) x.pairedItem = { item: 0 }; });
  return __ser({ items: out, statics: __wsd });
};
`
