#!/usr/bin/env node
// Every KPI card and chart of the store admin and the staff console stands in an adjustable area (WidgetArea), so a
// shop can change, hide or add to each card. A small JSX scanner (no parser: the conventions job installs nothing)
// follows each card up to its page, through the variable or helper holding it and every use of its component, until it
// meets a <WidgetArea> or <ListCards>. An area's child that draws two cards or more is reported too (a fragment's
// children are the area's own).
// Allowlist: infra/scripts/adjustable-cards-allowlist.txt, `<path> <Component|*> # why`.
//   node infra/scripts/check-adjustable-cards.mjs [--all: allowlisted findings too] [--prune: drop stale allowlist lines]
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const ALLOWLIST = 'infra/scripts/adjustable-cards-allowlist.txt'
const CORE = 'infra/shared/store-core/src'
export const ROOTS = ['admin-service/src/', `${CORE}/components/admin/`, 'controller-service/src/']
// The areas' own machinery, and the ecom site's pictures of the admin.
const SKIP = [new RegExp(`^${CORE}/components/admin/widgets/`), /\/_demos?\//]
const ALIASES = [
  ['admin-service/', { '@/': CORE, '@admin/': 'admin-service/src' }],
  ['controller-service/', { '@/': CORE, '@controller/': 'controller-service/src' }],
  ['', { '@/': CORE }],
]

export const AREA_TAGS = new Set(['WidgetArea', 'ListCards'])
// The kit's cards and the pages' own.
export const CARD_TAGS = new Set([
  'Kpi', 'ChartCard', 'KeyedTrendCard', 'RankedBarsCard', 'MixDonutCard', 'AttentionList', 'DashCard',
  'StatTile', 'KpiCard', 'QuietStat', 'KpiTile', 'RevenueCard', 'MixCard', 'CohortHeatmap', 'RfmGrid', 'ChannelsCard', 'SignupsCard',
  'GeographyCard', 'ShareCard', 'AgingDonutCard', 'RfqTrendChart', 'CustomerEngagementChart', 'RevenueExpenseCard',
  'StockValueDonutCard', 'TopStockValueCard', 'RevenueTrendChart', 'ProductBreakdownChart',
])
// A card when it holds a chart.
export const HOLDER_TAGS = new Set(['Section', 'Card'])
export const CHART_RE = /(?:Chart|Donut|Sparkline|Heatmap|Bars)$|^(?:TrendLines|DonutSplit|FunnelBar)$/
const NOT_CHART = new Set(['LoadingChart'])
// What a dialog or menu holds is not on the page (a phone's detail sheet is: it is the record's page there).
const OVERLAY_RE = /(?:Dialog|Modal|Popover|Tooltip|Menu)$/
// Loading twins draw the page's shape, not its cards.
const TWIN_RE = /(?:Skeleton|Loading)$/
const TWIN_FILE = /\/loading\.tsx$/

const isChart = tag => CHART_RE.test(tag) && !NOT_CHART.has(tag)
const tagOf = name => name.slice(name.lastIndexOf('.') + 1)
const ID_START = /[A-Za-z_$]/
const ID = /[\w$]/
// After one of these a `<` or `/` starts a value (JSX, a regex), not an operator.
const VALUE_WORDS = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await', 'instanceof', 'default', 'extends'])
const startsValue = p => (p.kind === 'punct' && !/^[)\]}]$/.test(p.text)) || (p.kind === 'word' && VALUE_WORDS.has(p.text))
const OPS = ['===', '!==', '...', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '<<', '>>']
// A bracket or element opened in one of these holds what follows: the variable or helper it belongs to.
const HOLDER_RES = [
  /(?:^|[^\w$.])(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]{0,160})?=(?![=>])[^;{}]*$/,
  /(?:^|[^\w$.])(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]{0,160})?=\s*(?:async\s*)?\((?:[^()]|\([^()]*\))*\)\s*(?::[^=;{]{0,160})?=>\s*$/,
  /(?:^|[^\w$.])function\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\((?:[^()]|\([^()]*\))*\)\s*(?::[^{;]{0,160})?$/,
]

/** The JSX elements of a file, the variables and helpers that hold them, and the code with strings, comments and text blanked. */
export function scan(src) {
  const n = src.length
  const out = src.split('')
  const blank = (a, b) => {
    for (let k = a; k < b && k < n; k++) if (out[k] !== '\n') out[k] = ' '
  }
  const elements = []
  const holders = []
  const frames = []
  const open = []
  const stack = [{ mode: 'js', depth: 0, close: false }]
  let prev = { kind: 'punct', text: ';' }
  let i = 0
  let broken = 0

  const openFrame = pos => {
    let h = null
    // A top-level declaration is no holder: its uses are followed across files.
    if (frames.length) {
      const win = Math.max(0, pos - 400)
      const all = out.slice(win, pos).join('')
      // Without semicolons a statement ends at a line break: only the last declaration can hold the bracket, and only if
      // no other statement starts after it.
      const last = [...all.matchAll(/(?:^|[^\w$.])(?:const|let|var|function)\s/g)].pop()
      const from = win + (last?.index ?? 0)
      const pre = last ? all.slice(last.index) : ''
      for (const re of /\n\s*(?:return|if|for|while|switch|throw|case|default|break|continue|try|export)\b/.test(pre) ? [] : HOLDER_RES) {
        const m = re.exec(pre)
        if (!m) continue
        const kw = m[0].search(/(?:const|let|var|function)\s/)
        h = { name: m[1], at: from + m.index + m[0].indexOf(m[1], kw + 3), start: pos, end: n }
        holders.push(h)
        break
      }
    }
    frames.push(h)
  }
  const closeFrame = pos => {
    const h = frames.pop()
    if (h) h.end = pos
  }
  const strEnd = (at, escapes) => {
    const q = src[at]
    let j = at + 1
    while (j < n) {
      if (escapes && src[j] === '\\') j += 2
      else if (src[j] === q) return j + 1
      else if (escapes && src[j] === '\n') return j
      else j++
    }
    return n
  }
  const regexEnd = at => {
    let j = at + 1
    let cls = false
    while (j < n) {
      const c = src[j]
      if (c === '\\') j += 2
      else if (c === '\n') return j
      else if (cls) (c === ']' && (cls = false), j++)
      else if (c === '[') (cls = true), j++
      else if (c === '/') {
        j++
        break
      } else j++
    }
    while (j < n && /[a-z]/.test(src[j])) j++
    return j
  }
  const startElement = (at, inJs) => {
    let j = at + 1
    let name = ''
    if (src[j] !== '>') {
      while (j < n && /[\w$.:-]/.test(src[j])) j++
      name = src.slice(at + 1, j)
      // <DataTable<Row> …>: type arguments.
      if (src[j] === '<') {
        let d = 0
        for (; j < n; j++) {
          if (src[j] === '=' && src[j + 1] === '>') j++
          else if (src[j] === '<') d++
          else if (src[j] === '>' && --d === 0) {
            j++
            break
          }
        }
      }
    }
    const el = { name, start: at, openEnd: -1, end: -1, parent: open.length ? open[open.length - 1] : null, js: inJs }
    elements.push(el)
    open.push(el)
    if (inJs) openFrame(at)
    if (name === '') {
      el.openEnd = j + 1
      stack.push({ mode: 'children', el })
      return j + 1
    }
    stack.push({ mode: 'tag', el })
    return j
  }
  const endElement = (el, at) => {
    el.end = at
    if (el.openEnd < 0) el.openEnd = at
    open.pop()
    stack.pop()
    if (el.js) {
      closeFrame(at)
      prev = { kind: 'jsx', text: '' }
    }
  }

  while (i < n) {
    const top = stack[stack.length - 1]
    const c = src[i]
    if (top.mode === 'tpl') {
      if (c === '\\') blank(i, i + 2), (i += 2)
      else if (c === '`') stack.pop(), (prev = { kind: 'str', text: '' }), i++
      else if (c === '$' && src[i + 1] === '{') stack.push({ mode: 'js', depth: 0, close: true }), (prev = { kind: 'punct', text: '{' }), (i += 2)
      else blank(i, i + 1), i++
      continue
    }
    if (top.mode === 'children') {
      if (c === '{') {
        stack.push({ mode: 'js', depth: 0, close: true })
        prev = { kind: 'punct', text: '{' }
        i++
      } else if (c === '<' && src[i + 1] === '/') {
        const j = src.indexOf('>', i)
        endElement(top.el, j < 0 ? n : j + 1)
        i = j < 0 ? n : j + 1
      } else if (c === '<') i = startElement(i, false)
      else {
        let j = i
        while (j < n && src[j] !== '{' && src[j] !== '<') j++
        blank(i, j)
        i = j
      }
      continue
    }
    if (top.mode === 'tag') {
      if (c === '/' && src[i + 1] === '>') {
        endElement(top.el, i + 2)
        i += 2
      } else if (c === '>') {
        top.el.openEnd = i + 1
        stack.pop()
        stack.push({ mode: 'children', el: top.el })
        i++
      } else if (c === '{') {
        stack.push({ mode: 'js', depth: 0, close: true })
        prev = { kind: 'punct', text: '{' }
        i++
      } else if (c === '"' || c === "'") {
        const j = strEnd(i, false)
        blank(i + 1, j - 1)
        i = j
      } else if (c === '/' && src[i + 1] === '*') {
        const j = src.indexOf('*/', i + 2)
        blank(i, j < 0 ? n : j + 2)
        i = j < 0 ? n : j + 2
      } else if (c === '/' && src[i + 1] === '/') {
        const j = src.indexOf('\n', i)
        blank(i, j < 0 ? n : j)
        i = j < 0 ? n : j
      } else if (c === '<') i = startElement(i, false)
      else i++
      continue
    }
    // JavaScript.
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') i++
    else if (c === '/' && src[i + 1] === '/') {
      const j = src.indexOf('\n', i)
      blank(i, j < 0 ? n : j)
      i = j < 0 ? n : j
    } else if (c === '/' && src[i + 1] === '*') {
      const j = src.indexOf('*/', i + 2)
      blank(i, j < 0 ? n : j + 2)
      i = j < 0 ? n : j + 2
    } else if (c === '"' || c === "'") {
      const j = strEnd(i, true)
      blank(i + 1, j - 1)
      i = j
      prev = { kind: 'str', text: '' }
    } else if (c === '`') {
      stack.push({ mode: 'tpl' })
      i++
    } else if (c === '/' && startsValue(prev)) {
      const j = regexEnd(i)
      blank(i + 1, j)
      i = j
      prev = { kind: 'str', text: '' }
    } else if (c === '<' && startsValue(prev) && (src[i + 1] === '>' || ID_START.test(src[i + 1] ?? '')) && !/^<[A-Za-z_$][\w$]*\s*(?:,|extends\b)/.test(src.slice(i, i + 80))) {
      i = startElement(i, true)
    } else if (c === '{' || c === '(' || c === '[') {
      if (c === '{') top.depth++
      openFrame(i)
      prev = { kind: 'punct', text: c }
      i++
    } else if (c === '}') {
      if (top.depth === 0 && top.close) stack.pop()
      else {
        if (top.depth === 0) broken++
        top.depth = Math.max(0, top.depth - 1)
        closeFrame(i + 1)
      }
      prev = { kind: 'punct', text: '}' }
      i++
    } else if (c === ')' || c === ']') {
      closeFrame(i + 1)
      prev = { kind: 'punct', text: c }
      i++
    } else if (ID_START.test(c)) {
      let j = i + 1
      while (j < n && ID.test(src[j])) j++
      prev = { kind: 'word', text: src.slice(i, j) }
      i = j
    } else if (c >= '0' && c <= '9') {
      let j = i + 1
      while (j < n && /[\w.]/.test(src[j])) j++
      prev = { kind: 'num', text: '' }
      i = j
    } else {
      const op = OPS.find(o => src.startsWith(o, i)) ?? c
      prev = { kind: 'punct', text: op }
      i += op.length
    }
  }
  for (const el of elements) if (el.end < 0) (el.end = n), broken++
  return { code: out.join(''), elements, holders, broken }
}

const DECL_RE = /^(?:export[ \t]+)?(?:default[ \t]+)?(?:async[ \t]+)?(?:function\b[ \t]*\*?[ \t]*([A-Za-z_$][\w$]*)?|(?:const|let|var|class)[ \t]+([A-Za-z_$][\w$]*))|^export[ \t]+default\b/gm

/** Top-level declarations, in order: name, where it starts, where its name stands. */
export function declsOf(code) {
  const out = []
  for (const m of code.matchAll(DECL_RE)) {
    const name = m[1] ?? m[2] ?? 'default'
    out.push({ name, start: m.index, at: m[1] || m[2] ? m.index + m[0].lastIndexOf(name) : -1 })
  }
  return out
}

const list = text =>
  text
    .split(',')
    .map(s => s.trim())
    .filter(s => s && !s.startsWith('type '))
    .map(s => {
      const [a, b] = s.split(/\s+as\s+/)
      return [a.trim(), (b ?? a).trim()]
    })

/** What a file exports (name -> local name) and passes on from elsewhere. */
export function exportsOf(src) {
  const local = new Map()
  const named = []
  const star = []
  for (const m of src.matchAll(/^export[ \t]+(?:async[ \t]+)?(?:function\b[ \t]*\*?[ \t]*|const[ \t]+|let[ \t]+|var[ \t]+|class[ \t]+)([A-Za-z_$][\w$]*)/gm)) local.set(m[1], m[1])
  for (const m of src.matchAll(/^export[ \t]+default[ \t]+(?:async[ \t]+)?(?:function\b[ \t]*\*?[ \t]*|class[ \t]+)([A-Za-z_$][\w$]*)?/gm)) local.set('default', m[1] ?? 'default')
  for (const m of src.matchAll(/^export[ \t]+default[ \t]+(?:(?:React\.)?(?:memo|forwardRef)\(\s*)?([A-Za-z_$][\w$]*)\s*\)?[ \t]*;?[ \t]*$/gm)) if (!/^(?:function|class|async)$/.test(m[1])) local.set('default', m[1])
  for (const m of src.matchAll(/^export[ \t]*(?:type[ \t]+)?\{([^}]*)\}[ \t]*(?:from[ \t]*['"]([^'"]+)['"])?/gm)) {
    for (const [a, b] of list(m[1])) m[2] ? named.push({ name: b, imported: a, spec: m[2] }) : local.set(b, a)
  }
  for (const m of src.matchAll(/^export[ \t]*\*[ \t]*from[ \t]*['"]([^'"]+)['"]/gm)) star.push(m[1])
  return { local, named, star }
}

/** Imported names: local -> { spec, name }, and where the import statements stand. */
export function importsOf(src) {
  const names = new Map()
  const ranges = []
  for (const m of src.matchAll(/^import[ \t]+(type[ \t]+)?([\s\S]*?)[ \t]*from[ \t]*['"]([^'"]+)['"]/gm)) {
    ranges.push([m.index, m.index + m[0].length])
    if (m[1]) continue
    const clause = m[2].trim()
    const brace = clause.indexOf('{')
    const head = (brace < 0 ? clause : clause.slice(0, brace)).replace(/,\s*$/, '').trim()
    if (head && !head.startsWith('*')) names.set(head, { spec: m[3], name: 'default' })
    if (brace >= 0) for (const [a, b] of list(clause.slice(brace + 1, clause.indexOf('}')))) names.set(b, { spec: m[3], name: a })
  }
  const lazy = /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:dynamic|lazy|React\.lazy)\(\s*(?:async\s*)?\(\)\s*=>\s*import\(\s*['"]([^'"]+)['"]\s*\)(?:\s*\.then\(\s*\(?\s*([A-Za-z_$][\w$]*)\s*\)?\s*=>\s*\(?\s*(?:\{\s*default\s*:\s*)?\3\.([A-Za-z_$][\w$]*))?/g
  for (const m of src.matchAll(lazy)) names.set(m[1], { spec: m[2], name: m[4] ?? 'default' })
  return { names, ranges }
}

const TRY = ['', '.tsx', '.ts', '/index.tsx', '/index.ts']

/** The repository file a module path names, or null for a package. */
export function resolveSpec(from, spec, has) {
  let base = null
  if (spec.startsWith('.')) base = path.posix.join(path.posix.dirname(from), spec)
  else {
    const aliases = ALIASES.find(([p]) => from.startsWith(p))[1]
    const hit = Object.keys(aliases).find(a => spec.startsWith(a))
    if (hit) base = `${aliases[hit]}/${spec.slice(hit.length)}`
  }
  if (base === null) return null
  for (const ext of TRY) if (has(base + ext)) return base + ext
  return null
}

const lineOf = (code, at) => code.slice(0, at).split('\n').length
const escapeRe = s => s.replace(/[$]/g, '\\$&')

/**
 * Cards outside any area, and children of an area that hold several cards. `files` maps a repository path to its
 * source; `inScope(path)` says which files' cards are checked (the others only resolve imports).
 */
export function analyse(files, inScope = () => true) {
  const has = f => files.has(f)
  const memo = new Map()
  const info = f => {
    if (memo.has(f)) return memo.get(f)
    const src = files.get(f)
    const s = scan(src)
    const it = { ...s, src, decls: declsOf(s.code), imports: importsOf(src), exports: exportsOf(src), refs: new Map() }
    memo.set(f, it)
    return it
  }
  const declAt = (it, at) => {
    let d = null
    for (const x of it.decls) {
      if (x.start > at) break
      d = x
    }
    if (!d) return null
    const next = it.decls[it.decls.indexOf(d) + 1]
    return { ...d, end: next ? next.start : it.code.length }
  }
  const inImport = (it, at) => it.imports.ranges.some(([a, b]) => at >= a && at < b)
  // Where a name is used in a file: not a property, not its own declaration, not a type, not an import or export list.
  const refsOf = (it, name) => {
    if (it.refs.has(name)) return it.refs.get(name)
    const out = []
    for (const m of it.code.matchAll(new RegExp(`(?<![\\w$.])${escapeRe(name)}(?![\\w$])`, 'g'))) {
      const at = m.index
      if (inImport(it, at) || /typeof\s+$/.test(it.code.slice(Math.max(0, at - 8), at))) continue
      const ls = it.code.lastIndexOf('\n', at - 1) + 1
      if (/^export[ \t]*(?:type[ \t]+)?\{/.test(it.code.slice(ls, at))) continue
      out.push(at)
    }
    it.refs.set(name, out)
    return out
  }
  const elementAt = (it, at) => {
    let best = null
    for (const el of it.elements) {
      if (el.start > at) break
      if (at < el.end) best = el
    }
    return best
  }
  const ancestors = function* (el) {
    for (let e = el; e; e = e.parent) yield e
  }
  const inArea = (it, at) => {
    for (const e of ancestors(elementAt(it, at))) if (AREA_TAGS.has(tagOf(e.name))) return true
    return false
  }
  const inOverlay = el => {
    for (const e of ancestors(el)) if (OVERLAY_RE.test(tagOf(e.name))) return true
    return false
  }

  // Which files use a definition: `${file}#${local name}` -> [{ file, local }].
  let users = null
  const definition = (file, name, depth = 0) => {
    if (!file || depth > 8) return null
    const ex = info(file).exports
    if (ex.local.has(name)) return { file, name: ex.local.get(name) }
    for (const r of ex.named) if (r.name === name) return definition(resolveSpec(file, r.spec, has), r.imported, depth + 1)
    for (const s of ex.star) {
      const d = definition(resolveSpec(file, s, has), name, depth + 1)
      if (d) return d
    }
    return null
  }
  const usersOf = (file, name) => {
    if (!users) {
      users = new Map()
      for (const f of files.keys()) {
        if (!/\.tsx$/.test(f)) continue
        for (const [local, imp] of info(f).imports.names) {
          const d = definition(resolveSpec(f, imp.spec, has), imp.name)
          if (!d) continue
          const k = `${d.file}#${d.name}`
          if (!users.has(k)) users.set(k, [])
          users.get(k).push({ file: f, local })
        }
      }
    }
    return users.get(`${file}#${name}`) ?? []
  }

  const spanOf = (file, name) => {
    const it = info(file)
    const d = it.decls.find(x => x.name === name)
    return d ? declAt(it, d.start) : null
  }
  // The definition an element's tag names: a declaration of its file, or what it imports.
  const tagMemo = new Map()
  const resolveTag = (file, tag) => {
    const k = `${file}#${tag}`
    if (tagMemo.has(k)) return tagMemo.get(k)
    const it = info(file)
    let def = null
    if (it.decls.some(d => d.name === tag)) def = { file, name: tag }
    else {
      const imp = it.imports.names.get(tag)
      if (imp) def = definition(resolveSpec(file, imp.spec, has), imp.name)
    }
    tagMemo.set(k, def)
    return def
  }
  const component = (file, el) => (/^[A-Z]/.test(el.name) && !el.name.includes('.') ? resolveTag(file, el.name) : null)

  const holdsChart = (it, el) => it.elements.some(e => e.start > el.start && e.start < el.end && isChart(tagOf(e.name)))
  const inHolder = el => {
    for (let e = el.parent; e; e = e.parent) if (CARD_TAGS.has(tagOf(e.name)) || HOLDER_TAGS.has(tagOf(e.name))) return true
    return false
  }
  const cardLike = (it, el) => {
    const tag = tagOf(el.name)
    if (CARD_TAGS.has(tag)) return true
    if (HOLDER_TAGS.has(tag)) return holdsChart(it, el)
    return isChart(tag) && !inHolder(el)
  }
  // A component that draws one card and nothing around it (SummaryCard -> Kpi): its uses are the cards.
  const derivedMemo = new Map()
  const derived = def => {
    if (!def) return false
    const k = `${def.file}#${def.name}`
    if (derivedMemo.has(k)) return derivedMemo.get(k)
    derivedMemo.set(k, false)
    const span = spanOf(def.file, def.name)
    let ok = false
    if (span && /^[A-Z]/.test(def.name) && !CARD_TAGS.has(def.name)) {
      const it = info(def.file)
      const roots = it.elements.filter(e => e.start >= span.start && e.start < span.end && (!e.parent || e.parent.start < span.start))
      ok = roots.length > 0 && roots.every(e => cardLike(it, e) || derived(component(def.file, e)))
    }
    derivedMemo.set(k, ok)
    return ok
  }
  const isCard = (file, it, el) => cardLike(it, el) || (!(isChart(tagOf(el.name)) && inHolder(el)) && derived(component(file, el)))
  // The prop of `e` that `at` stands in: `kpis` in <Tab kpis={d => …at…}>, else its children.
  const propAt = (it, e, at) => {
    if (e.openEnd < 0 || at >= e.openEnd) return 'children'
    for (const m of it.code.slice(e.start, at).matchAll(/\s([A-Za-z_][\w$]*)=\{/g)) {
      const rest = it.code.slice(e.start + m.index + m[0].length, at)
      let depth = 1
      for (const c of rest) if (depth > 0) depth += c === '{' ? 1 : c === '}' ? -1 : 0
      if (depth > 0) return m[1]
    }
    return 'children'
  }
  // A component that puts what it is given (its children, or the prop named) into an area.
  const wrapsMemo = new Map()
  const wrapsInArea = (def, prop) => {
    if (!def) return false
    const k = `${def.file}#${def.name}#${prop}`
    if (wrapsMemo.has(k)) return wrapsMemo.get(k)
    const span = spanOf(def.file, def.name)
    const it = info(def.file)
    let ok = false
    if (span) for (const m of it.code.slice(span.start, span.end).matchAll(new RegExp(`(?<![\\w$])${escapeRe(prop)}(?![\\w$])`, 'g'))) if (inArea(it, span.start + m.index)) ok = true
    wrapsMemo.set(k, ok)
    return ok
  }

  const topMemo = new Map()
  const topCovered = (file, decl, seen) => {
    const k = `${file}#${decl.name}`
    if (topMemo.has(k)) return topMemo.get(k)
    if (seen.has(k)) return false
    seen.add(k)
    const it = info(file)
    const uses = refsOf(it, decl.name)
      .filter(at => at !== decl.at && !(at >= decl.start && at < decl.end))
      .map(at => ({ file, at }))
    for (const u of usersOf(file, decl.name)) for (const at of refsOf(info(u.file), u.local)) uses.push({ file: u.file, at })
    const ok = uses.length > 0 && uses.every(u => covered(u.file, u.at, seen))
    seen.delete(k)
    topMemo.set(k, ok)
    return ok
  }
  const covered = (file, at, seen) => {
    const it = info(file)
    if (inArea(it, at)) return true
    const el = elementAt(it, at)
    if (el && inOverlay(el)) return true
    for (let e = el && el.start === at ? el.parent : el; e; e = e.parent) if (wrapsInArea(component(file, e), propAt(it, e, at))) return true
    const decl = declAt(it, at)
    let h = null
    for (const x of it.holders) if (x.start <= at && at < x.end && (!h || x.start >= h.start)) h = x
    if (h && decl && h.start > decl.start) {
      const k = `${file}@${h.at}`
      if (seen.has(k)) return false
      const refs = refsOf(it, h.name).filter(r => r !== h.at && r >= decl.start && r < decl.end && !(r >= h.start && r < h.end))
      if (refs.length) {
        seen.add(k)
        const ok = refs.some(r => covered(file, r, seen))
        seen.delete(k)
        return ok
      }
    }
    return decl ? topCovered(file, decl, seen) : false
  }
  // Inside a card's own definition, or a loading twin: not a card of the page.
  const ownCard = (file, name) => CARD_TAGS.has(name) || isChart(name) || TWIN_RE.test(name) || TWIN_FILE.test(file) || derived({ file, name })

  // How many cards an element draws: its own, those inside it, those of the components it renders. What stands in for a
  // card while it loads (a Suspense fallback) is not one more.
  const countMemo = new Map()
  const cardsIn = (file, el, depth) => {
    const it = info(file)
    if (AREA_TAGS.has(tagOf(el.name))) return 0
    if (CARD_TAGS.has(tagOf(el.name)) || derived(component(file, el))) return 1
    let n = cardLike(it, el) ? 1 : 0
    for (const e of it.elements) {
      if (e.start <= el.start || e.start >= el.end) continue
      let blocked = false
      for (let p = e.parent; p && p !== el; p = p.parent) if (AREA_TAGS.has(tagOf(p.name)) || isCard(file, it, p)) blocked = true
      if (blocked || AREA_TAGS.has(tagOf(e.name)) || TWIN_RE.test(tagOf(e.name)) || (isChart(tagOf(e.name)) && inHolder(e))) continue
      if (isCard(file, it, e)) n++
      else if (depth < 3) n += componentCards(component(file, e), depth + 1)
    }
    if (depth < 3 && !cardLike(it, el)) n += componentCards(component(file, el), depth + 1)
    return n
  }
  const componentCards = (def, depth) => {
    if (!def) return 0
    if (derived(def)) return 1
    const k = `${def.file}#${def.name}`
    if (countMemo.has(k)) return countMemo.get(k)
    countMemo.set(k, 0)
    const it = info(def.file)
    const span = spanOf(def.file, def.name)
    let n = 0
    if (span)
      for (const e of it.elements) {
        if (e.start < span.start || e.start >= span.end) continue
        let p = e.parent
        while (p && p.start >= span.start && !AREA_TAGS.has(tagOf(p.name)) && !isCard(def.file, it, p)) p = p.parent
        if ((p && p.start >= span.start) || TWIN_RE.test(tagOf(e.name)) || (isChart(tagOf(e.name)) && inHolder(e))) continue
        if (isCard(def.file, it, e)) n++
        else if (depth < 3 && e.name !== def.name) n += componentCards(component(def.file, e), depth + 1)
      }
    countMemo.set(k, n)
    return n
  }

  const findings = []
  for (const file of files.keys()) {
    if (!/\.tsx$/.test(file) || !inScope(file)) continue
    const it = info(file)
    for (const el of it.elements) {
      const tag = tagOf(el.name)
      if (AREA_TAGS.has(tag) && el.name === tag) {
        for (const child of it.elements) {
          if ((child.parent !== el && !(child.parent?.parent === el && child.parent.name === '')) || child.name === '' || tagOf(child.name) === 'SplitRow') continue
          const n = cardsIn(file, child, 0)
          if (n > 1) {
            const decl = declAt(it, child.start)
            findings.push({ kind: 'several', file, decl: decl?.name ?? '-', line: lineOf(it.code, child.start), tag: child.name || 'fragment', n })
          }
        }
        continue
      }
      if (!isCard(file, it, el) || inOverlay(el)) continue
      const decl = declAt(it, el.start)
      if (decl ? ownCard(file, decl.name) : TWIN_FILE.test(file)) continue
      if (!covered(file, el.start, new Set())) findings.push({ kind: 'outside', file, decl: decl?.name ?? '-', line: lineOf(it.code, el.start), tag: el.name })
    }
  }
  const broken = [...memo.entries()].filter(([f, it]) => it.broken && inScope(f)).map(([f]) => f)
  return { findings, broken }
}

const LINE = /^(\S+)\s+(\S+)(?:\s+(#.*))?$/

export function parseAllowlist(text) {
  const out = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const m = LINE.exec(line)
    if (m) out.push({ file: m[1], decl: m[2], why: m[3] ?? '' })
  }
  return out
}

/** Findings no allowlist line names, and lines that name nothing found. */
export function compare(findings, allow) {
  const hit = (a, f) => a.file === f.file && (a.decl === '*' || a.decl === f.decl)
  return { open: findings.filter(f => !allow.some(a => hit(a, f))), stale: allow.filter(a => !findings.some(f => hit(a, f))) }
}

export const inScope = file => /\.tsx$/.test(file) && !/\.(?:test|spec)\.tsx$/.test(file) && ROOTS.some(r => file.startsWith(r)) && !SKIP.some(re => re.test(file))

export function main(argv = process.argv.slice(2), root = ROOT) {
  const tracked = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...ROOTS], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0')
  const files = new Map()
  for (const f of new Set(tracked)) {
    if (!/\.tsx?$/.test(f) || /\.(?:test|spec|d)\.tsx?$/.test(f) || !fs.existsSync(path.join(root, f))) continue
    files.set(f, fs.readFileSync(path.join(root, f), 'utf8'))
  }
  const { findings, broken } = analyse(files, inScope)
  const at = path.join(root, ALLOWLIST)
  const text = fs.existsSync(at) ? fs.readFileSync(at, 'utf8') : ''
  const allow = parseAllowlist(text)
  const { open, stale } = compare(findings, allow)
  const show = argv.includes('--all') ? findings : open
  for (const f of show)
    console.error(
      f.kind === 'outside'
        ? `${f.file}:${f.line} <${f.tag}> in ${f.decl} is not in an adjustable area: put it, or what holds it, into a <WidgetArea>`
        : `${f.file}:${f.line} <${f.tag}> in ${f.decl} is one child of an area that draws ${f.n} cards: give it an area of its own inside`,
    )
  for (const f of broken) console.error(`${f}: the scanner lost its way in this file; its findings may be wrong`)
  if (argv.includes('--prune') && stale.length) {
    const drop = new Set(stale.map(s => `${s.file} ${s.decl}`))
    fs.writeFileSync(at, text.split('\n').filter(l => { const m = LINE.exec(l.trim()); return !m || l.trim().startsWith('#') || !drop.has(`${m[1]} ${m[2]}`) }).join('\n'))
  } else for (const s of stale) console.error(`${ALLOWLIST}: ${s.file} ${s.decl} has no card outside an area any more (run with --prune)`)
  const failed = open.length + (argv.includes('--prune') ? 0 : stale.length)
  console.log(`check-adjustable-cards: ${failed ? `${failed} to look at` : 'ok'}, ${findings.length - open.length} allowlisted`)
  return failed ? 1 : 0
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main())
