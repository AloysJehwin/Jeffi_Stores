import { describe, it, expect, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// Every ready-made Showcase section version: generated from its source and equal to it, it compiles, writes only real
// classes, says no word of its own (every word comes through <Words>), reads no fact of the business that the words
// already carry, sits under its kind's anchor, shows exactly the facts it declares, and closes every row it lays out
// for any number of items.

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))

import { buildVersionFile, readVersion, versionFileText, versionIndexText, LABEL_MAX } from '@/lib/site/themes/showcase/build'
import { CodeSectionProps } from '@/lib/site/blocks'
import { SHOWCASE_VERSION_FILES } from '@/lib/site/themes/showcase/versions/index'
import type { SectionKind, SectionVersion } from '@/lib/site/themes/showcase/types'
import { deadClasses } from '@/lib/site/code/css'
import { studioLint } from '@/lib/site/studio/lint'
import type { CodeNode, CodeValue } from '@/lib/site/code/ast'
import { compileShowcase, drawPage, factCounts, halfRows, RICH, RICH_CONTENT, viewOf } from '../helpers/showcase-pages'
import type { UiStyleId } from '@/lib/site/studio/ui-styles'

const VERSIONS: SectionVersion[] = SHOWCASE_VERSION_FILES.flatMap(f => f.versions)
const SOURCES = fileURLToPath(new URL('../../../../scripts/site-themes/showcase', import.meta.url))
const OUT = fileURLToPath(new URL('../../src/lib/site/themes/showcase/versions', import.meta.url))

describe.skipIf(!existsSync(SOURCES))('the versions files', () => {
  const looks = readdirSync(SOURCES, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .sort()

  it.each(looks)('%s: equal to their sources (npx tsx … scripts/site-themes/generate-showcase.ts)', look => {
    const dir = path.join(SOURCES, look)
    const files = readdirSync(dir).map(name => ({ name, text: readFileSync(path.join(dir, name), 'utf8') }))
    expect(readFileSync(path.join(OUT, `${look}.json`), 'utf8')).toBe(versionFileText(buildVersionFile(look as UiStyleId, files)))
  })

  it('and their index', () => expect(readFileSync(path.join(OUT, 'index.ts'), 'utf8')).toBe(versionIndexText(looks)))

  it('refuse a label longer than a code section holds', () => {
    const text = (label: string) => `// label: ${label}\n// needs:\nexport default function Section() {\n  return null\n}\n`
    expect(readVersion('glass', 'opening.long.jsx', text('a'.repeat(LABEL_MAX))).label).toHaveLength(LABEL_MAX)
    expect(() => readVersion('glass', 'opening.long.jsx', text('a'.repeat(LABEL_MAX + 1)))).toThrow(/at most 80/)
  })
})

const ANCHOR: Partial<Record<SectionKind, string>> = { services: 'services', work: 'work', reviews: 'reviews', questions: 'faq', contact: 'contact', story: 'about', visit: 'visit' }
const TEXT_PROPS = new Set(['alt', 'aria-label', 'title', 'placeholder', 'submitLabel', 'successText', 'messagePlaceholder', 'label'])

/** Letters in a value written into the section (a literal, or the literal parts of a template). */
const letters = (v: CodeValue | undefined): string[] =>
  !v ? [] : v.k === 'lit' ? (typeof v.v === 'string' && /\p{L}/u.test(v.v) ? [v.v] : []) : v.k === 'tpl' ? v.parts.flatMap(p => (typeof p === 'string' ? (/\p{L}/u.test(p) ? [p] : []) : letters(p))) : v.k === 'cond' ? [...letters(v.then), ...letters(v.else)] : []

/** Words written into the section itself: text with letters, or a text prop given with letters of its own. */
function ownWords(node: CodeNode | undefined, out: string[] = []): string[] {
  if (!node) return out
  switch (node.t) {
    case 'text':
      if (/\p{L}/u.test(node.value)) out.push(node.value.trim())
      break
    case 'expr':
      out.push(...letters(node.value))
      break
    case 'el':
    case 'cmp':
      for (const [k, v] of Object.entries(node.props)) if (TEXT_PROPS.has(k)) out.push(...letters(v).map(t => `${k}="${t}"`))
      node.children.forEach(c => ownWords(c, out))
      if (node.t === 'cmp' && node.render) ownWords(node.render.body, out)
      break
    case 'cond':
      ownWords(node.then, out)
      ownWords(node.else, out)
      break
    case 'frag':
      node.children.forEach(c => ownWords(c, out))
      break
    case 'each':
      ownWords(node.body, out)
      break
  }
  return out
}

describe('every version', () => {
  it('has versions of every look it names, each id once', () => {
    expect(VERSIONS.length).toBeGreaterThan(0)
    expect(new Set(VERSIONS.map(v => v.id)).size).toBe(VERSIONS.length)
  })

  it('fits a code section block, a label of 80 characters at most', () => {
    expect(VERSIONS.filter(v => v.label.length > LABEL_MAX).map(v => v.id)).toEqual([])
    const bad = VERSIONS.filter(v => !CodeSectionProps.safeParse({ label: v.label, source: v.source, version: v.id }).success)
    expect(bad.map(v => v.id)).toEqual([])
  })

  for (const v of VERSIONS)
    it(`${v.id}: compiles, real classes, no words of its own, its anchor and its facts`, async () => {
      const section = await compileShowcase(v.source)
      expect(deadClasses(section.classes, section.css), 'classes with no CSS').toEqual([])
      expect(studioLint(section.ast, 'showcase').filter(n => /'s grid /.test(n))).toEqual([])
      expect(ownWords(section.ast as CodeNode), 'words not read through <Words>').toEqual([])
      expect(v.source, 'the tagline, about and profession come through the words').not.toMatch(/\bb\.(tagline|about|profession)\b/)
      expect(v.source).toMatch(/<Words>/)
      if (ANCHOR[v.kind]) expect(v.source, 'anchor').toContain(`id="${ANCHOR[v.kind]}"`)
      if (v.kind === 'header') expect(v.source).toContain('id="top"')
      if (v.kind === 'opening') expect(v.source).toMatch(/<h1\b/)
      else expect(v.source).not.toMatch(/<h1\b/)

      const { root } = await drawPage([v.source], viewOf(RICH, RICH_CONTENT))
      const counts = factCounts(root, RICH)
      const shown = Object.entries(counts).filter(([, n]) => n > 0).map(([f]) => f).sort()
      expect(shown, 'facts it shows').toEqual([...v.facts].sort())
      for (const [f, n] of Object.entries(counts)) expect(n, `${f} shown twice`).toBeLessThanOrEqual(1)
    }, 60_000)
})

describe('every list a version lays out', () => {
  const lists = VERSIONS.filter(v => /<(Services|Work|Testimonials|Stats)\b/.test(v.source))
  for (const v of lists)
    it(`${v.id}: closes its last row for one to eight items`, async () => {
      for (let n = 1; n <= 8; n++) {
        const content = {
          ...RICH_CONTENT,
          services: Array.from({ length: n }, (_, i) => RICH_CONTENT.services[i % 6]),
          work: Array.from({ length: n }, (_, i) => RICH_CONTENT.work[i % 7]),
          reviews: Array.from({ length: n }, (_, i) => RICH_CONTENT.reviews[i % 5]),
          stats: Array.from({ length: Math.min(n, 4) }, (_, i) => RICH_CONTENT.stats[i]),
        }
        const { root } = await drawPage([v.source], viewOf(RICH, content))
        expect(halfRows(root), `${n} items`).toEqual([])
      }
    }, 60_000)
})
