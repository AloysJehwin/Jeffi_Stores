import { describe, it, expect, vi, beforeEach } from 'vitest'
// No store language to lay over content: rows come back as stored, without the locale lookup touching the db mock.
vi.mock('@/lib/i18n/content/overlay', async importOriginal => ({ ...(await importOriginal<object>()), contentLocaleForRequest: async () => null }))
import { NextRequest } from 'next/server'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn() }))
vi.mock('@/lib/shared/rag', () => ({
  embedWithModel: vi.fn(),
  LEGACY_EMBED_MODEL: 'nomic-embed-text',
  runWithHnswTuning: vi.fn(),
}))
vi.mock('@/lib/shared/storefront-ai', () => ({ storefrontAiAllowed: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: async () => ({ gstEnabled: true }) }))

import { GET } from '@storefront/app/api/(public)/products/search/route'
import { queryMany } from '@/lib/shared/db'
import { embedWithModel, runWithHnswTuning } from '@/lib/shared/rag'
import { storefrontAiAllowed } from '@/lib/shared/storefront-ai'

const mockQueryMany = vi.mocked(queryMany)
const mockEmbed = vi.mocked(embedWithModel)
const mockRunWithHnswTuning = vi.mocked(runWithHnswTuning)
const mockStorefrontAiAllowed = vi.mocked(storefrontAiAllowed)

const raw = { has_variants: false, price: 23.6, base_price: '23.60', price_ex_gst: '20.00', variant_min_price: null, sold_as: null }
const PRODUCTS = [
  { ...raw, id: 'p1', name: 'Widget A', slug: 'widget-a' },
  { ...raw, id: 'p2', name: 'Widget B', slug: 'widget-b' },
  { ...raw, id: 'p3', name: 'Widget C', slug: 'widget-c' },
]
// `price` is one piece's, which a quotation takes; shown_price what a shopper sees.
const WIDGET_A = { id: 'p1', name: 'Widget A', slug: 'widget-a', has_variants: false, price: 23.6, shown_price: 23.6 }

function makeReq(params: Record<string, string> = {}) {
  const url = new URL('http://localhost/api/products/search')
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  return new NextRequest(url.toString())
}

describe('GET /api/products/search', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockStorefrontAiAllowed.mockResolvedValue(true)
  })

  it('returns empty array when q is too short (< 2 chars)', async () => {
    const res = await GET(makeReq({ q: 'a' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual([])
  })

  it('returns empty array when q is empty', async () => {
    const res = await GET(makeReq())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual([])
  })

  it('returns rows directly when >= 3 ILIKE results (no semantic fallback)', async () => {
    mockQueryMany.mockResolvedValueOnce(PRODUCTS as any)
    const res = await GET(makeReq({ q: 'widget' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toHaveLength(3)
    expect(mockEmbed).not.toHaveBeenCalled()
  })

  it('calls semantic fallback when ILIKE finds < 3 results', async () => {
    const fewRows = [PRODUCTS[0]]
    mockQueryMany.mockResolvedValueOnce(fewRows as any)
    // semantic: embed + runWithHnswTuning returns empty rows
    mockEmbed.mockResolvedValueOnce({ vector: [0.1, 0.2], model: 'nomic-embed-text' } as any)
    mockRunWithHnswTuning.mockResolvedValueOnce({ rows: [] } as any)

    const res = await GET(makeReq({ q: 'wid' }))
    expect(res.status).toBe(200)
    expect(mockEmbed).toHaveBeenCalled()
  })

  it('merges ILIKE and semantic results, ILIKE first', async () => {
    const ilikeRow = [PRODUCTS[0]]
    const semanticRows = [PRODUCTS[1], PRODUCTS[2]]
    mockQueryMany
      .mockResolvedValueOnce(ilikeRow as any) // ILIKE query
      .mockResolvedValueOnce(semanticRows as any) // semantic product fetch
    mockEmbed.mockResolvedValueOnce({ vector: [0.1, 0.2], model: 'nomic-embed-text' } as any)
    mockRunWithHnswTuning.mockResolvedValueOnce({
      rows: [
        { source_table: 'products', source_id: 'p2' },
        { source_table: 'products', source_id: 'p3' },
      ],
    } as any)

    const res = await GET(makeReq({ q: 'wid' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    // p1 (ilike) should come first, deduplicated
    expect(body[0].id).toBe('p1')
  })

  it('returns only ILIKE rows when semantic returns empty', async () => {
    const ilikeRow = [PRODUCTS[0]]
    mockQueryMany.mockResolvedValueOnce(ilikeRow as any)
    mockEmbed.mockResolvedValueOnce({ vector: [0.1], model: 'nomic-embed-text' } as any)
    mockRunWithHnswTuning.mockResolvedValueOnce({ rows: [] } as any)

    const res = await GET(makeReq({ q: 'wid' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual([WIDGET_A])
  })

  it('uses categoryId branch when provided', async () => {
    mockQueryMany.mockResolvedValueOnce(PRODUCTS as any)
    const res = await GET(makeReq({ q: 'widget', categoryId: 'cat-1' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toHaveLength(3)
    // categoryId path passes 4 params
    expect(mockQueryMany).toHaveBeenCalledWith(expect.stringContaining('UNION ALL'), expect.arrayContaining(['cat-1']))
  })

  it('uses excludeId when provided', async () => {
    mockQueryMany.mockResolvedValueOnce(PRODUCTS as any)
    const res = await GET(makeReq({ q: 'widget', excludeId: 'p1' }))
    expect(res.status).toBe(200)
    expect(mockQueryMany).toHaveBeenCalledWith(expect.any(String), expect.arrayContaining(['p1']))
  })

  it('caps limit at 20', async () => {
    mockQueryMany.mockResolvedValueOnce([] as any)
    mockEmbed.mockResolvedValueOnce({ vector: [], model: 'nomic-embed-text' } as any)
    mockRunWithHnswTuning.mockResolvedValueOnce({ rows: [] } as any)
    const res = await GET(makeReq({ q: 'bolt', limit: '99' }))
    expect(res.status).toBe(200)
    // limit capped to 20 — passed as 3rd param
    expect(mockQueryMany).toHaveBeenCalledWith(expect.any(String), [expect.any(String), null, 20])
  })

  it('handles semantic fallback with variant product_ids', async () => {
    const ilikeRow: any[] = []
    const variantProducts = [{ product_id: 'p2' }]
    const productRows = [PRODUCTS[1]]

    mockQueryMany
      .mockResolvedValueOnce(ilikeRow) // ILIKE
      .mockResolvedValueOnce(variantProducts as any) // variant → product lookup
      .mockResolvedValueOnce(productRows as any) // final product fetch

    mockEmbed.mockResolvedValueOnce({ vector: [0.5], model: 'nomic-embed-text' } as any)
    mockRunWithHnswTuning.mockResolvedValueOnce({
      rows: [{ source_table: 'product_variants', source_id: 'v1' }],
    } as any)

    const res = await GET(makeReq({ q: 'bolt' }))
    expect(res.status).toBe(200)
  })

  it('skips the semantic fallback when the store plan has no storefront AI', async () => {
    mockQueryMany.mockResolvedValueOnce([PRODUCTS[0]] as any)
    mockStorefrontAiAllowed.mockResolvedValue(false)

    const res = await GET(makeReq({ q: 'wid' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual([WIDGET_A])
    expect(mockEmbed).not.toHaveBeenCalled()
  })

  it('a product sold only by the box shows the box and its price', async () => {
    const pack = { unit: 'box', display_label: null, dimension: 'count', factor: 10, min_qty: 1, qty_step: 1 }
    const sold_as = { price: 23.6, price_ex_gst: 20, shown: 23.6, mrp: null, prior_price: null, pack }
    mockQueryMany.mockResolvedValueOnce([{ ...PRODUCTS[0], sold_as }] as any)
    mockStorefrontAiAllowed.mockResolvedValue(false)
    expect(await (await GET(makeReq({ q: 'wid' }))).json()).toEqual([{ ...WIDGET_A, shown_price: 236, pack }])
  })

  it('returns empty when semantic throws', async () => {
    mockQueryMany.mockResolvedValueOnce([] as any)
    mockEmbed.mockRejectedValueOnce(new Error('embedding failed'))

    const res = await GET(makeReq({ q: 'bolt' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual([])
  })
})
