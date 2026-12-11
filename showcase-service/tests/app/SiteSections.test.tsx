// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// A Showcase site's sections: the first with the page and, with a loader, the rest behind their skeletons until the
// visitor scrolls near them; the loader draws only the page's own blocks.

vi.mock('@/components/visitor/site/code/CodeSection', () => ({
  default: (p: { id: string; priority: boolean; always: boolean }) => createElement('section', { 'data-id': p.id, 'data-priority': String(p.priority), 'data-always': String(p.always) }),
  planSections: async (list: unknown[]) => ({ always: list.map((_, i) => i === 2), anchors: {} }),
}))
vi.mock('@/components/visitor/site/code/CodeSectionSkeleton', () => ({ default: () => createElement('i', { 'data-skeleton': '' }) }))
vi.mock('@/components/visitor/home/LazySectionClient', () => ({
  LazySections: ({ children }: { children: unknown }) => createElement('div', { 'data-lazy-root': '' }, children as never),
  LazySection: ({ id, children }: { id: string; children: unknown }) => createElement('div', { 'data-lazy': id }, children as never),
}))

import SiteSections, { siteSectionNodes } from '@showcase/app/SiteSections'

const block = (id: string, extra: object = {}) => ({ id, type: 'code_section', props: { compiled: { id: `cs-${id}` } }, ...extra })
const doc = { v: 1, order: ['a', 'b', 'c'], blocks: { a: block('a'), b: block('b'), c: block('c') } } as any
const data = {} as any

describe('SiteSections', () => {
  it('draws every section with the page without a loader', async () => {
    const html = renderToStaticMarkup(await SiteSections({ doc, data }))
    expect(html.match(/data-id="(\w)"/g)).toEqual(['data-id="a"', 'data-id="b"', 'data-id="c"'])
    expect(html).not.toContain('data-lazy')
  })

  it('with a loader, draws the first and leaves the rest to load on scroll behind their skeletons', async () => {
    const html = renderToStaticMarkup(await SiteSections({ doc, data, load: vi.fn() }))
    expect(html).toContain('data-id="a" data-priority="true"')
    expect(html).toContain('<div data-lazy="b"><i data-skeleton=""></i></div>')
    expect(html).toContain('<div data-lazy="c"><i data-skeleton=""></i></div>')
    expect(html).not.toContain('data-id="b"')
  })
})

describe('siteSectionNodes', () => {
  it("draws only the page's own blocks the browser names, planned against the whole page", async () => {
    const out = await siteSectionNodes(['c', 'nope', 3], doc, data)
    expect(Object.keys(out)).toEqual(['c'])
    expect(renderToStaticMarkup(out.c as any)).toBe('<section data-id="c" data-priority="false" data-always="true"></section>')
    expect(await siteSectionNodes('c', doc, data)).toEqual({})
  })
})
