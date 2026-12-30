// @vitest-environment node
//
// A page's period (Today, 7 days, its own dates) stands at the end of the line with its tabs. The shared bars go there by
// themselves when one TabActionsHost stands around the tabs and their content; without it they fall in below the tabs.
// This follows what every page draws, component by component, and names the periods that would miss the line.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The repo root is process.cwd(), as in the other tests that read source files.
const ROOT = process.cwd()
const CORE = 'infra/shared/store-core/src/'
const KIT = `${CORE}components/admin/kit/`
// The apps' files are read as text here, never imported (app-import-boundaries.test.ts).
const APPS = ['admin', 'business', 'controller']
const ALIAS: Record<string, string> = { '@/': CORE, '@jeffi/list-filters/': 'infra/shared/list-filters/src/', ...Object.fromEntries(APPS.map(a => [`@${a}/`, `${a}-service/src/`])) }
const PAGES = ['admin-service/src/app/(admin)/admin', 'business-service/src/app', 'controller-service/src/app/(controller)', 'controller-service/src/app/(ecom)']

/** Periods that stand elsewhere on purpose. */
const ELSEWHERE: Record<string, string> = {
  'controller-service/src/app/(ecom)/ecom/dashboard/showcase/[siteId]/analytics/AnalyticsClient.tsx': 'the owner portal draws its own tabs, and the period on their line (AnalyticsClient.test.tsx)',
}
/** Day lists written by hand; every other screen takes PeriodBar or DaysBar. */
const OWN_DAYS: Record<string, string> = {
  'admin-service/src/app/(admin)/admin/dashboard/_components/AnalyticsDashboardClient.tsx': 'no tabs: its range stands on the header line',
  'admin-service/src/app/(admin)/admin/products/[id]/analytics/_components/analytics.ts': 'the days its DaysBar offers',
  'admin-service/src/app/(admin)/admin/tasks/_components/dashboard/dashboard-logic.ts': 'a setting saved with the dashboard',
  'controller-service/src/components/outreach/runs/TopFailures.tsx': 'the period of this one card',
}

const ROWS = ['Tabs', 'TabLinks', 'TabStrip']
const BARS = ['PeriodBar', 'ListPeriodBar', 'DaysBar']

type Ref = { file: string; name: string }
type Span = [number, number]
/** `bare`: it doesn't go to the tab line by itself, host or not. */
type Loose = { what: string; bare?: boolean }
/** What a component draws: a tab row, the periods that need a host around it, and whether it is one for its children. */
type Drawn = { row: boolean; loose: Loose[]; host: boolean }

const at = (base: string) => ['.tsx', '.ts', '/index.tsx', '/index.ts'].map(e => base + e).find(f => existsSync(join(ROOT, f)))
function fileOf(from: string, spec: string) {
  const alias = Object.keys(ALIAS).find(a => spec.startsWith(a))
  return spec.startsWith('.') ? at(join(dirname(from), spec)) : alias && at(ALIAS[alias] + spec.slice(alias.length))
}

/** A file's top-level declarations as text, and where its other names come from. */
const sources = new Map<string, { parts: Map<string, string>; names: Map<string, Ref>; stars: string[]; dated: boolean }>()
function read(file: string) {
  const known = sources.get(file)
  if (known) return known
  // Without comments and the types of elements (<Tabs<View> ...>).
  const code = readFileSync(join(ROOT, file), 'utf8')
    .replace(/(^|[\s{(,;])\/\*[\s\S]*?\*\//g, '$1')
    .replace(/(^|\s)\/\/[^\n]*/g, '$1')
    .replace(/(?<!\w)(<[A-Z]\w*)<[^()=]*?>(?=\s)/g, '$1')
  const out = { parts: new Map<string, string>(), names: new Map<string, Ref>(), stars: [] as string[], dated: /type:\s*'date-range'/.test(code) }
  sources.set(file, out)
  for (const [, how, what, spec] of code.matchAll(/^(import|export)\s+(?!type\b)([^'";]*?)\s*from\s*['"]([^'"]+)['"]/gm)) {
    const to = fileOf(file, spec)
    if (!to) continue
    if (what.startsWith('*')) out.stars.push(to)
    const whole = how === 'import' && /^\w+/.exec(what)?.[0]
    if (whole) out.names.set(whole, { file: to, name: 'default' })
    for (const n of (/\{([^}]*)\}/.exec(what)?.[1] ?? '').split(',')) {
      const [name, as] = n.trim().split(/\s+as\s+/)
      if (name) out.names.set(as ?? name, { file: to, name })
    }
  }
  const starts = [...code.matchAll(/^(?:export\s+)?(default\s+)?(?:async\s+)?(?:function|const|class)\b\s*(\w*)|^export default (?:memo\()?(\w+)/gm)]
  starts.forEach((m, i) => {
    const text = code.slice(m.index, starts[i + 1]?.index)
    // const Chart = dynamic(() => import('./Chart').then(m => m.Chart))
    const lazy = /=\s*(?:dynamic|lazy)\([^'"]*import\(\s*['"]([^'"]+)['"]\s*\)(?:\.then\(\(?\w+\)?\s*=>\s*(?:\(\{\s*default:\s*)?\w+\.(\w+))?/.exec(text)
    const to = lazy && fileOf(file, lazy[1])
    if (to) out.names.set(m[2], { file: to, name: lazy[2] ?? 'default' })
    else if (m[2]) out.parts.set(m[2], text)
    if (m[1] || m[3]) out.parts.set('default', m[3] ? `<${m[3]} />` : text)
  })
  return out
}
function find(file: string, name: string, depth = 0): Ref | null {
  const src = read(file)
  if (src.parts.has(name)) return { file, name }
  if (depth > 6) return null
  const from = src.names.get(name)
  if (from) return find(from.file, from.name, depth + 1)
  for (const s of src.stars) {
    const hit = find(s, name, depth + 1)
    if (hit) return hit
  }
  return null
}

/** Where the element opened at `i` ends its opening tag, and where it closes. */
function reach(text: string, i: number, tag: string): Span {
  let depth = 0
  let j = i
  for (; j < text.length && (depth || text[j] !== '>' || text[j - 1] === '='); j++) depth += text[j] === '{' ? 1 : text[j] === '}' ? -1 : 0
  return [j, text[j - 1] === '/' ? j : text.indexOf(`</${tag}>`, j)]
}
const inside = (spans: Span[], i: number) => spans.some(([a, b]) => i > a && i < b)

const drawn = new Map<string, Drawn>()
function draw({ file, name }: Ref): Drawn {
  const known = drawn.get(`${file} ${name}`)
  if (known) return known
  const out: Drawn = { row: false, loose: [], host: false }
  drawn.set(`${file} ${name}`, out)
  const text = read(file).parts.get(name) ?? ''
  const found: (Loose & { i: number })[] = []
  const hosts: Span[] = []
  const portals: Span[] = []
  const actions: Span[] = []
  out.row = /role=(?:"tablist"|\{[^}]*'tablist')/.test(text)
  for (const m of text.matchAll(/(?<!\w)<([A-Z]\w*)(?=[\s/>])/g)) {
    const i = m.index
    const to = find(file, m[1])
    if (!to) continue
    const [open, close] = reach(text, i, m[1])
    const kit = to.file.startsWith(KIT) && to.name
    const what = `<${m[1]}> of ${file}`
    if (kit === 'TabActionsHost') {
      hosts.push([open, close])
      out.host ||= /\bchildren\b/.test(text.slice(open, close))
    } else if (kit === 'TabActionsPortal') portals.push([open, close])
    else if (kit === 'RangePresets') found.push({ i, what, bare: !inside(portals, i) })
    else if (kit === 'ListFilters') {
      // A list with a date brings its period along, unless the page has drawn one (`period`).
      const own = /\speriod[\s=/>]/.test(text.slice(i, open + 1))
      const fields = [...read(file).names.values()].filter(n => /filters\/|fields/.test(n.file)).map(n => find(n.file, n.name)?.file ?? n.file)
      if (!own && [file, ...fields].some(f => read(f).dated)) found.push({ i, what })
    } else if (kit && BARS.includes(kit)) found.push({ i, what })
    else if (kit && ROWS.includes(kit)) {
      out.row = true
      actions.push([i, open])
    } else if (!kit) {
      const inner = draw(to)
      if (inner.host) hosts.push([open, close])
      // A popup's own tabs are not the page's.
      if (inner.row && !/(Dialog|Modal|Popover|Drawer|Sheet)$/.test(m[1])) out.row = true
      found.push(...inner.loose.map(l => ({ ...l, i })))
    }
  }
  out.loose = found.filter(f => !inside(actions, f.i) && (f.bare || !inside(hosts, f.i)))
  return out
}

const walk = (dir: string): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))

describe('the period of a page', () => {
  it('stands in the row of its tabs', () => {
    const missed = new Set<string>()
    let rows = 0
    for (const root of PAGES) {
      for (const page of walk(root).filter(f => f.endsWith('/page.tsx'))) {
        const layouts: Drawn[] = []
        for (let dir = dirname(page); dir.startsWith(root); dir = dirname(dir)) {
          if (existsSync(join(ROOT, dir, 'layout.tsx'))) layouts.push(draw({ file: join(dir, 'layout.tsx'), name: 'default' }))
        }
        const { row, loose } = draw(find(page, 'default')!)
        if (!row && !layouts.some(l => l.row)) continue
        rows++
        for (const { what, bare } of loose) if ((bare || !layouts.some(l => l.host)) && !(what.split(' of ')[1] in ELSEWHERE)) missed.add(`${page}: ${what}`)
      }
    }
    expect(rows).toBeGreaterThan(80)
    // One TabActionsHost around the tabs and their content, or the period in the tabs' `actions`.
    expect([...missed]).toEqual([])
  })

  it('is one of the shared bars, not another list of days', () => {
    const screens = ['admin-service/src', 'business-service/src', 'controller-service/src', `${CORE}components/admin`].flatMap(walk)
    const own = screens.filter(f => /\.tsx?$/.test(f) && !/\/(lib|api)\//.test(f) && !f.startsWith(KIT) && /\[\s*(?:1,\s*)?7,\s*(?:14,\s*)?(?:28|30)\b|value:\s*'(?:7|30)d'/.test(readFileSync(join(ROOT, f), 'utf8')))
    expect(own.sort()).toEqual(Object.keys(OWN_DAYS).sort())
  })
})
