import { describe, it, expect, vi, beforeEach } from 'vitest'

const localizeRows = vi.fn()
const localizeOne = vi.fn()
const contentLocaleForRequest = vi.fn()
const termTranslations = vi.fn()
const getContentLocales = vi.fn()
const currentApp = vi.fn()
const isPreviewRequest = vi.fn(() => false)
vi.mock('@/lib/i18n/content/overlay', () => ({
  PRODUCT_CARD: [{ entity: 'product', slug: true }],
  PRODUCT_PAGE: [{ entity: 'product', slug: true }],
  localizeRows: (...a: unknown[]) => localizeRows(...a),
  localizeOne: (...a: unknown[]) => localizeOne(...a),
  contentLocaleForRequest: (...a: unknown[]) => contentLocaleForRequest(...a),
}))
vi.mock('@/lib/i18n/content/entities/catalog-terms', async () => {
  const { termId } = await vi.importActual<any>('@/lib/i18n/content/entities/catalog')
  return {
    termTranslations: (...a: unknown[]) => termTranslations(...a),
    termLabel: (map: Map<string, string>, text: string) => map.get(termId(text)) || text,
    termRecord: (map: Map<string, string>) => Object.fromEntries(map),
  }
})
vi.mock('@/lib/i18n/content/source', () => ({ getContentLocales: () => getContentLocales() }))
vi.mock('@/lib/service-routing', () => ({ currentApp: () => currentApp() }))
vi.mock('@/lib/i18n/content/preview-scope', () => ({ isPreviewRequest: () => isPreviewRequest() }))

import {
  applyLinkSlugs,
  labelFacets,
  linkSlugs,
  localizeLineItems,
  localizeOrderGroups,
  localizeOrderLines,
  localizeProductCards,
  localizeProductPage,
  localizeReviews,
  localizedCards,
  productTermTexts,
  readerLocale,
  withLinkSlugs,
  withProductTerms,
} from '@/lib/i18n/content/entities/catalog-read'

const identity = async (rows: unknown[]) => rows

beforeEach(() => {
  vi.clearAllMocks()
  localizeRows.mockImplementation(identity)
  localizeOne.mockImplementation(async (row: unknown) => row)
  contentLocaleForRequest.mockResolvedValue('hi')
  termTranslations.mockResolvedValue(new Map())
  getContentLocales.mockResolvedValue({ source: 'en', targets: ['hi'] })
  currentApp.mockReturnValue('storefront')
  isPreviewRequest.mockReturnValue(false)
})

const product = {
  id: 'p1',
  material: 'Stainless Steel',
  finish: null,
  color: 'Blue',
  size: '',
  target_audience: ['Kids'],
  specifications: { Thread_Size: 'M6', Coating: ['Zinc', 'Chrome'] },
  product_variants: [
    {
      variant_type: 'Colour',
      variant_name: 'Red',
      sub_variant_type: null,
      attributes: { Grip: 'Rubber' },
      sub_variants: [{ sub_variant_name: 'Large', attributes: { Edge: 'Sharp' } }],
    },
  ],
}

describe('productTermTexts', () => {
  it('lists every attribute, spec and option text of a product', () => {
    expect(productTermTexts(product)).toEqual([
      'Stainless Steel', 'Blue', 'Kids', 'Thread_Size', 'M6', 'Coating', 'Zinc', 'Chrome', 'Colour', 'Red', 'Grip', 'Rubber', 'Large', 'Edge', 'Sharp',
    ])
  })
})

describe('withProductTerms', () => {
  const terms = new Map([
    ['stainless steel', 'स्टेनलेस स्टील'],
    ['red', 'लाल'],
    ['large', 'बड़ा'],
    ['kids', 'बच्चे'],
    ['coating', 'कोटिंग'],
  ])

  it('translates columns, audiences and option names, leaving specs raw', () => {
    const out = withProductTerms(product, terms)
    expect(out.material).toBe('स्टेनलेस स्टील')
    expect(out.color).toBe('Blue')
    expect(out.finish).toBeNull()
    expect(out.target_audience).toEqual(['बच्चे'])
    expect(out.product_variants[0].variant_name).toBe('लाल')
    expect(out.product_variants[0].sub_variants[0].sub_variant_name).toBe('बड़ा')
    expect(out.specifications).toBe(product.specifications)
    expect(product.material).toBe('Stainless Steel')
  })

  it('returns the product itself with no translations', () => {
    expect(withProductTerms(product, new Map())).toBe(product)
  })
})

describe('localizeProductPage', () => {
  it('lays text, FAQs, media and attribute texts over the page row', async () => {
    localizeOne.mockImplementation(async (row: any) => ({ ...row, name: 'मग' }))
    termTranslations.mockResolvedValue(new Map([['stainless steel', 'स्टेनलेस स्टील']]))
    const page = { ...product, name: 'Mug', faqs: [{ id: 'f1', question: 'Q' }], media: [{ id: 'm1', alt: 'A' }] }
    const out = (await localizeProductPage(page, 'hi'))!
    expect(out).toMatchObject({ name: 'मग', material: 'स्टेनलेस स्टील', term_labels: { 'stainless steel': 'स्टेनलेस स्टील' } })
    expect(out.faqs).toHaveLength(1)
    expect(localizeRows).toHaveBeenCalledWith(page.faqs, 'hi', [{ entity: 'product_faq' }])
  })

  it('adds no faqs or media the row did not carry', async () => {
    const out = (await localizeProductPage({ id: 'p1', name: 'Mug' }, 'hi'))!
    expect(out).not.toHaveProperty('faqs')
    expect(out).not.toHaveProperty('media')
  })

  it('serves the row as it is in the content language', async () => {
    expect(await localizeProductPage(product, null)).toBe(product)
  })
})

describe('labelFacets', () => {
  const facets = {
    colors: [{ value: 'Blue', count: 2 }],
    grades: [],
    materials: [{ value: 'Stainless Steel', count: 3 }],
    finishes: [],
    compliances: [],
    variantTypes: [],
    variantValues: [],
    specFacets: [{ key: 'thread_size', values: [{ value: 'M6', count: 1 }] }],
  }

  it('adds a label beside each raw value it can translate', async () => {
    termTranslations.mockResolvedValue(new Map([['stainless steel', 'स्टेनलेस स्टील'], ['thread size', 'थ्रेड साइज़']]))
    const out = await labelFacets(facets, 'hi')
    expect(out.materials[0]).toEqual({ value: 'Stainless Steel', count: 3, label: 'स्टेनलेस स्टील' })
    expect(out.colors[0]).toBe(facets.colors[0])
    expect(out.specFacets[0]).toMatchObject({ key: 'thread_size', label: 'थ्रेड साइज़' })
    expect(out.specFacets[0].values[0]).toEqual({ value: 'M6', count: 1 })
    expect(facets.materials[0]).not.toHaveProperty('label')
  })

  it('leaves the facets alone in the content language or with no translations', async () => {
    expect(await labelFacets(facets, null)).toBe(facets)
    expect(termTranslations).not.toHaveBeenCalled()
    expect(await labelFacets(facets, 'hi')).toBe(facets)
  })
})

describe('readerLocale', () => {
  it('is the request language when the store translates into it', async () => {
    expect(await readerLocale('hi')).toBe('hi')
  })

  it('is the content language for a reader of it on a multi-language store', async () => {
    contentLocaleForRequest.mockResolvedValue(null)
    expect(await readerLocale()).toBe('en')
    getContentLocales.mockResolvedValue({ source: 'en', targets: [] })
    expect(await readerLocale()).toBeNull()
  })

  it('is null on an admin preview (the draft reads as written)', async () => {
    contentLocaleForRequest.mockResolvedValue(null)
    isPreviewRequest.mockReturnValue(true)
    expect(await readerLocale()).toBeNull()
  })

  it('is null on staff apps', async () => {
    contentLocaleForRequest.mockResolvedValue(null)
    currentApp.mockReturnValue('admin')
    expect(await readerLocale()).toBeNull()
  })
})

describe('localizeReviews', () => {
  const tamil = { id: 'r1', title: 'சூப்பர்', comment: 'மிகவும் நல்லது' }
  const english = { id: 'r2', title: 'Great', comment: 'Works well' }

  it('keeps the author words and language beside a translation', async () => {
    localizeRows.mockImplementation(async (rows: any[]) => rows.map(r => (r.id === 'r1' ? { ...r, title: 'Super', comment: 'Very good' } : r)))
    const [a, b] = await localizeReviews([tamil, english], 'en')
    expect(a).toEqual({ id: 'r1', title: 'Super', comment: 'Very good', original_title: 'சூப்பர்', original_comment: 'மிகவும் நல்லது', translated_from: 'ta' })
    expect(b).toBe(english)
  })

  it('shows the author words when the review is now in the reader language', async () => {
    localizeRows.mockImplementation(async (rows: any[]) => rows.map(r => ({ ...r, title: 'बढ़िया' })))
    const [a] = await localizeReviews([english], 'en')
    expect(a).toBe(english)
  })

  it('does nothing without a reader language', async () => {
    expect(await localizeReviews([tamil], null)).toEqual([tamil])
    expect(localizeRows).not.toHaveBeenCalled()
  })
})

describe('linkSlugs', () => {
  it('maps each record to the language slug, or its own', async () => {
    localizeRows.mockImplementation(async (rows: any[]) => rows.map(r => (r.id === 'c1' ? { ...r, slug: 'औज़ार' } : r)))
    const map = await linkSlugs('category', [{ id: 'c1', slug: 'tools' }, { id: 'c2', slug: 'garden' }, { id: null, slug: 'x' }, { id: 'c3', slug: null }], 'hi')
    expect([...map]).toEqual([['c1', 'औज़ार'], ['c2', 'garden']])
    expect(localizeRows.mock.calls[0][2]).toEqual([{ entity: 'category', slug: true, fields: [] }])
  })
})

describe('cards and line items', () => {
  it('translates the attribute columns of compare cards', async () => {
    termTranslations.mockResolvedValue(new Map([['steel', 'स्टील']]))
    const [card] = await localizeProductCards([{ id: 'p1', name: 'Mug', material: 'Steel' }], 'hi')
    expect(card.material).toBe('स्टील')
  })

  it('localizes card rows in the request language, skipping empty lists', async () => {
    const rows = [{ id: 'p1', name: 'Mug' }]
    await localizedCards(rows, 'hi')
    expect(contentLocaleForRequest).toHaveBeenCalledWith('hi')
    expect(localizeRows).toHaveBeenCalledWith(rows, 'hi', [{ entity: 'product', slug: true }])
    expect(await localizedCards([])).toEqual([])
    expect(contentLocaleForRequest).toHaveBeenCalledTimes(1)
  })

  it('translates a cart line product and its option names', async () => {
    localizeRows.mockImplementation(async (rows: any[]) => rows.map(r => ({ ...r, products: { ...r.products, name: 'मग' } })))
    termTranslations.mockResolvedValue(new Map([['red', 'लाल']]))
    const [line] = await localizeLineItems([{ id: 'l1', products: { id: 'p1', name: 'Mug', slug: 'mug' }, variant: { variant_name: 'Red' }, sub_variant: null }])
    expect(line.products.name).toBe('मग')
    expect(line.variant.variant_name).toBe('लाल')
    expect(line.sub_variant).toBeNull()
  })

  it('returns the lines as they are in the content language', async () => {
    contentLocaleForRequest.mockResolvedValue(null)
    const rows = [{ id: 'l1', products: { id: 'p1', name: 'Mug' } }]
    expect(await localizeLineItems(rows)).toBe(rows)
  })
})

describe('link slugs beside store slugs', () => {
  it('adds link_slug only where the language slug differs', () => {
    const rows = [{ id: 'c1', slug: 'tools' }, { id: 'c2', slug: 'garden' }, { id: null, slug: 'x' }]
    const out = applyLinkSlugs(rows, new Map([['c1', 'औज़ार'], ['c2', 'garden']]))
    expect(out[0]).toEqual({ id: 'c1', slug: 'tools', link_slug: 'औज़ार' })
    expect(out[1]).toBe(rows[1])
    expect(out[2]).toBe(rows[2])
    expect(applyLinkSlugs(rows, new Map())).toBe(rows)
  })

  it('reads by another id column', () => {
    const [slide] = applyLinkSlugs([{ category_id: 'c1', slug: 'tools' }], new Map([['c1', 'औज़ार']]), 'category_id')
    expect(slide.link_slug).toBe('औज़ार')
  })

  it('reads the slugs for the rows, and nothing in the content language', async () => {
    localizeRows.mockImplementation(async (rows: any[]) => rows.map(r => ({ ...r, slug: 'औज़ार' })))
    const [row] = await withLinkSlugs('category', [{ id: 'c1', slug: 'tools', name: 'Tools' }], 'hi')
    expect(row).toEqual({ id: 'c1', slug: 'tools', name: 'Tools', link_slug: 'औज़ार' })
    const rows = [{ id: 'c1', slug: 'tools' }]
    expect(await withLinkSlugs('category', rows, null)).toBe(rows)
  })
})

describe('order lines', () => {
  const line = { id: 'oi1', product_id: 'p1', product_name: 'Bolt - M6 - Zinc', variant_name: 'M6 / Zinc', sub_variant_name: 'Zinc' }

  it('translates variant and option names part by part and keeps the name suffix', async () => {
    localizeRows.mockImplementation(async (rows: any[]) => rows.map(r => ({ ...r, product_name: 'बोल्ट' })))
    termTranslations.mockResolvedValue(new Map([['zinc', 'जस्ता']]))
    const [out] = await localizeOrderLines([line], 'hi')
    expect(out.variant_name).toBe('M6 / जस्ता')
    expect(out.sub_variant_name).toBe('जस्ता')
    expect(out.product_name).toBe('बोल्ट - M6 - जस्ता')
    expect(termTranslations.mock.calls[0][0]).toEqual(['M6', 'Zinc', 'Zinc'])
  })

  it('leaves a product name without a translation as stored', async () => {
    termTranslations.mockResolvedValue(new Map([['zinc', 'जस्ता']]))
    const [out] = await localizeOrderLines([line], 'hi')
    expect(out.product_name).toBe('Bolt - M6 - Zinc')
  })

  it('returns the lines as they are in the content language', async () => {
    expect(await localizeOrderLines([line], null)).toEqual([line])
    expect(localizeRows).not.toHaveBeenCalled()
  })

  it('puts each order its own lines back', async () => {
    termTranslations.mockResolvedValue(new Map([['zinc', 'जस्ता']]))
    const orders = [
      { id: 'o1', order_items: [line, { ...line, id: 'oi2', variant_name: 'Zinc', product_name: 'Nut - Zinc' }] },
      { id: 'o2', order_items: [] },
      { id: 'o3', order_items: [{ ...line, id: 'oi3' }] },
    ]
    const out = await localizeOrderGroups(orders, 'hi')
    expect(out.map(o => o.order_items.map((l: any) => [l.id, l.variant_name]))).toEqual([
      [['oi1', 'M6 / जस्ता'], ['oi2', 'जस्ता']],
      [],
      [['oi3', 'M6 / जस्ता']],
    ])
  })
})
