import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = { query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn() }
vi.mock('@/lib/shared/db', () => ({
  query: (...a: unknown[]) => db.query(...a),
  queryMany: (...a: unknown[]) => db.queryMany(...a),
  queryOne: (...a: unknown[]) => db.queryOne(...a),
}))

import {
  allLocalizedSlugs,
  decodeSlugParam,
  localizeCatalogHrefs,
  localizedSlugs,
  slugPath,
  slugPaths,
  sourceSlugFor,
  storeSlug,
  syncLocalizedSlugs,
  unicodeSlug,
  withSearch,
} from '@/lib/i18n/content/entities/catalog-slugs'

beforeEach(() => {
  db.query.mockReset()
  db.queryMany.mockReset()
  db.queryOne.mockReset()
})

describe('unicodeSlug', () => {
  it('joins words in any script with hyphens', () => {
    expect(unicodeSlug('Stainless Steel Hammer 500g')).toBe('stainless-steel-hammer-500g')
    expect(unicodeSlug('नीला मग (500 मिली)')).toBe('नीला-मग-500-मिली')
    expect(unicodeSlug('எஃகு சுத்தி')).toBe('எஃகு-சுத்தி')
  })

  it('is empty without letters or digits', () => {
    expect(unicodeSlug(' -- !! ')).toBe('')
  })

  it('stops at 80 characters without a trailing hyphen', () => {
    expect(unicodeSlug('a'.repeat(100))).toHaveLength(80)
    expect(unicodeSlug(`${'a'.repeat(79)} b`)).toBe('a'.repeat(79))
  })
})

describe('slug params and paths', () => {
  it('decodes a route param, keeping one that does not decode', () => {
    expect(decodeSlugParam(encodeURIComponent('नीला-मग'))).toBe('नीला-मग')
    expect(decodeSlugParam('blue-mug')).toBe('blue-mug')
    expect(decodeSlugParam('%E0%A4')).toBe('%E0%A4')
  })

  it('encodes a slug segment', () => {
    expect(slugPath('/products', 'blue-mug')).toBe('/products/blue-mug')
    expect(slugPath('/products', 'नीला-मग')).toBe(`/products/${encodeURIComponent('नीला-मग')}`)
  })

  it('keeps the query on a redirect', () => {
    expect(withSearch('/products/mug', { ref: 'home', tag: ['a', 'b'], none: undefined })).toBe('/products/mug?ref=home&tag=a&tag=b')
    expect(withSearch('/products/mug', {})).toBe('/products/mug')
  })

  it('maps each language to its own path, the source slug where it has none', () => {
    expect(slugPaths('/products', 'blue-mug', { hi: 'नीला-मग', ta: undefined })).toEqual({
      hi: `/products/${encodeURIComponent('नीला-मग')}`,
      ta: '/products/blue-mug',
    })
  })
})

describe('storeSlug / sourceSlugFor', () => {
  it('keeps a slug the store itself uses', async () => {
    db.queryOne.mockResolvedValueOnce({ hit: 1 })
    expect(await storeSlug('product', 'blue-mug')).toBe('blue-mug')
    expect(db.queryOne).toHaveBeenCalledTimes(1)
    expect(db.queryOne.mock.calls[0][0]).toContain('FROM products')
  })

  it('resolves a translated slug to the store one', async () => {
    db.queryOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ slug: 'blue-mug' })
    expect(await storeSlug('product', encodeURIComponent('नीला-मग'))).toBe('blue-mug')
    expect(db.queryOne.mock.calls[1][1]).toEqual(['product', 'नीला-मग'])
  })

  it('passes an unknown slug through', async () => {
    db.queryOne.mockResolvedValue(null)
    expect(await storeSlug('category', 'nothing')).toBe('nothing')
  })

  it('answers null when the lookup fails', async () => {
    db.queryOne.mockRejectedValue(new Error('relation does not exist'))
    expect(await sourceSlugFor('category', 'x')).toBeNull()
  })
})

describe('syncLocalizedSlugs', () => {
  it('gives a translated name a free slug and makes it current', async () => {
    db.queryMany.mockResolvedValue([{ entity: 'product', entity_id: 'p1', locale: 'hi', text: 'नीला मग', hash: 'h1' }])
    db.queryOne.mockResolvedValueOnce({ hit: true }).mockResolvedValueOnce({ hit: false })
    expect(await syncLocalizedSlugs()).toBe(1)
    expect(db.queryOne.mock.calls.map(c => c[1][1])).toEqual(['नीला-मग', 'नीला-मग-2'])
    expect(db.query).toHaveBeenCalledTimes(2)
    expect(db.query.mock.calls[0][0]).toContain('is_current = false')
    expect(db.query.mock.calls[1][1]).toEqual(['product', 'p1', 'hi', 'नीला-मग-2', 'h1'])
  })

  it('skips a name with no letters', async () => {
    db.queryMany.mockResolvedValue([{ entity: 'category', entity_id: 'c1', locale: 'ta', text: '!!!', hash: 'h' }])
    expect(await syncLocalizedSlugs()).toBe(0)
    expect(db.queryOne).not.toHaveBeenCalled()
    expect(db.query).not.toHaveBeenCalled()
  })
})

describe('localizedSlugs / allLocalizedSlugs', () => {
  it('reads the current slug per language', async () => {
    db.queryMany.mockResolvedValueOnce([{ locale: 'hi', slug: 'नीला-मग' }])
    expect(await localizedSlugs('product', 'p1')).toEqual({ hi: 'नीला-मग' })
    db.queryMany.mockRejectedValueOnce(new Error('no table'))
    expect(await localizedSlugs('product', 'p1')).toEqual({})
  })

  it('groups every slug by record', async () => {
    db.queryMany.mockResolvedValueOnce([
      { entity_id: 'p1', locale: 'hi', slug: 'a' },
      { entity_id: 'p1', locale: 'ta', slug: 'b' },
      { entity_id: 'p2', locale: 'hi', slug: 'c' },
    ])
    const all = await allLocalizedSlugs('product')
    expect(all.get('p1')).toEqual({ hi: 'a', ta: 'b' })
    expect(all.get('p2')).toEqual({ hi: 'c' })
  })
})

describe('localizeCatalogHrefs', () => {
  it('rewrites product and category links that have a slug in the language, keeping the query', async () => {
    db.queryMany.mockImplementation(async (_sql: string, [entity]: string[]) =>
      entity === 'category' ? [{ source: 'tools', slug: 'औज़ार' }] : [{ source: 'blue-mug', slug: 'नीला-मग' }]
    )
    const map = await localizeCatalogHrefs(['/categories/tools?sort=new', '/products/blue-mug', '/products/red-mug', '/about', null, 'https://x.test/products/a'], 'hi')
    expect([...map]).toEqual([
      ['/categories/tools?sort=new', `/categories/${encodeURIComponent('औज़ार')}?sort=new`],
      ['/products/blue-mug', `/products/${encodeURIComponent('नीला-मग')}`],
    ])
    expect(db.queryMany).toHaveBeenCalledTimes(2)
    expect(db.queryMany.mock.calls.find(c => c[1][0] === 'product')![1]).toEqual(['product', 'hi', ['blue-mug', 'red-mug']])
  })

  it('reads nothing without a language or catalog links', async () => {
    expect((await localizeCatalogHrefs(['/products/a'], null)).size).toBe(0)
    expect((await localizeCatalogHrefs(['/about', '#top'], 'hi')).size).toBe(0)
    expect(db.queryMany).not.toHaveBeenCalled()
  })

  it('keeps the links when the read fails', async () => {
    db.queryMany.mockRejectedValue(new Error('down'))
    expect((await localizeCatalogHrefs(['/products/a'], 'hi')).size).toBe(0)
  })
})
