#!/usr/bin/env node
// Raw controls onto the one control size (infra/docs/MOBILE_UI.md): buttons, button-like links and fields with a height,
// padding or square of their own get the phone size beside it, so nothing moves from 768 px up (32 px ones become the
// shared -control size). What it can't decide it lists for a person.
//   node infra/scripts/phone-controls.mjs [--write] [--json] [--quiet] [<file or folder>...]
//   node infra/scripts/phone-controls.mjs --check | --prune   the ratchet against LIST
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
// What each file may still have (`{ "<path>": n }`). It only goes down: --prune lowers it, infra/scripts/check-conventions.mjs
// fails a change that adds one.
export const LIST = 'infra/scripts/phone-controls-allowlist.json'
export const ROOTS = ['admin-service/src', 'business-service/src', 'controller-service/src', 'storefront-service/src', 'infra/shared/store-core/src/components', 'infra/shared/store-core/src/app-shell']
export const SKIP = [
  /\.(test|spec|stories)\.tsx?$/, /\/(__tests__|integration-tests|ui-tests)\//,
  // Other sessions' files, and the store's own site design, which keeps its look.
  /^infra\/shared\/store-core\/src\/components\/admin\/kit\/card-slot\.tsx?$/,
  /\/lib\/dashboards\//,
  /^controller-service\/src\/app\/\(ecom\)\/ecom\/onboard\/showcase\/_builder\/PictureDialog\.tsx$/,
  /^infra\/shared\/store-core\/src\/components\/visitor\/(site|home|slides|brand)\//,
  /^storefront-service\/src\/app\/\(marketing\)\//,
  // A canvas you zoom: its nodes keep their size.
  /^controller-service\/src\/components\/outreach\/workflows\/canvas\//,
]
// Functions of a file that are someone else's: the rest of the file is changed, these are left alone.
const PROTECTED = [[/^infra\/shared\/store-core\/src\/components\/admin\/kit\/core\.tsx$/, ['Kpi', 'KpiGrid']], [/^infra\/shared\/store-core\/src\/components\/admin\/kit\/charts\.tsx$/, ['ChartCard']]]
// A person decided this control's size: `// phone-controls: keep (why)` on its line or just above it.
const KEEP = /phone-controls: keep/
const ALIASES = [['@admin/', 'admin-service/src/'], ['@controller/', 'controller-service/src/'], ['@business/', 'business-service/src/'], ['@storefront/', 'storefront-service/src/'], ['@/', 'infra/shared/store-core/src/']]

const CONTROL = /^(button|a|Link|LocaleLink|PdfLink|motion\.(button|a))$/
const FIELD = /^(input|select)$/
// Kit controls that have the shared size: only a 44 of their own is looked at.
const KIT = /^(FormButton|TextInput|ActionButton|Pill|DatePicker|DateTimePicker|AdminSelect)$/
// A shared class with one of these names draws the box.
const BOX_NAME = /btn|button|input|field|chip|pill|primary|secondary|ghost/i
const ANY_TAG = /<([A-Za-z][\w.]*)(?=[\s/>])/g
const NOT_TEXT = /^(checkbox|radio|range|file|color|hidden|submit|button|image|reset)$/
const px = v => (v.startsWith('[') ? Number(/^\[(\d+(?:\.\d+)?)px\]$/.exec(v)?.[1] ?? NaN) : Number(v) * 4)
const HEIGHT = /^h-(\d+(?:\.5)?|\[\d+(?:\.\d+)?px\])$/
const WIDTH = /^w-(\d+(?:\.5)?|\[\d+(?:\.\d+)?px\])$/
const SQUARE = /^size-(\d+(?:\.5)?|\[\d+(?:\.\d+)?px\])$/
const PAD_Y = /^py-(1|1\.5|2|2\.5)$/
// 36 px and more: from the padding alone, or as a smallest height.
const TALL = /^(py-(3|3\.5|4)|min-h-(9|10|\[(3[3-9]|4[0-3])px\]))$/
// Done already: the shared size, or 44 by itself on a target without a box. A phone size of its own under 44 (an earlier fix) moves to the shared one.
const DONE = /^(max-md:)?(h-control(-sm)?|size-control|min-h-control|w-control)$|^(control|field)-(md|sm|xs|lg|normal|compact)$|^(max-md:)?(min-h|h|size)-(11|\[44px\])$/
// 44 written by hand, from when that was the phone size: a drawn control takes the shared one instead.
const OWN = /^(max-md:|max-sm:)?(min-h|h|size|min-w|w)-(11|\[44px\])$/
const PHONE = /^max-md:(h|size|min-h|w)-(\d+(?:\.5)?|\[\d+(?:\.\d+)?px\])$/
// A phone size set for under 640 only: between 640 and 767 the control has none.
const SM_PHONE = /^max-sm:(h|size|min-h)-(\d+(?:\.5)?|\[\d+(?:\.\d+)?px\])$/
const SM_LAYOUT = /^max-sm:(inline-flex|flex|items-center|justify-center)$/
// A phone size of 44 written as the base size, and what sm: gives back (min-h-11 sm:min-h-0): it stops at 640.
const BIG = /^(min-h|min-w|h|w|size)-(\d+(?:\.5)?|\[\d+(?:\.\d+)?px\])$/
const SM_BACK = /^sm:(min-h|min-w|h|w|size)-/
const SMALL_TEXT = /^text-(xs|\[(9|10|11)px\])$/
const BOXED = t => t.some(x => /^bg-(?!transparent$|none$|inherit$)/.test(x) || /^border(-[0-9]|-\[\d+px\])?$/.test(x) || /^shadow(-|$)/.test(x) || /^ring(-[1-9])?$/.test(x))
// A theme's or a site's own class that draws the box.
const DRAWS = /^(ui-(btn|input)|ecom-(accent-bg|field)|org-(sand|rose|burgundy-bg|gold-bg|brown-bg|black-bg))$/
const drawn = base => BOXED(base) || base.some(x => DRAWS.test(x)) || (base.some(x => /^rounded(-|$)/.test(x)) && base.some(x => /^(px-|p-|w-full$)/.test(x)))
const KEYWORDS = new Set(['true', 'false', 'null', 'undefined', 'typeof', 'void', 'new', 'in', 'of', 'instanceof'])

// ── a small JSX reader: enough to find an opening tag, its className and the string literals inside it ──
function skipQuoted(src, i, multiline) {
  const q = src[i]
  for (i++; i < src.length; i++) {
    const c = src[i]
    if (c === '\\') { i++; continue }
    if (c === q) return i + 1
    if (c === '\n' && !multiline) return -1
  }
  return -1
}
function skipTemplate(src, i, parts) {
  let from = i + 1
  for (i++; i < src.length; i++) {
    const c = src[i]
    if (c === '\\') { i++; continue }
    if (c === '`') { parts?.push({ start: from, end: i, tpl: true }); return i + 1 }
    if (c === '$' && src[i + 1] === '{') {
      parts?.push({ start: from, end: i, tpl: true })
      const j = skipBraces(src, i + 1, parts)
      if (j < 0) return -1
      i = j - 1
      from = j
    }
  }
  return -1
}
// Past the brace that matches src[i] === '{'; string literals met on the way go to parts.
function skipBraces(src, i, parts) {
  let depth = 0
  for (; i < src.length; i++) {
    const c = src[i]
    if (c === '"' || c === "'") { const j = skipQuoted(src, i, false); if (j < 0) return -1; parts?.push({ start: i + 1, end: j - 1 }); i = j - 1; continue }
    if (c === '`') { const j = skipTemplate(src, i, parts); if (j < 0) return -1; i = j - 1; continue }
    if (c === '/' && src[i + 1] === '/') { const j = src.indexOf('\n', i); if (j < 0) return -1; i = j; continue }
    if (c === '/' && src[i + 1] === '*') { const j = src.indexOf('*/', i + 2); if (j < 0) return -1; i = j + 1; continue }
    if (c === '{') depth++
    else if (c === '}' && --depth === 0) return i + 1
  }
  return -1
}
/** The opening tag at src[at] === '<': its name, attributes (name, value range, string parts of the value) and end. */
export function readTag(src, at) {
  const m = /^<([A-Za-z][\w.]*)/.exec(src.slice(at, at + 60))
  if (!m) return null
  let i = at + m[0].length
  const attrs = []
  while (i < src.length) {
    while (/\s/.test(src[i])) i++
    if (src.startsWith('//', i)) { const j = src.indexOf('\n', i); if (j < 0) return null; i = j; continue }
    if (src.startsWith('/*', i)) { const j = src.indexOf('*/', i + 2); if (j < 0) return null; i = j + 2; continue }
    if (src.startsWith('/>', i)) return { name: m[1], attrs, end: i + 2, self: true }
    if (src[i] === '>') return { name: m[1], attrs, end: i + 1, self: false }
    if (src[i] === '{') { const j = skipBraces(src, i); if (j < 0) return null; attrs.push({ name: '...', start: i, end: j }); i = j; continue }
    const n = /^[\w:.-]+/.exec(src.slice(i, i + 80))
    if (!n) return null
    const a = { name: n[0], start: i, parts: [] }
    i += n[0].length
    let k = i
    while (/\s/.test(src[k])) k++
    if (src[k] === '=') {
      k++
      while (/\s/.test(src[k])) k++
      if (src[k] === '"' || src[k] === "'") { const j = skipQuoted(src, k, true); if (j < 0) return null; a.parts.push({ start: k + 1, end: j - 1 }); a.literal = src.slice(k + 1, j - 1); i = j }
      else if (src[k] === '{') { const j = skipBraces(src, k, a.parts); if (j < 0) return null; a.expr = { start: k + 1, end: j - 1 }; i = j }
      else return null
    }
    a.end = i
    attrs.push(a)
  }
  return null
}

const words = (src, part) => {
  const out = []
  const re = /\S+/g
  const text = src.slice(part.start, part.end)
  for (let m; (m = re.exec(text)); ) {
    const start = part.start + m.index, end = start + m[0].length
    // A word glued to a ${…} of a template is not a whole class.
    const glued = part.tpl && ((end === part.end && src[end] === '$') || (start === part.start && src[start - 1] === '}'))
    out.push({ word: m[0], start, end, glued, part: part.start })
  }
  return out
}

// The names an expression reads, its strings left out: `cn(btn, on && btnOn)` → btn, on, btnOn.
function names(src, expr, parts) {
  let text = src.slice(expr.start, expr.end)
  for (const p of parts.filter(p => p.start >= expr.start && p.end <= expr.end).sort((a, b) => b.start - a.start)) text = text.slice(0, p.start - expr.start) + ' '.repeat(p.end - p.start) + text.slice(p.end - expr.start)
  const out = [...text.matchAll(/(?<![\w$.'"`])([A-Za-z_$][\w$]*)(?!\s*\(|[\w$])/g)].map(m => m[1])
  // A helper called for its classes: `className={chipCls(on)}`.
  for (const m of text.matchAll(/(?<![\w$.'"`])([A-Za-z_$][\w$]*)\s*\(/g)) out.push(m[1])
  return out.filter(n => !KEYWORDS.has(n))
}

// A drawn field or button of one line that its padding makes 44 px high or more. Rows of a menu and tiles of several
// lines keep theirs: they have no weight of their own, start at the edge, or stack.
function decideTall(all, base, tagName) {
  const tall = all.filter(x => TALL.test(x.word))
  if (!tall.length || !(BOXED(base) || base.some(x => DRAWS.test(x)))) return null
  const field = FIELD.test(tagName)
  if (!field) {
    if (base.some(x => /^(flex-col|items-start|text-start)$/.test(x)) || !base.some(x => /^font-(medium|semibold|bold|black)$/.test(x))) return null
    if (tagName !== 'button' && !base.some(x => /^(inline-flex|justify-center|text-center)$/.test(x))) return null
  }
  if (tall.some(x => x.glued)) return { action: 'list', why: 'height glued to an expression' }
  return { action: field ? 'field' : 'padding', edits: [{ start: tall[0].end, end: tall[0].end, text: field ? ' max-md:h-control' : ' max-md:min-h-control' }] }
}

/** What to do with one set of class words on a tag: an action, its edits, or why a person has to look. `box`: its box is drawn elsewhere (a kit button, a shared class). */
export function decideWords(all, tagName, box = false) {
  const t = all.map(w => w.word)
  const base = t.filter(x => !x.includes(':'))
  // Not shown on phones.
  if (base.includes('sr-only') || base.includes('hidden') || t.includes('max-md:hidden') || t.includes('max-sm:hidden')) return null
  // A phone size that sm: gives back holds only to 640: the reset moves to md, so phones keep it up to 768.
  const big = new Set(all.filter(x => BIG.test(x.word) && px(x.word.replace(/^(min-h|min-w|h|w|size)-/, '')) >= 44 && px(x.word.replace(/^(min-h|min-w|h|w|size)-/, '')) <= 56).map(x => x.word.replace(/-[^-]+$/, '')))
  const back = all.filter(x => SM_BACK.test(x.word) && big.has(x.word.slice(3).replace(/-[^-]+$/, '')))
  const given = back.length && !t.some(x => x.startsWith('max-md:') && DONE.test(x)) ? back.map(x => ({ start: x.start, end: x.end, text: `md:${x.word.slice(3)}` })) : []
  if (given.length && back.some(x => x.word.endsWith('-auto'))) return { action: 'list', why: 'phone size given back at 640 as auto: the control changes there (a label shows), so move it by hand' }
  if (given.length && back.some(x => x.glued)) return { action: 'list', why: 'phone size glued to an expression' }
  const own = all.filter(x => OWN.test(x.word))
  if (own.some(x => /(min-h|h|size)-/.test(x.word.replace(/^max-(md|sm):/, ''))) && (box || drawn(base))) {
    if (own.some(x => x.glued)) return { action: 'list', why: '44 glued to an expression' }
    const has = new Set(t), edits = [...given]
    for (const x of own) {
      const [, under = '', prop] = OWN.exec(x.word)
      const to = `${prop}-control`
      const drop = () => edits.push({ start: x.start - 1, end: x.end, text: '' })
      // One in a line of words that is its own string has no space before it to drop.
      const swap = text => (has.has(text) && x.start > x.part ? drop() : edits.push({ start: x.start, end: x.end, text }))
      if (under) { if (has.has(to) && x.start > x.part) drop(); else swap(`max-md:${to}`); has.add(`max-md:${to}`) }
      // Given back at md, or the same from md up: only phones move.
      else if (t.some(w => w.startsWith(`md:${prop}-`) || w.startsWith(`sm:${prop}-`))) edits.push({ start: x.start, end: x.end, text: to })
      else if (!has.has(`max-md:${to}`)) edits.push({ start: x.end, end: x.end, text: ` max-md:${to}` })
    }
    return edits.length ? { action: 'own', edits } : null
  }
  if (given.length) return { action: 'phone', edits: given }
  if (t.some(x => DONE.test(x))) return null
  const hit = t.some(x => /^(max-md:)?hit-44$/.test(x))
  const phone = all.filter(x => PHONE.test(x.word)), ph = phone.filter(x => !x.word.startsWith('max-md:w-'))
  if (ph.length) {
    const pv = x => px(x.word.replace(/^max-md:(min-h|h|w|size)-/, ''))
    // A chip with a phone height of its own and its tap area (a legend chip, 32) is done.
    if (ph.every(x => pv(x) >= 44) || (hit && base.includes('rounded-full') && base.some(x => SMALL_TEXT.test(x)))) return null
    if (ph.some(x => pv(x) < 28)) return hit ? null : { action: 'list', why: `small phone size (${Math.min(...ph.map(pv))} px): a mark with max-md:hit-44, or a 44 box` }
    if (phone.some(x => x.glued)) return { action: 'list', why: 'phone size glued to an expression' }
    return { action: 'phone', edits: phone.filter(x => pv(x) < 44).map(x => ({ start: x.start, end: x.end, text: x.word.replace(/-[^-]+$/, '-control') })) }
  }
  // An earlier phone size for under 640 moves to md (the shared one when under 44), with the flex and centring it needs.
  const sm = all.filter(x => SM_PHONE.test(x.word))
  if (sm.length) {
    const sv = x => px(x.word.replace(/^max-sm:(min-h|h|size)-/, ''))
    if (sm.some(x => sv(x) < 28)) return hit ? null : { action: 'list', why: `small phone size under 640 (${Math.min(...sm.map(sv))} px): a mark with max-md:hit-44, or a 44 box` }
    if (sm.some(x => x.glued)) return { action: 'list', why: 'phone size glued to an expression' }
    const edits = sm.map(x => ({ start: x.start, end: x.end, text: sv(x) < 44 ? x.word.replace(/^max-sm:/, 'max-md:').replace(/-[^-]+$/, '-control') : x.word.replace(/^max-sm:/, 'max-md:') }))
    for (const x of all) if (SM_LAYOUT.test(x.word) && !x.glued) edits.push({ start: x.start, end: x.end, text: x.word.replace(/^max-sm:/, 'max-md:') })
    return { action: 'phone', edits }
  }
  const h = all.filter(w => HEIGHT.test(w.word)), w = all.filter(x => WIDTH.test(x.word)), sq = all.filter(x => SQUARE.test(x.word)), pad = all.filter(x => PAD_Y.test(x.word))
  if (!h.length && !sq.length && !pad.length) return decideTall(all, base, tagName)
  const v = x => px(x.word.replace(/^(h|w|size)-/, ''))
  const heights = [...h, ...sq].map(v)
  // 44 already, or not a control's size (a dot, a big card): nothing to fix.
  if (heights.length && heights.every(n => n >= 44 || n < 20)) return null
  if ([...h, ...sq, ...pad].some(x => x.glued) || t.some(x => /^!/.test(x))) return { action: 'list', why: 'height glued to an expression or !important' }
  if (t.some(x => /^sm:(h|size|min-h)-/.test(x))) return { action: 'list', why: 'own height from sm up: max-md loses to it between 640 and 767' }
  const field = FIELD.test(tagName)
  const positioned = base.some(x => /^(absolute|fixed|sticky)$/.test(x))
  const square = sq.length > 0 || (h.length > 0 && w.length > 0 && h.some(a => w.some(b => v(a) === v(b))))
  const chip = base.includes('rounded-full') && base.some(x => SMALL_TEXT.test(x)) && !square
  const boxed = BOXED(base)
  const edits = []
  const swap = (x, to) => edits.push({ start: x.start, end: x.end, text: to })
  const after = (x, add) => edits.push({ start: x.end, end: x.end, text: ` ${add}` })
  // A mark (chip, small square, overlay, text link) with its 44 px tap area is done.
  if (positioned) return hit ? null : { action: 'list', why: 'positioned (an overlay or a mark inside a field): tap area or 44 by hand' }
  if (square) {
    const n = v(sq[0] ?? h[0])
    if (n < 28) return hit ? null : { action: 'list', why: `small square (${n} px): a mark that wants max-md:hit-44 and room, or a 44 box` }
    if (n === 32) { for (const x of sq) swap(x, 'size-control'); for (const x of h) if (v(x) === 32) swap(x, 'h-control'); for (const x of w) if (v(x) === 32) swap(x, 'w-control') }
    else { for (const x of sq) after(x, 'max-md:size-control'); for (const x of h) after(x, 'max-md:h-control'); for (const x of w) if (v(x) === n) after(x, 'max-md:w-control') }
    return { action: 'square', edits }
  }
  if (chip && !field && heights.every(n => n <= 28)) return hit ? null : { action: 'list', why: 'chip: max-md:hit-44 with room around it, not a box' }
  if (h.length && heights.some(n => n < 28)) return hit ? null : { action: 'list', why: `small control (${Math.min(...heights)} px): a mark with max-md:hit-44, or a 44 box if it stands alone` }
  if (h.length) {
    for (const x of h) { if (v(x) === 32) swap(x, 'h-control'); else if (v(x) < 44) after(x, 'max-md:h-control') }
    return { action: field ? 'field' : 'height', edits }
  }
  // Padding alone: a button (boxed or not) and a link laid out as a box get the height; a field without a box of its
  // own and a link in the flow of the text are left to a person (its box is around it; a tap area, not a box).
  if (field) { if (!boxed) return { action: 'list', why: 'field without a box of its own: its box is around it' }; for (const x of pad.filter((x, i) => pad.findIndex(y => y.part === x.part) === i)) after(x, 'max-md:h-control'); return { action: 'field', edits } }
  const display = base.find(x => /^(inline-)?(flex|grid)$/.test(x))
  if (tagName !== 'button' && !display) return boxed ? { action: 'list', why: 'link box without flex: min-height does nothing on an inline link' } : hit ? null : { action: 'list', why: 'text link: max-md:hit-44 where it has room' }
  // Each string that sets a padding gets it, so every branch of a `cond ? 'py-2' : 'py-1'` does.
  for (const x of pad.filter((x, i) => pad.findIndex(y => y.part === x.part) === i)) after(x, 'max-md:min-h-control')
  if (display && !base.some(x => /^items-/.test(x))) after(all.find(x => x.word === display), 'max-md:items-center')
  return { action: 'padding', edits }
}

// ── shared class constants: `className={inputCls}` is decided where inputCls is written ──
const sources = new Map()
function source(rel) {
  if (!sources.has(rel)) { const f = path.join(ROOT, rel); sources.set(rel, fs.existsSync(f) && fs.statSync(f).isFile() ? fs.readFileSync(f, 'utf8') : null) }
  return sources.get(rel)
}
function resolveSpec(from, spec) {
  let base
  if (spec.startsWith('.')) base = path.join(path.dirname(from), spec)
  else { const a = ALIASES.find(([k]) => spec.startsWith(k)); if (!a) return null; base = a[1] + spec.slice(a[0].length) }
  for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) { const rel = path.normalize(base + ext); if (/\.tsx?$/.test(rel) && source(rel) != null) return rel }
  return null
}
const plainEnd = (src, j) => /^[ \t]*(;|\/\/[^\n]*)?[ \t]*(\n|$)/.test(src.slice(j, j + 200))
const modules = new Map()
function moduleOf(rel) {
  if (modules.has(rel)) return modules.get(rel)
  const mod = { rel, imports: new Map(), defs: new Map(), reexports: [], stars: [], locals: new Map() }
  modules.set(rel, mod)
  const src = source(rel)
  if (src == null) return mod
  const pairs = list => list.split(',').map(p => p.trim().replace(/^type\s+/, '').split(/\s+as\s+/).map(x => x.trim())).filter(([a]) => a)
  for (const m of src.matchAll(/import\s+(?:type\s+)?(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) for (const [imported, local] of pairs(m[1])) mod.imports.set(local ?? imported, { spec: m[2], name: imported })
  for (const m of src.matchAll(/export\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) for (const [imported, exported] of pairs(m[1])) mod.reexports.push({ name: exported ?? imported, imported, spec: m[2] })
  for (const m of src.matchAll(/export\s*\*\s*from\s*['"]([^'"]+)['"]/g)) mod.stars.push(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}(?!\s*from)/g)) for (const [local, exported] of pairs(m[1])) mod.locals.set(exported ?? local, local)
  // `const x = '…'`, `` `…` ``, another name, or a helper that returns one: `const chip = (on: boolean) => `…``.
  for (const m of src.matchAll(/(?:^|\n)[ \t]*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::\s*string\s*)?=\s*(?:\((?:[^()]|\([^()]*\))*\)\s*(?::\s*string\s*)?=>\s*)?/g)) {
    const at = m.index + m[0].length, c = src[at], parts = []
    let j = -1
    if (c === "'" || c === '"') { j = skipQuoted(src, at, false); if (j > 0) parts.push({ start: at + 1, end: j - 1 }) }
    else if (c === '`') j = skipTemplate(src, at, parts)
    else { const id = /^([A-Za-z_$][\w$]*)/.exec(src.slice(at, at + 80)); if (id && plainEnd(src, at + id[1].length)) mod.defs.set(m[1], { alias: id[1] }); continue }
    if (j > 0 && plainEnd(src, j)) mod.defs.set(m[1], { rel, name: m[1], parts, inner: c === '`' ? names(src, { start: at, end: j }, parts) : [], start: m.index + (src[m.index] === '\n' ? 1 : 0) })
  }
  return mod
}
function findName(rel, name, depth = 0) {
  if (!rel || depth > 8) return null
  const mod = moduleOf(rel)
  const d = mod.defs.get(name)
  if (d) return d.alias ? findName(rel, d.alias, depth + 1) : d
  const imp = mod.imports.get(name)
  return imp ? findExport(resolveSpec(rel, imp.spec), imp.name, depth + 1) : null
}
function findExport(rel, name, depth = 0) {
  if (!rel || depth > 8) return null
  const mod = moduleOf(rel)
  if (mod.defs.has(name)) return findName(rel, name, depth + 1)
  if (mod.locals.has(name)) return findName(rel, mod.locals.get(name), depth + 1)
  for (const r of mod.reexports) if (r.name === name) return findExport(resolveSpec(rel, r.spec), r.imported, depth + 1)
  for (const s of mod.stars) { const hit = findExport(resolveSpec(rel, s), name, depth + 1); if (hit) return hit }
  return null
}
const key = d => `${d.rel}#${d.name}`

function files(targets) {
  const out = []
  const walk = p => {
    const st = fs.statSync(p)
    if (st.isDirectory()) { for (const n of fs.readdirSync(p)) if (n !== 'node_modules' && !n.startsWith('.')) walk(path.join(p, n)) }
    else if (p.endsWith('.tsx')) out.push(path.relative(ROOT, path.resolve(p)))
  }
  for (const t of targets) if (fs.existsSync(t)) walk(t)
  return out.sort()
}
const lineOf = (src, i) => src.slice(0, i).split('\n').length
// `phone-controls: keep` on the control's own line or one of the two above it.
const kept = (src, at) => {
  let from = at
  for (let n = 0; n < 3 && from > 0; n++) from = src.lastIndexOf('\n', from - 1)
  const end = src.indexOf('\n', at)
  return KEEP.test(src.slice(Math.max(0, from), end < 0 ? src.length : end))
}
const ranges = new Map()
function inProtected(rel, at) {
  if (!ranges.has(rel)) {
    const src = source(rel), list = []
    for (const [re, fns] of PROTECTED) if (re.test(rel)) for (const fn of fns) {
      const m = new RegExp(`(?:^|\\n)(?:export\\s+)?function\\s+${fn}\\s*\\(`).exec(src)
      if (!m) continue
      let i = m.index + m[0].length, depth = 1
      for (; i < src.length && depth; i++) {
        const c = src[i]
        if (c === '"' || c === "'") { i = skipQuoted(src, i, false) - 1; continue }
        if (c === '`') { i = skipTemplate(src, i) - 1; continue }
        if (c === '(') depth++
        else if (c === ')') depth--
      }
      const open = src.indexOf('{', i)
      const end = open < 0 ? -1 : skipBraces(src, open)
      if (end > 0) list.push([m.index, end])
    }
    ranges.set(rel, list)
  }
  return ranges.get(rel).some(([a, b]) => at >= a && at < b)
}

/**
 * Every raw control under the given folders: per file what it found (line, tag, action, why) and the files' new text.
 * A shared class used only on controls of one kind is changed where it is written; one used elsewhere too is listed.
 */
export function run(targets = ROOTS.map(r => path.join(ROOT, r))) {
  const all = files(targets)
  const mine = new Set(all.filter(p => !SKIP.some(re => re.test(p))))
  const uses = new Map() // shared class → the tags that use it
  const found = new Map() // file → findings
  const edits = new Map() // file → edits
  const add = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v) }
  for (const rel of all) {
    const src = source(rel)
    ANY_TAG.lastIndex = 0
    for (let m; (m = ANY_TAG.exec(src)); ) {
      const tag = readTag(src, m.index)
      const kit = KIT.test(m[1]), control = CONTROL.test(m[1]) || FIELD.test(m[1]) || kit
      if (!tag) { if (control && mine.has(rel)) add(found, rel, { line: lineOf(src, m.index), tag: m[1], action: 'list', why: 'could not read the tag' }); continue }
      // Go on right behind the name: a button handed over in an attribute (`actions={<button …>}`) is one too.
      ANY_TAG.lastIndex = m.index + m[0].length
      for (const a of tag.attrs) {
        if (!/className$|Class(Name)?$|Cls$/.test(a.name) || !a.expr) continue
        const type = tag.attrs.find(x => x.name === 'type')?.literal?.toLowerCase() ?? ''
        const kind = a.name !== 'className' ? 'other' : tag.name === 'input' && NOT_TEXT.test(type) ? 'other' : tag.name
        for (const n of names(src, a.expr, a.parts)) { const d = findName(rel, n); if (d) { if (!uses.has(key(d))) uses.set(key(d), { def: d, tags: new Set() }); uses.get(key(d)).tags.add(kind) } }
      }
      if (!control || !mine.has(rel) || kept(src, m.index) || inProtected(rel, m.index)) continue
      const cls = tag.attrs.find(a => a.name === 'className') ?? (kit ? tag.attrs.find(a => a.name === 'triggerClassName') : null)
      if (!cls) continue
      const type = tag.attrs.find(a => a.name === 'type')?.literal?.toLowerCase() ?? ''
      if ((tag.name === 'input' && NOT_TEXT.test(type)) || tag.attrs.find(a => a.name === 'role')?.literal === 'switch') continue
      const ws = cls.parts.flatMap(p => words(src, p))
      if (!ws.length) {
        if (!kit && cls.expr && !names(src, cls.expr, cls.parts).some(n => findName(rel, n))) add(found, rel, { line: lineOf(src, m.index), tag: m[1], action: 'list', why: `class name it cannot read: ${src.slice(cls.expr.start, cls.expr.end).replace(/\s+/g, ' ').slice(0, 50)}` })
        continue
      }
      const d = decideWords(ws, tag.name, kit || (!!cls.expr && names(src, cls.expr, cls.parts).some(n => BOX_NAME.test(n) && findName(rel, n))))
      if (!d || (kit && d.action !== 'own')) continue
      add(found, rel, { line: lineOf(src, m.index), tag: m[1], action: d.action, why: d.why })
      for (const e of d.edits ?? []) add(edits, rel, e)
    }
  }
  // A shared class takes the inner ones' users too: `${fieldCls} w-full` makes fieldCls's users inputCls's.
  for (let grown = true; grown; ) {
    grown = false
    for (const { def, tags } of [...uses.values()]) for (const n of def.inner) {
      const d = findName(def.rel, n)
      if (!d) continue
      if (!uses.has(key(d))) uses.set(key(d), { def: d, tags: new Set() })
      const has = uses.get(key(d)).tags
      for (const t of tags) if (!has.has(t)) { has.add(t); grown = true }
    }
  }
  for (const { def, tags } of uses.values()) {
    const kinds = [...tags]
    if (!kinds.some(t => CONTROL.test(t) || FIELD.test(t))) continue
    if (kept(source(def.rel), def.start) || SKIP.some(re => re.test(def.rel))) continue
    const kindOf = kinds.every(t => CONTROL.test(t)) ? (kinds.some(t => t !== 'button') ? 'a' : 'button') : kinds.every(t => FIELD.test(t)) ? 'input' : null
    const src = source(def.rel)
    const ws = def.parts.flatMap(p => words(src, p))
    const d = decideWords(ws, kindOf ?? 'button')
    if (!d) continue
    const line = lineOf(src, def.parts[0]?.start ?? 0)
    const at = { line, tag: `${def.name}`, shared: true }
    // The look of a button on a waiting span or an upload's label goes with the button.
    if (!kindOf && d.action !== 'own') add(found, def.rel, { ...at, action: 'list', why: `shared class used on ${kinds.join(', ')}: give the controls their own size` })
    else if (!mine.has(def.rel) && !/\.ts$/.test(def.rel)) add(found, def.rel, { ...at, action: 'list', why: `${d.action} in a file this script leaves alone` })
    else if (/\.ts$/.test(def.rel) && SKIP.some(re => re.test(def.rel))) add(found, def.rel, { ...at, action: 'list', why: `${d.action} in a file this script leaves alone` })
    else { add(found, def.rel, { ...at, action: d.action, why: d.why }); for (const e of d.edits ?? []) add(edits, def.rel, e) }
  }
  const out = new Map()
  for (const [rel, list] of edits) {
    let text = source(rel)
    const seen = new Set()
    for (const e of list.sort((p, q) => q.start - p.start || q.end - p.end)) {
      const k = `${e.start}:${e.end}:${e.text}`
      if (seen.has(k)) continue
      seen.add(k)
      text = text.slice(0, e.start) + e.text + text.slice(e.end)
    }
    out.set(rel, text)
  }
  return { found, out }
}

/** How many raw controls each file still has: what it would change and what it lists. */
export function counts(found = run().found) {
  return new Map([...found].map(([rel, list]) => [rel, list.length]).filter(([, n]) => n > 0).sort(([a], [b]) => (a < b ? -1 : 1)))
}
export const readList = (text = fs.existsSync(path.join(ROOT, LIST)) ? fs.readFileSync(path.join(ROOT, LIST), 'utf8') : null) => (text == null ? null : new Map(Object.entries(JSON.parse(text))))
const writeList = map => fs.writeFileSync(path.join(ROOT, LIST), `${JSON.stringify(Object.fromEntries([...map].sort(([a], [b]) => (a < b ? -1 : 1))), null, 2)}\n`)

/** Lines whose `hit-44` has no position beside it: its area then covers everything up to the next positioned box. */
export const looseAreas = text =>
  text.split('\n').flatMap((l, i) => (/[\s"'`:]hit-44\b/.test(l) && !/^\s*(\/\/|\*|\{?\/\*)/.test(l) && !/\b(relative|absolute|fixed|sticky)\b/.test(l) ? [i + 1] : []))

export function main(argv = process.argv.slice(2)) {
  const write = argv.includes('--write'), json = argv.includes('--json'), quiet = argv.includes('--quiet')
  const given = argv.filter(a => !a.startsWith('--'))
  if (argv.includes('--check') || argv.includes('--prune')) {
    const now = counts(), list = readList()
    if (!list) { writeList(now); console.log(`${LIST}: written, ${now.size} files`); return 0 }
    const loose = files(ROOTS.map(r => path.join(ROOT, r))).flatMap(f => looseAreas(fs.readFileSync(path.join(ROOT, f), 'utf8')).map(l => `${f}:${l}`))
    for (const at of loose) console.error(`${at}: hit-44 without a position (add relative): its area covers what lies around it`)
    const over = [...now].filter(([f, n]) => n > (list.get(f) ?? 0))
    for (const [f, n] of over) console.error(`${f}: ${n} raw control(s), ${list.get(f) ?? 0} allowed (node infra/scripts/phone-controls.mjs ${f})`)
    const lower = new Map([...list].map(([f, n]) => [f, Math.min(n, now.get(f) ?? 0)]).filter(([, n]) => n > 0))
    const stale = [...list].filter(([f, n]) => (lower.get(f) ?? 0) < n)
    if (argv.includes('--prune')) { if (stale.length) writeList(lower); console.log(`${LIST}: ${stale.length} lowered`) }
    else for (const [f, n] of stale) console.error(`${LIST}: ${f} has ${now.get(f) ?? 0} left, not ${n} (run with --prune)`)
    return over.length || loose.length || (!argv.includes('--prune') && stale.length) ? 1 : 0
  }
  const { found, out } = run(given.length ? given : undefined)
  const totals = {}
  const report = [...found.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([file, list]) => ({ file, found: list.sort((p, q) => p.line - q.line) }))
  for (const r of report) for (const f of r.found) totals[f.action] = (totals[f.action] ?? 0) + 1
  if (write) for (const [rel, text] of out) fs.writeFileSync(path.join(ROOT, rel), text)
  if (json) console.log(JSON.stringify({ totals, changed: [...out.keys()], files: report }, null, 2))
  else {
    if (!quiet) for (const r of report) for (const f of r.found) console.log(`${r.file}:${f.line}  ${f.shared ? f.tag : `<${f.tag}>`}  ${f.action}${f.why ? `  ${f.why}` : ''}`)
    console.log(`${write ? 'changed' : 'would change'} ${out.size} files; ${Object.entries(totals).map(([k, n]) => `${k} ${n}`).join(', ') || 'nothing found'}`)
  }
  return 0
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main()
