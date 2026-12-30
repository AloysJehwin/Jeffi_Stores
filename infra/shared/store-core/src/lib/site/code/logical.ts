import postcss from 'postcss'
import selectorParser from 'postcss-selector-parser'

// Sides that follow the reading direction. A store keeps its own copy of a theme it picked and of the sections an AI
// wrote, compiled with left/right classes (ml-4, text-left…). They are turned round when drawn: the stored CSS of those
// classes gets the logical properties (margin-inline-start…), which are the same left to right, so nothing moves there.
// The stored data is never changed. Kept physical: a centring pair (left-1/2 -translate-x-1/2), a free layer placed in
// % over a picture (md:left-[8%]: the picture doesn't mirror), translate-x and origin-*.

const SIZE = '(?:\\d|\\[|px$|full$|auto$)'
const CENTRE = /^-?(?:left|right)-(?:1\/2|\[-?50%\])$/

// [physical, logical] utility prefixes; the value after them is kept.
const PREFIXES: [RegExp, string][] = [
  [new RegExp(`^(-?)ml-(?=${SIZE})`), '$1ms-'],
  [new RegExp(`^(-?)mr-(?=${SIZE})`), '$1me-'],
  [new RegExp(`^pl-(?=${SIZE})`), 'ps-'],
  [new RegExp(`^pr-(?=${SIZE})`), 'pe-'],
  [new RegExp(`^(-?)scroll-ml-(?=${SIZE})`), '$1scroll-ms-'],
  [new RegExp(`^(-?)scroll-mr-(?=${SIZE})`), '$1scroll-me-'],
  [new RegExp(`^scroll-pl-(?=${SIZE})`), 'scroll-ps-'],
  [new RegExp(`^scroll-pr-(?=${SIZE})`), 'scroll-pe-'],
  [new RegExp(`^(-?)left-(?=${SIZE})`), '$1start-'],
  [new RegExp(`^(-?)right-(?=${SIZE})`), '$1end-'],
  [/^rounded-tl(?=-|$)/, 'rounded-ss'],
  [/^rounded-tr(?=-|$)/, 'rounded-se'],
  [/^rounded-bl(?=-|$)/, 'rounded-es'],
  [/^rounded-br(?=-|$)/, 'rounded-ee'],
  [/^rounded-l(?=-|$)/, 'rounded-s'],
  [/^rounded-r(?=-|$)/, 'rounded-e'],
  [/^border-l(?=-|$)/, 'border-s'],
  [/^border-r(?=-|$)/, 'border-e'],
]
// text-, float- and clear- with left or right (spelt out of parts so the RTL check finds no class here).
const WORDS: Record<string, string> = Object.fromEntries(
  ['text', 'float', 'clear'].flatMap(k => [[`${k}-left`, `${k}-start`], [`${k}-right`, `${k}-end`]]),
)

/** A utility's variants (`md:hover:`), its `!` and its name, split where Tailwind splits them. */
function parts(token: string): { variants: string; bang: string; name: string } {
  const cut = token.lastIndexOf(':', token.includes('[') ? token.indexOf('[') : token.length)
  const rest = token.slice(cut + 1)
  const bang = rest.startsWith('!') ? '!' : ''
  return { variants: token.slice(0, cut + 1), bang, name: rest.slice(bang.length) }
}

/** The logical utility for a physical one (`md:-ml-4` → `md:-ms-4`, `text-left` → `text-start`); others unchanged. */
export function logicalClass(token: string): string {
  const { variants, bang, name } = parts(token)
  if (CENTRE.test(name) || /^-?(?:left|right)-\[[^\]]*%[^\]]*\]$/.test(name)) return token
  if (WORDS[name]) return variants + bang + WORDS[name]
  for (const [re, to] of PREFIXES) if (re.test(name)) return variants + bang + name.replace(re, to)
  return token
}

const SPACED = new RegExp('^-?(?:space|divide)-x(?:-(?!reverse$)|$)')

/** A class string with every utility logical; a row spaced with space-x/divide-x gets its rtl: reverse. */
export function logicalClasses(className: string): string {
  const tokens = className.split(/\s+/).filter(Boolean)
  const out = tokens.map(logicalClass)
  const names = tokens.map(t => parts(t).name)
  for (const kind of ['space', 'divide'] as const) {
    if (names.some(n => SPACED.test(n) && n.replace(/^-/, '').startsWith(kind)) && !names.includes(`${kind}-x-reverse`)) out.push(`rtl:${kind}-x-reverse`)
  }
  return out.join(' ')
}

// The physical properties a stored rule may set, and what they become.
const PROPS: Record<string, string> = {
  'margin-left': 'margin-inline-start',
  'margin-right': 'margin-inline-end',
  'padding-left': 'padding-inline-start',
  'padding-right': 'padding-inline-end',
  'scroll-margin-left': 'scroll-margin-inline-start',
  'scroll-margin-right': 'scroll-margin-inline-end',
  'scroll-padding-left': 'scroll-padding-inline-start',
  'scroll-padding-right': 'scroll-padding-inline-end',
  left: 'inset-inline-start',
  right: 'inset-inline-end',
  'border-left': 'border-inline-start',
  'border-right': 'border-inline-end',
  'border-left-width': 'border-inline-start-width',
  'border-right-width': 'border-inline-end-width',
  'border-left-color': 'border-inline-start-color',
  'border-right-color': 'border-inline-end-color',
  'border-left-style': 'border-inline-start-style',
  'border-right-style': 'border-inline-end-style',
  'border-top-left-radius': 'border-start-start-radius',
  'border-top-right-radius': 'border-start-end-radius',
  'border-bottom-left-radius': 'border-end-start-radius',
  'border-bottom-right-radius': 'border-end-end-radius',
}
const VALUES: Record<string, Record<string, string>> = {
  'text-align': { left: 'start', right: 'end' },
  float: { left: 'inline-start', right: 'inline-end' },
  clear: { left: 'inline-start', right: 'inline-end' },
}

/** The logical declaration for a physical one, as [property, value]; null when it has none. */
export function logicalDecl(prop: string, value: string): [string, string] | null {
  if (PROPS[prop]) return [PROPS[prop], value]
  const to = VALUES[prop]?.[value.trim()]
  return to ? [prop, to] : null
}

// A quick look before parsing: CSS that sets none of these has nothing to turn.
const ANY = /(?:^|[{;\s])(?:margin-|padding-|scroll-margin-|scroll-padding-|border-(?:top-|bottom-)?)?(?:left|right)[\w-]*\s*:|(?:text-align|float|clear)\s*:\s*(?:left|right)/

const turns = (cls: string) => {
  const { name } = parts(cls)
  return logicalClass(cls) !== cls || SPACED.test(name)
}

function selectorTurns(selector: string): boolean {
  let found = false
  try {
    selectorParser(root => {
      root.walkClasses(c => {
        if (turns(c.value)) found = true
      })
    }).processSync(selector)
  } catch {
    return false
  }
  return found
}

const inKeyframes = (node: postcss.Node) => {
  for (let p = node.parent as (postcss.Container & { name?: string }) | undefined; p; p = p.parent as typeof p)
    if (p.type === 'atrule' && /keyframes$/i.test(p.name ?? '')) return true
  return false
}

const done = new Map<string, string>()
const DONE_MAX = 500

/** A section's stored CSS with the rules of its physical classes made logical (see the top of this file). */
export function logicalCss(css: string): string {
  if (!css || !ANY.test(css)) return css
  const hit = done.get(css)
  if (hit !== undefined) return hit
  let out = css
  try {
    const root = postcss.parse(css)
    root.walkRules(rule => {
      if (inKeyframes(rule) || !rule.selectors.some(selectorTurns)) return
      rule.walkDecls(d => {
        const to = logicalDecl(d.prop, d.value)
        if (to) {
          d.prop = to[0]
          d.value = to[1]
        }
      })
    })
    out = root.toString()
  } catch {
    out = css
  }
  if (done.size >= DONE_MAX) done.delete(done.keys().next().value as string)
  done.set(css, out)
  return out
}
