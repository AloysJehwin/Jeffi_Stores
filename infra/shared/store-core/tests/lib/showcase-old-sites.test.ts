import { afterAll, beforeAll, describe, it, expect, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { createHash } from 'node:crypto'

// A site saved before a release keeps its page through the release: ten made-up saved sites (fixtures/showcase-old-
// sites.ts) drawn with the code of 5e5e831ba (fixtures/showcase-old-pages.json) and with today's give the same
// sections and the same text. Only a page drawn by the current generator (its mark) takes the current reading.

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement('a', { href, ...rest }, children) }))

import { designSections, needsOf, showcaseDesign } from '@/lib/site/themes/showcase'
import { emptyShowcaseContent, type ShowcaseContent } from '@/lib/showcase/types'
import { READING } from '@/lib/showcase/words'
import { drawPage, viewOf } from '../helpers/showcase-pages'
import { OLD_SITES } from '../fixtures/showcase-old-sites'
import OLD_PAGES from '../fixtures/showcase-old-pages.json'

const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16)

async function draw(i: number, words?: ShowcaseContent['words']) {
  const s = OLD_SITES[i]
  const saved = { ...emptyShowcaseContent(), ...s.content }
  const content = words ? { ...saved, words } : saved
  // The page as saved then (drawn without full pages): the same sections in the same source today.
  const page = designSections(showcaseDesign(s.design)!, { has: needsOf(s.business, saved) })
  expect(page.map(v => [v.id, hash(v.source)])).toEqual(OLD_PAGES[i].versions)
  const { root, shown } = await drawPage(page.map(v => v.source), viewOf(s.business, content))
  const texts = [...root.children].map(c => {
    for (const x of c.querySelectorAll('style, script')) x.remove()
    return (c.textContent ?? '').replace(/\s+/g, ' ').trim()
  })
  return { shown, texts }
}

describe('a site saved before the release', () => {
  // The saved pages carry the year they were drawn in (© 2026).
  beforeAll(() => void vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00Z') }))
  afterAll(() => void vi.useRealTimers())

  for (const [i, s] of OLD_SITES.entries())
    it(`${s.business.profession}: the same sections and the same text`, async () => {
      expect(OLD_PAGES[i].design).toBe(s.design)
      const now = await draw(i)
      expect(now.shown).toEqual(OLD_PAGES[i].shown)
      expect(now.texts).toEqual(OLD_PAGES[i].texts)
    })

  it('takes the current reading only with the mark of a page drawn now', async () => {
    const candy = OLD_SITES.findIndex(s => s.business.profession === 'Candy store')
    const marked = await draw(candy, { reading: READING })
    expect(marked.texts.join(' ')).toContain('Sweets for every occasion')
    expect(OLD_PAGES[candy].texts.join(' ')).not.toContain('Sweets for every occasion')
    // A numbered menu without its gaps.
    const rods = OLD_SITES.findIndex(s => s.business.profession === 'Bar bending works')
    expect(OLD_PAGES[rods].texts[0]).toContain('02Services06Contact')
    expect((await draw(rods, { ...OLD_SITES[rods].content.words, reading: READING })).texts[0]).toContain('01Services02Contact')
  })
})
