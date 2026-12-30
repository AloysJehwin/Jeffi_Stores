#!/usr/bin/env node
// The phone standard (one button size, one page structure below 768 px), read off what `shots --audit` measured
// (infra/scripts/razer/box-audit.mjs). Says per page what breaks which rule, with the control's text and place, and totals per
// rule. A ratchet: infra/scripts/mobile-audit-exceptions.json holds the findings that stay (`accepted`: a rule, a reason, and
// regexes on the finding's path, text, at, detail and, for a gap, the block above) and a limit per rule the totals may not pass; --update lowers the
// limits, never raises them. --compare says what moved between two runs, for "nothing changes from 768 px up".
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const EXCEPTIONS = 'infra/scripts/mobile-audit-exceptions.json'
export const RULES = Object.freeze(['height', 'tap', 'cut', 'row', 'edge', 'gap', 'radius', 'pad', 'nested', 'text', 'field-text', 'header-buttons', 'header-centre', 'header-icon', 'search', 'overflow', 'top', 'top-rows', 'note'])

const PHONE = 768 // the standard holds below this width
const TOL = 1 // positions are rounded and heights measured to 0.1 px
const SIZE = 32 // control height, an icon button's width, the least a finger gets
const MARK = 44 // a bare icon may be this big: without a box its size isn't seen
const EDGE = 16 // page edge, block padding, gap between blocks
const LIST_GAP = 12 // between cards of one list
const SEGMENT = SIZE - 6 // a segmented bar's option: the height less its 3 px frame
const RADIUS = 12
const SECTION = 40 // a gap this wide is a break between sections, not the step between blocks
const SMALL = 11
const FIELD_FONT = 16 // iOS zooms into a field with smaller text
const EPS = 0.01 // font sizes are computed, not measured: no pixel of slack, only float noise
const TITLE_MID = 14 // h1.y + 14: the middle of the title's first line
const HEADER_BAND = 24
const HEADER_OFF = 3
const ICON_ROOM = 40 // a title that starts further left has no page icon before it
const PICTURE = 72 // an "icon" bigger than this both ways is a picture link (box-audit's own card cut-off)
const BUTTONS = /^(button|icon|field|tab)$/
const BOXED = /^(button|icon|field)$/
const SEARCH = /search|find|look ?up/i
const TOP_SHARE = 0.35 // the top of a page, before its content, takes at most this much of the screen
const TOP_ROWS = 2 // rows of buttons, fields or chips above the content (tabs are the page's own navigation)
const NOTE_LINES = 3 // a coloured note higher than this needs a close button
const SAME_ROW = 10 // centres this close stand in one row, as box-audit's rows
const ABOVE = /^(button|icon|field|chip)$/

const off = (v, want) => Math.abs(v - want) > TOL
const num = v => String(Math.round(v * 10) / 10)
const clip = (s, n) => { const t = String(s ?? '').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
// A band from edge to edge is not a card: no edge, corners or cards inside to judge.
const bleeds = b => b.x === 0 && b.right === 0
// Cards of one list: the same edges, corners and classes one after the other.
// A highlighted card (a coloured edge or fill) is still one of its list: colours don't make blocks unalike.
const shape = cls => (cls ?? '').split(/\s+/).filter(c => !/^(?:[\w-]+:)*(?:border|bg|text|ring)-(?![0-9]|[xytrblse](?:-|$))/.test(c)).join(' ')
const alike = (p, b) => p.x === b.x && p.right === b.right && p.radius === b.radius && shape(p.cls) === shape(b.cls)
// The option of a segmented bar whose frame has the control height.
const segment = c => c.frame != null && !off(c.frame, SIZE) && !off(c.h, SEGMENT)
// Hidden until it has the focus (a keyboard's skip or "adjust" button): a finger never meets it.
const focusOnly = c => /(^|\s)sr-only(\s|$)/.test(c.cls ?? '') && /(^|\s)focus(-visible|-within)?:not-sr-only(\s|$)/.test(c.cls ?? '')

const MATCHED = ['path', 'text', 'at', 'detail', 'above']
// The shop and the business portal wear the store's own look: their titles have no page icon before them.
const STORE_LOOK = new Set(['storefront', 'business'])
const re = v => (v instanceof RegExp ? v : new RegExp(v))
const covers = (e, f) => e.rule === f.rule && MATCHED.every(k => e[k] == null || re(e[k]).test(f[k] ?? ''))

/**
 * What one page (a shots.json result) breaks. Nothing from 768 px up; without an audit only the sideways scroll.
 * One finding per control: a control that fails its height is not reported under tap too, unless `accepted` excuses its
 * height, so a small look that is accepted still needs its tap area.
 */
export function findings(result, accepted = [], { app = '' } = {}) {
  const a = result.audit
  const vw = a?.vw ?? result.width
  if (!(vw < PHONE)) return []
  const out = []
  const add = (rule, text, at, detail, y) => {
    const f = { rule, path: result.path, width: result.width, text: clip(text, 40), at: at ?? '', detail, ...(y == null ? {} : { y }) }
    out.push(f)
    return f
  }
  if (result.overflowX) add('overflow', '', result.wide?.[0] ?? '', `scrolls sideways ${result.overflowX}`)
  if (!a) return out
  // A closed side menu waits beside the screen.
  const controls = (a.controls ?? []).filter(c => c.layer !== 'drawer' && !focusOnly(c))

  for (const c of controls) {
    if (segment(c)) continue
    // An icon button is SIZE×SIZE, a bare icon up to 44; one wider than tall (a cell of a bar of icons) is judged by its height alone.
    const wrong = v => (c.kind === 'icon' && !c.boxed ? v < SIZE - TOL || v > MARK + TOL : off(v, SIZE))
    const cell = c.kind === 'icon' && c.w > c.h + TOL && c.w > SIZE + TOL
    const narrow = c.kind === 'icon' && !cell && wrong(c.w)
    const picture = c.kind === 'icon' && c.w > PICTURE && c.h > PICTURE
    if (BUTTONS.test(c.kind) && !picture && (wrong(c.h) || narrow)) {
      const f = add('height', c.text, c.at, narrow ? `${num(c.w)}×${num(c.h)}, want ${SIZE}×${SIZE}` : `h ${num(c.h)}, want ${SIZE}`, c.y)
      if (!accepted.some(e => covers(e, f))) continue
    }
    // Links inside a sentence are exempt.
    if (c.inline === false && c.kind !== 'card' && Math.min(...c.tap) < SIZE - TOL) add('tap', c.text, c.at, `tap ${c.tap[0]}×${c.tap[1]}, want ${SIZE}`, c.y)
  }
  for (const c of controls) if (c.cut) add('cut', c.text, c.at, `words ${num(c.cut)} high in a box of ${num(c.h)}`, c.y)

  for (const r of a.rows ?? []) {
    if (r.layer === 'top' || r.layer === 'drawer' || Math.max(...r.h) - Math.min(...r.h) <= TOL) continue
    add('row', r.text.join(', '), r.at, `h ${r.h.map(num).join(' / ')} in one line`, r.y)
  }

  // A boxed bar of the control height (a segmented bar, a field's frame) is a control: no card rules for it.
  const bar = b => /(^|\s)(max-md:)?h-control(\s|$)/.test(b.cls ?? '')
  const blocks = (a.blocks ?? []).filter(b => !bar(b)).sort((p, q) => p.top - q.top)
  // In the store's look its theme sets the corners and the shop's container the edge: only an edge under 16 or uneven is ours.
  const store = STORE_LOOK.has(app)
  const edgeOff = b => (store ? b.x < EDGE - TOL || b.right < EDGE - TOL || off(b.x, b.right) : off(b.x, EDGE) || off(b.right, EDGE))
  for (const b of blocks) {
    if (!bleeds(b) && edgeOff(b)) add('edge', b.text, b.cls, `x ${b.x} / right ${b.right}, want 16${store ? ' or more, the same both sides' : ''}`, b.top)
    if (!bleeds(b) && !store && off(b.radius, RADIUS)) add('radius', b.text, b.cls, `radius ${b.radius}, want 12`, b.top)
    if (b.pad.slice(0, 2).some(p => off(p, EDGE) && off(p, 0))) add('pad', b.text, b.cls, `pad ${b.pad[0]} / ${b.pad[1]}, want 16 or 0`, b.top)
    if (!bleeds(b) && b.nested > 0) add('nested', b.text, b.cls, `a card inside it${b.nested > 1 ? `, ${b.nested} deep` : ''}`, b.top)
  }
  // A heading or a control between two blocks makes the space theirs, not the blocks' step.
  const between = (lo, hi) => (a.bare ?? []).some(t => t.top < hi && t.bottom > lo) || controls.some(c => c.layer === 'page' && c.y < hi && c.y + c.h > lo)
  for (let i = 1; i < blocks.length; i++) {
    const p = blocks[i - 1], b = blocks[i], gap = b.top - p.bottom
    const list = alike(p, b)
    if (gap > 0 && gap < SECTION && off(gap, EDGE) && !(list && !off(gap, LIST_GAP)) && !between(p.bottom, b.top)) add('gap', b.text, b.cls, `gap ${gap} above it, want 16${list ? ' (12 in a list)' : ''}`, b.top).above = clip(p.text, 40)
  }

  // Size 0 draws nothing, so nobody has to read it.
  const tiny = Object.entries(a.small ?? {}).map(([s, n]) => [Number(s), n]).filter(([s]) => s > 0 && s < SMALL - EPS).sort(([p], [q]) => p - q)
  for (const [s, n] of tiny) {
    const first = (a.smallAt ?? []).find(x => Math.abs(x.size - s) < EPS)
    add('text', `${num(s)}px`, first?.at ?? '', `${n} text${n === 1 ? '' : 's'} at ${num(s)}px, want 11 or more${first ? `: "${clip(first.text, 30)}"` : ''}`, first?.y)
  }
  for (const c of controls) if (c.kind === 'field' && c.font < FIELD_FONT - EPS) add('field-text', c.text, c.at, `font ${num(c.font)}, want 16`, c.y)

  const h1 = a.h1
  if (h1) {
    const mid = h1.y + TITLE_MID
    const line = controls.filter(c => c.layer === 'page' && c.boxed && BOXED.test(c.kind) && c.x > h1.x && Math.abs(c.y + c.h / 2 - mid) <= HEADER_BAND)
    if (line.length > 2) add('header-buttons', h1.text, line[0].at, `${line.length} controls: ${line.map(c => c.text || c.kind).join(', ')}; want 2 at most`, h1.y)
    for (const c of line) {
      const d = c.y + c.h / 2 - mid
      if (Math.abs(d) > HEADER_OFF) add('header-centre', c.text, c.at, `centre ${num(Math.abs(d))} ${d > 0 ? 'below' : 'above'} the title line`, c.y)
    }
    if (h1.x < ICON_ROOM && !STORE_LOOK.has(app)) add('header-icon', h1.text, 'h1', `title at x ${h1.x}, want a page icon before it`, h1.y)
  }

  // Next to at most two buttons, the search field takes the rest of its line.
  const room = vw - 2 * EDGE - 2 * SIZE - 2 * 8
  for (const c of controls) if (c.kind === 'field' && SEARCH.test(c.text) && c.w < room - TOL) add('search', c.text, c.at, `w ${c.w}, want ${room} or more`, c.y)

  // The top of the page, before its content (box-audit's `content`): a third of the screen and two rows at most.
  const content = a.content
  if (content && a.vh > 0) {
    const share = content.top / a.vh
    if (content.top > Math.round(a.vh * TOP_SHARE) + TOL) add('top', content.text, content.at, `content starts at ${num(content.top)} of ${num(a.vh)} (${Math.round(share * 100)}%), want ${TOP_SHARE * 100}% or less`, content.top)
    const rows = topRows([...controls.filter(c => ABOVE.test(c.kind)), ...(a.chips ?? []).map(c => ({ ...c, kind: 'chip' }))], content.top)
    if (rows.length > TOP_ROWS) add('top-rows', rows.map(r => r[0].text || r[0].kind).join(' / '), rows[0][0].at, `${rows.length} rows of controls or chips above the content (${rows.map(r => r.map(c => c.text || c.kind).slice(0, 3).join(', ')).join(' / ')}), want ${TOP_ROWS} at most`, rows[0][0].y)
  }
  for (const n of a.notes ?? []) if (n.lines > NOTE_LINES && !n.close) add('note', n.text, n.at, `a coloured note ${n.lines} lines high with no close button, want ${NOTE_LINES} lines at most or a close button`, n.y)

  return out.sort((p, q) => RULES.indexOf(p.rule) - RULES.indexOf(q.rule))
}

/** The rows of the page's own controls and chips that end above `top`, top down: centres SAME_ROW apart stand in one. */
export function topRows(items, top) {
  const above = items.filter(c => c.layer === 'page' && c.y + c.h <= top + TOL).sort((p, q) => p.y + p.h / 2 - (q.y + q.h / 2))
  const rows = []
  for (const c of above) {
    const mid = c.y + c.h / 2
    const row = rows.find(r => Math.abs(r[0].y + r[0].h / 2 - mid) < SAME_ROW)
    if (row) row.push(c)
    else rows.push([c])
  }
  return rows
}

/** The findings no accepted entry covers: same rule, and its path, text, at and detail regexes (those it has) all match. */
export function applyExceptions(found, accepted = []) {
  return found.filter(f => !accepted.some(e => covers(e, f)))
}

/** The exceptions file, checked: every accepted entry names a rule and says why it stays. Throws with what is wrong. */
export function parseExceptions(raw, name = EXCEPTIONS) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw ?? {}
  if (!Array.isArray(data.accepted ?? [])) throw new Error(`${name}: accepted must be a list`)
  const accepted = (data.accepted ?? []).map((e, i) => {
    const where = `${name}: accepted[${i}]`
    if (!RULES.includes(e?.rule)) throw new Error(`${where}: unknown rule ${JSON.stringify(e?.rule)} (one of ${RULES.join(', ')})`)
    if (typeof e.reason !== 'string' || !e.reason.trim()) throw new Error(`${where} (${e.rule}) has no reason: say why it stays`)
    const out = { rule: e.rule, reason: e.reason }
    for (const k of MATCHED) {
      if (e[k] == null) continue
      try { out[k] = new RegExp(e[k]) } catch (err) { throw new Error(`${where}: ${k} is not a regex (${err.message})`) }
    }
    return out
  })
  const limits = data.limits ?? {}
  for (const [rule, n] of Object.entries(limits)) if (!RULES.includes(rule) || !Number.isInteger(n) || n < 0) throw new Error(`${name}: limits.${rule} must be a known rule with a whole number`)
  return { accepted, limits, data }
}

/** Rules whose total passed its limit, with how many too many. Rules without a limit never fail. */
export const overLimits = (totals, limits = {}) =>
  Object.fromEntries(Object.entries(totals).filter(([r, n]) => Number.isInteger(limits[r]) && n > limits[r]).map(([r, n]) => [r, n - limits[r]]))

export const exitCode = (totals, limits) => (Object.keys(overLimits(totals, limits)).length ? 1 : 0)

/** The limits after --update: each comes down to its total, never up; a rule without one starts at its total. */
export function nextLimits(limits = {}, totals = {}) {
  const out = { ...limits }
  for (const [rule, n] of Object.entries(totals)) out[rule] = Number.isInteger(out[rule]) ? Math.min(out[rule], n) : n
  return out
}

/** A shots.json, or the folder that holds one. */
export function readShots(file) {
  const at = fs.existsSync(file) && fs.statSync(file).isDirectory() ? path.join(file, 'shots.json') : file
  return { data: JSON.parse(fs.readFileSync(at, 'utf8')), from: at }
}

/**
 * Every phone-width page of the given shots.json contents (or their paths), its findings less the accepted ones, and
 * totals per rule. `exceptions` is what parseExceptions returns.
 */
export function audit(sets, { rules = RULES, exceptions = {} } = {}) {
  const { accepted: entries = [], limits = {} } = exceptions
  const pages = []
  let measured = 0, unmeasured = 0, accepted = 0
  for (const set of [].concat(sets)) {
    const { data, from } = typeof set === 'string' ? readShots(set) : set?.data ? set : { data: set ?? {}, from: null }
    const source = from ? path.basename(path.dirname(path.resolve(from))) : data.app ?? ''
    for (const r of data.results ?? []) {
      if (!((r.audit?.vw ?? r.width) < PHONE)) continue
      r.audit ? measured++ : unmeasured++
      const all = findings(r, entries, { app: data.app }).filter(f => rules.includes(f.rule))
      const kept = applyExceptions(all, entries)
      accepted += all.length - kept.length
      pages.push({ path: r.path, width: r.width, file: from && r.file ? path.join(path.dirname(from), r.file) : r.file ?? null, source, findings: kept })
    }
  }
  pages.sort((p, q) => (p.path < q.path ? -1 : p.path > q.path ? 1 : p.width - q.width))
  const totals = Object.fromEntries(rules.map(r => [r, 0]))
  for (const p of pages) for (const f of p.findings) totals[f.rule]++
  return { pages, totals, accepted, limits, over: overLimits(totals, limits), measured, unmeasured }
}

const CONTROL_KEYS = ['x', 'right', 'y', 'w', 'h']
const BLOCK_KEYS = ['x', 'right', 'top', 'bottom']
const moved = (p, q, keys) => keys.filter(k => Math.abs((q[k] ?? 0) - (p[k] ?? 0)) > TOL).map(k => `${k} ${num(p[k] ?? 0)}→${num(q[k] ?? 0)}`).join(', ')

// The n-th item with the same key on one side meets the n-th on the other.
function pair(was, now, key) {
  const left = new Map()
  for (const x of was) { const k = key(x); if (!left.has(k)) left.set(k, []); left.get(k).push(x) }
  const matched = [], added = [], used = new Set()
  for (const y of now) {
    const x = left.get(key(y))?.shift()
    if (x) { matched.push([x, y]); used.add(x) } else added.push(y)
  }
  return { matched, added, removed: was.filter(x => !used.has(x)) }
}

function changes(was, now) {
  const out = []
  const c = pair(was.controls ?? [], now.controls ?? [], x => `${x.kind}\0${x.text}\0${x.at}`)
  const control = (change, x, detail) => out.push({ what: 'control', change, kind: x.kind, text: x.text, at: x.at, detail })
  for (const [p, q] of c.matched) { const d = moved(p, q, CONTROL_KEYS); if (d) control('moved', q, d) }
  for (const q of c.added) control('added', q, `at y ${q.y}`)
  for (const p of c.removed) control('removed', p, `was at y ${p.y}`)
  const wb = was.blocks ?? [], nb = now.blocks ?? []
  const block = (change, b, detail) => out.push({ what: 'block', change, text: b.text, at: b.cls, detail })
  for (let i = 0; i < Math.max(wb.length, nb.length); i++) {
    if (!nb[i]) block('removed', wb[i], `was at y ${wb[i].top}`)
    else if (!wb[i]) block('added', nb[i], `at y ${nb[i].top}`)
    else { const d = moved(wb[i], nb[i], BLOCK_KEYS); if (d) block('moved', nb[i], d) }
  }
  if (Math.abs((now.height ?? 0) - (was.height ?? 0)) > TOL) out.push({ what: 'page', change: 'moved', text: '', at: '', detail: `height ${was.height}→${now.height}` })
  return out
}

/** What moved between two runs of the same pages (any width), matched by path and width. */
export function compare(before, after) {
  const key = r => `${r.path}\0${r.width}`
  const index = d => { const m = new Map(); for (const r of d?.results ?? []) if (!m.has(key(r))) m.set(key(r), r); return m }
  const was = index(before), now = index(after)
  const pages = []
  for (const k of new Set([...was.keys(), ...now.keys()])) {
    const p = was.get(k), q = now.get(k), r = p ?? q
    const page = { path: r.path, width: r.width, status: 'clean', moved: 0, added: 0, removed: 0, changes: [] }
    if (!p || !q) page.status = p ? 'before only' : 'after only'
    else if (!p.audit || !q.audit) page.status = 'unmeasured'
    else page.changes = changes(p.audit, q.audit)
    for (const x of page.changes) page[x.change]++
    if (page.changes.length) page.status = 'changed'
    pages.push(page)
  }
  pages.sort((p, q) => (p.path < q.path ? -1 : p.path > q.path ? 1 : p.width - q.width))
  const totals = { pages: pages.length, clean: 0, changed: 0, unmeasured: 0, 'before only': 0, 'after only': 0, moved: 0, added: 0, removed: 0 }
  for (const p of pages) { totals[p.status]++; for (const k of ['moved', 'added', 'removed']) totals[k] += p[k] }
  return { pages, totals }
}

const place = at => (at && at.length > 60 ? `…${at.slice(-59)}` : at)
// A file as the reader can follow it: relative while inside the working folder.
const shown = file => { const rel = path.relative(process.cwd(), file); return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : file }
const example = f => `${f.text ? `"${f.text}"` : '(no text)'} (${f.detail})${f.at ? ` at ${place(f.at)}` : ''}`
const USAGE = `usage: node infra/scripts/mobile-audit.mjs <shots.json>... [--json] [--rule <id>[,<id>]] [--exceptions <file>] [--update] [--quiet]
       node infra/scripts/mobile-audit.mjs --compare <before.json> <after.json> [--json]
rules: ${RULES.join(', ')}`

function report(r, { quiet, name }) {
  const several = new Set(r.pages.map(p => p.source)).size > 1
  if (!quiet) {
    for (const p of r.pages) {
      const by = new Map()
      for (const f of p.findings) by.set(f.rule, [...(by.get(f.rule) ?? []), f])
      for (const [rule, list] of by) console.log(`${p.path} @${p.width}${several ? ` (${p.source})` : ''}  ${rule}  ${list.length}×  ${list.slice(0, 3).map(example).join('; ')}`)
    }
    if (r.pages.some(p => p.findings.length)) console.log('')
  }
  console.log('totals:')
  for (const [rule, n] of Object.entries(r.totals)) console.log(`  ${rule.padEnd(15)} ${String(n).padStart(5)}${Number.isInteger(r.limits[rule]) ? `  limit ${r.limits[rule]}` : ''}`)
  console.log(`accepted: ${r.accepted}${name ? ` (${name})` : ''}`)
  console.log(`pages: ${r.measured} measured, ${r.pages.filter(p => p.findings.length).length} with findings${r.unmeasured ? `, ${r.unmeasured} not measured (shots without --audit)` : ''}`)
}

function compareReport(c) {
  for (const p of c.pages) {
    if (p.status === 'clean') continue
    const head = `${p.path} @${p.width}  `
    if (p.status !== 'changed') { console.log(`${head}${p.status}`); continue }
    const ex = p.changes.slice(0, 3).map(x => `${x.change} ${x.what}${x.text ? ` "${clip(x.text, 40)}"` : ''} (${x.detail})${x.at ? ` at ${place(x.at)}` : ''}`)
    console.log(`${head}${p.moved} moved, ${p.added} added, ${p.removed} removed: ${ex.join('; ')}`)
  }
  const t = c.totals
  console.log(`pages: ${t.pages} compared, ${t.clean} clean, ${t.changed} changed (${t.moved} moved, ${t.added} added, ${t.removed} removed), ${t['before only']} before only, ${t['after only']} after only${t.unmeasured ? `, ${t.unmeasured} not measured` : ''}`)
}

export function main(argv = process.argv.slice(2), root = ROOT) {
  const o = { files: [], rules: RULES, json: false, quiet: false, update: false, compare: false, exceptions: null }
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i]
    if (v === '--json') o.json = true
    else if (v === '--quiet') o.quiet = true
    else if (v === '--update') o.update = true
    else if (v === '--compare') o.compare = true
    else if (v === '--rule' || v.startsWith('--rule=')) o.rules = (v === '--rule' ? argv[++i] ?? '' : v.slice(7)).split(',').map(s => s.trim()).filter(Boolean)
    else if (v === '--exceptions' || v.startsWith('--exceptions=')) o.exceptions = v === '--exceptions' ? argv[++i] : v.slice(13)
    else if (v === '--help' || v === '-h') { console.log(USAGE); return 0 }
    else if (v.startsWith('--')) { console.error(`mobile-audit: unknown option ${v}\n${USAGE}`); return 2 }
    else o.files.push(v)
  }
  const fail = msg => { console.error(`mobile-audit: ${msg}`); return 2 }
  const unknown = o.rules.filter(r => !RULES.includes(r))
  if (unknown.length || !o.rules.length) return fail(`unknown rule ${unknown.join(', ') || '(none given)'}; rules: ${RULES.join(', ')}`)
  try {
    if (o.compare) {
      if (o.files.length !== 2 || o.update) return fail(`--compare takes a before and an after shots.json\n${USAGE}`)
      const c = compare(readShots(o.files[0]).data, readShots(o.files[1]).data)
      if (o.json) console.log(JSON.stringify(c, null, 2))
      else compareReport(c)
      return c.totals.changed ? 1 : 0
    }
    if (!o.files.length) return fail(`no shots.json given\n${USAGE}`)
    const fallback = path.join(root, EXCEPTIONS)
    if (o.exceptions && !fs.existsSync(o.exceptions)) return fail(`${o.exceptions} does not exist`)
    const file = o.exceptions ?? (fs.existsSync(fallback) ? fallback : null)
    const target = file ?? fallback
    const name = shown(target)
    const ex = file ? parseExceptions(fs.readFileSync(file, 'utf8'), name) : parseExceptions({})
    const r = audit(o.files, { rules: o.rules, exceptions: ex })
    let lowered = []
    if (o.update) {
      // An empty run would bring every limit down to nothing.
      if (!r.measured) return fail('nothing was measured (shots without --audit?): limits left as they were')
      const next = nextLimits(ex.limits, r.totals)
      lowered = Object.entries(next).filter(([k, n]) => ex.limits[k] !== n).map(([k, n]) => `${k} ${ex.limits[k] ?? 'none'} → ${n}`)
      fs.writeFileSync(target, `${JSON.stringify({ ...(file ? ex.data : { accepted: [] }), limits: next }, null, 2)}\n`)
      Object.assign(r, { limits: next, over: overLimits(r.totals, next) })
    }
    const { measured, unmeasured, ...out } = r
    if (o.json) console.log(JSON.stringify({ ...out, pages: out.pages.map(({ source, ...p }) => p), measured }, null, 2))
    else report(r, { quiet: o.quiet, name: file ? name : null })
    if (o.update) console.error(lowered.length ? `mobile-audit: limits updated in ${name}: ${lowered.join(', ')}` : 'mobile-audit: limits unchanged, none can come down')
    const stale = Object.entries(r.limits).filter(([k, n]) => k in r.totals && r.totals[k] < n)
    if (stale.length && !o.update) console.error(`mobile-audit: limits can come down (run with --update): ${stale.map(([k, n]) => `${k} ${n} → ${r.totals[k]}`).join(', ')}`)
    for (const [rule, n] of Object.entries(r.over)) console.error(`mobile-audit: ${rule} has ${r.totals[rule]} findings, ${n} over its limit of ${r.limits[rule]}: fix them, or accept one with a reason in ${name}`)
    if (!measured && !unmeasured) console.error('mobile-audit: no page below 768 px in these shots')
    return exitCode(r.totals, r.limits)
  } catch (err) {
    return fail(err.message)
  }
}

// exitCode, not exit(): a long --json report into a pipe must finish writing first.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main()
