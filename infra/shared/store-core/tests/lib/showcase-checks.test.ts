import { describe, it, expect, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'

// What every ready-made Showcase version passes beyond compiling (showcase-versions.test.ts): the template rules and
// the craft floor of infra/scripts/site-themes/showcase/README.md, the critique's heading and picture notes, every word
// readable at AA in each of its look's five palettes at every screen size, and a draw alone for each of five kinds of
// business it fits: no empty picture place, no half-empty row, no fact or sentence twice. On a phone nothing is held on
// the screen and a header shows no row that scrolls sideways: the sections sit behind its menu. No word is cut short and
// no button is held at a fixed width once it stops growing.

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))

import { isTagNode, type CodeNode, type ThemeTokens } from '@jeffi/site-blocks'
import { EDITOR_BREAKPOINTS, type Breakpoint } from '@jeffi/site-blocks/design'
import { effectiveValue } from '@/lib/site/code/classes'
import { canonTree } from '@/lib/site/code/ids'
import { textPx } from '@/lib/site/code/slide'
import { colourOf, contrastOf, critiqueTrees } from '@/lib/site/code/tree-critique'
import { runTemplateMode, templateLint } from '@/lib/site/themes/template-rules'
import { needsOf } from '@/lib/site/themes/showcase'
import { LOOK_PALETTES, lookIssues, lookTokens } from '@/lib/site/themes/showcase/palettes'
import { SHOWCASE_VERSION_FILES } from '@/lib/site/themes/showcase/versions'
import { UI_STYLE_IDS } from '@/lib/site/studio/ui-styles'
import { DATA, compileShowcase, drawPage, emptyPictures, factCounts, halfRows, saidTwice, viewOf } from '../helpers/showcase-pages'

const VERSIONS = SHOWCASE_VERSION_FILES.flatMap(f => f.versions)
/** A header's rows that scroll sideways on a phone screen (a row hidden below a breakpoint is not one). */
const sidewaysOnPhone = (root: HTMLElement) =>
  [...root.querySelectorAll('[class~="overflow-x-auto"]')].filter(el => !el.closest('[class~="hidden"]')).map(el => el.getAttribute('class') ?? '')
/** Class lists of buttons that stop growing from sm but keep a fixed width there, so their words wrap. */
const heldNarrow = (source: string) =>
  (source.match(/"[^"\n]*"/g) ?? []).filter(s => /\bsm:grow-0\b/.test(s) && /\bbasis-\[/.test(s) && !/\bsm:basis-auto\b/.test(s))
/** A label or eyebrow set right above a heading: the heading carries its own weight. */
const LABEL_ABOVE = /<(p|span|div)\b[^>]*>(?:(?!<\/\1>).)*?\{w\.(?:label\.\w+|eyebrow)\}(?:(?!<\/\1>).)*?<\/\1>\s*<h[1-3]\b/s

const classOf = (n: CodeNode) => (isTagNode(n) && n.props.className?.k === 'lit' && typeof n.props.className.v === 'string' ? n.props.className.v : '')
const alphaOf = (v: string) => Number(/\/(\d{1,3})$/.exec(v)?.[1] ?? 100) / 100
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const mix = (top: string, under: string, a: number) => `#${rgb(top).map((c, i) => Math.round(c * a + rgb(under)[i] * (1 - a)).toString(16).padStart(2, '0')).join('')}`
const NONE = new Set(['transparent', 'current', 'inherit'])
const isDecoration = (n: CodeNode) => {
  const hidden = isTagNode(n) ? n.props['aria-hidden'] : undefined
  return (hidden?.k === 'lit' && String(hidden.v) === 'true') || /(^|\s)pointer-events-none(\s|$)/.test(classOf(n))
}
const isLayer = (n: CodeNode | undefined): boolean =>
  !!n && (n.t === 'cond' ? isLayer(n.then) || isLayer(n.else) : /(^|\s)absolute(\s|$)/.test(classOf(n)) && /(^|\s)inset-0(\s|$)/.test(classOf(n)))
/** The words sit in a box over a picture or tint layer, so the classes can't tell what is behind them. */
const onLayer = (chain: CodeNode[]) => {
  for (let i = chain.length - 1; i > 0; i--) {
    const fill = effectiveValue(classOf(chain[i]), 'base', 'bgColor')?.value
    if (fill && !NONE.has(fill.replace(/\/\d+$/, '')) && alphaOf(fill) >= 1) return false
    const box = chain[i - 1]
    if (isTagNode(box) && box.children.some(c => c !== chain[i] && isLayer(c))) return true
  }
  return false
}

const STOP = /(?:^|\s)(?:from|via|to)-((?:primary|accent|secondary)-\d{2,3}|white|black)(\/\d{1,3})?(?=\s|$)/g

/** What can be behind the words at a screen size: the nearest solid fill or each stop of a gradient, under the
 * see-through fills nearer the words. */
function behind(chain: CodeNode[], bp: Breakpoint, theme: ThemeTokens): string[] | null {
  const over: { hex: string; a: number }[] = []
  let under = ['#ffffff']
  for (let i = chain.length - 1; i >= 0; i--) {
    const cls = classOf(chain[i])
    const v = effectiveValue(cls, bp, 'bgColor')?.value
    if (v && !NONE.has(v.replace(/\/\d+$/, ''))) {
      const hex = colourOf(v, theme)
      if (!hex) return null
      if (alphaOf(v) >= 1) {
        under = [hex]
        break
      }
      over.unshift({ hex, a: alphaOf(v) })
      continue
    }
    const stops = [...cls.matchAll(STOP)].map(m => mix(colourOf(m[1], theme)!, '#ffffff', m[2] ? Number(m[2].slice(1)) / 100 : 1))
    if (stops.length) {
      under = stops
      break
    }
  }
  return under.map(u => over.reduce((c, l) => mix(l.hex, c, l.a), u))
}

/** Every word too pale for what is behind it, at each screen size, in one palette. */
function paleWords(tree: CodeNode, theme: ThemeTokens): string[] {
  const out = new Set<string>()
  const visit = (n: CodeNode, up: CodeNode[]) => {
    const chain = [...up, n]
    if (isDecoration(n)) return
    const showsWords = isTagNode(n) && n.children.some(c => c.t === 'expr' || (c.t === 'text' && /\S/.test(c.value)))
    if (showsWords && !onLayer(chain))
      for (const bp of EDITOR_BREAKPOINTS) {
        const at = [...chain].reverse().find(x => effectiveValue(classOf(x), bp, 'textColor'))
        const text = at ? effectiveValue(classOf(at), bp, 'textColor')!.value : 'foreground'
        // White text on a 500 or 600 brand fill set on the same box takes the theme's readable ink (globals.css).
        if (at && text === 'white' && /^(primary|accent)-(500|600)$/.test(effectiveValue(classOf(at), bp, 'bgColor')?.value ?? '')) continue
        const bgs = behind(chain, bp, theme)
        const fg = colourOf(text, theme)
        if (!bgs || !fg) continue
        const size = [...chain].reverse().map(x => textPx(effectiveValue(classOf(x), bp, 'fontSize')?.value)).find(Boolean) ?? 16
        const bold = /(^|\s)font-(semibold|bold|extrabold|black)(\s|$)/.test(chain.map(classOf).join(' '))
        const large = (isTagNode(n) && n.t === 'el' && /^h[1-3]$/.test(n.tag)) || size >= 24 || (bold && size >= 18.66)
        for (const bg of bgs) {
          const ratio = contrastOf(mix(fg, bg, alphaOf(text)), bg)
          if (ratio < (large ? 3 : 4.5)) out.add(`${bp}: text-${text} on ${bg} is ${ratio.toFixed(2)}:1`)
        }
      }
    const kids = n.t === 'el' || n.t === 'cmp' || n.t === 'frag' ? n.children : []
    const slots = n.t === 'cmp' && n.render ? [n.render.body] : n.t === 'cond' ? [n.then, ...(n.else ? [n.else] : [])] : n.t === 'each' ? [n.body] : []
    for (const c of [...kids, ...slots]) visit(c, chain)
  }
  visit(tree, [])
  return [...out]
}

describe('the looks', () => {
  it('have five palettes each, every text-on-fill pair of the look at AA', () => {
    for (const look of UI_STYLE_IDS) {
      expect(LOOK_PALETTES[look].length, look).toBe(5)
      expect(new Set(LOOK_PALETTES[look].map(p => p.id)).size, look).toBe(5)
      for (const p of LOOK_PALETTES[look]) expect(lookIssues(look, p), `${look} ${p.name}`).toEqual([])
    }
  })
})

describe('every version', () => {
  for (const v of VERSIONS)
    it(`${v.id}: template rules, critique, words readable in all five palettes`, async () => {
      const { ast, classes } = await compileShowcase(v.source)
      expect(classes.filter(c => c === 'sticky' || c === 'fixed'), 'held on the screen of a phone').toEqual([])
      expect(classes.filter(c => c === 'truncate'), 'a word cut short').toEqual([])
      expect(heldNarrow(v.source), 'a button held at a fixed width').toEqual([])
      expect(await runTemplateMode({ style: 'minimalist', product: 'showcase' }, async () => templateLint(ast)), 'template rules').toEqual([])
      expect(LABEL_ABOVE.test(v.source), 'a label above a heading').toBe(false)
      expect(v.source.split('<Reveal').length - 1, 'motion').toBeLessThanOrEqual(v.kind === 'opening' ? 1 : 0)
      expect(v.source, 'numbers on items that are no sequence').not.toMatch(/\b(?:s|item)\.number\b/)
      expect(v.source, 'glyphs for stars').not.toContain('t.stars')
      expect(v.source, 'gradient text').not.toMatch(/bg-clip-text|text-transparent/)
      const tree = canonTree(ast, { unroll: false, locked: () => false })
      const notes = critiqueTrees([{ block: 'b', label: v.label, tree }], lookTokens(v.look, LOOK_PALETTES[v.look][0])).filter(f => f.code === 'heading_order' || f.code === 'no_alt')
      expect(notes.map(f => f.message), 'critique').toEqual([])
      for (const p of LOOK_PALETTES[v.look]) expect(paleWords(tree, lookTokens(v.look, p)), `${p.name} palette`).toEqual([])
    })

  for (const v of VERSIONS)
    it(`${v.id}: drawn alone for every kind of business it fits`, async () => {
      for (const [kind, business, content] of DATA) {
        const has = needsOf(business, content)
        if (!v.needs.every(n => has.includes(n))) continue
        const { root } = await drawPage([v.source], viewOf(business, content))
        const at = `${v.id} with ${kind}`
        expect(emptyPictures(root), `${at}: empty picture place`).toEqual([])
        expect(halfRows(root), `${at}: half-empty rows`).toEqual([])
        for (const [fact, n] of Object.entries(factCounts(root, business))) expect(n, `${at}: ${fact} twice`).toBeLessThanOrEqual(1)
        expect(saidTwice(root, business.name), `${at}: said twice`).toEqual([])
        if (v.kind === 'header') expect(sidewaysOnPhone(root), `${at}: a row that scrolls sideways on a phone`).toEqual([])
      }
    }, 60_000)
})
