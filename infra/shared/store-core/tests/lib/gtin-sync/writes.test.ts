import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ sql: [] as string[], rows: [] as any[] }))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(async (sql: string) => (m.sql.push(sql), { rowCount: 1, rows: [] })),
  queryOne: vi.fn(),
  queryMany: vi.fn(async (sql: string) => (m.sql.push(sql), m.rows)),
}))
vi.mock('@/lib/amazon/client', () => ({ searchCatalogItems: vi.fn() }))

import { saveGtin, saveAsin } from '@/lib/gtin-sync/writes'
import { makeDeps, processUnit, emptyTally } from '@/lib/gtin-sync/process'
import type { Unit } from '@/lib/gtin-sync/types'

beforeEach(() => {
  m.sql = []
  m.rows = []
})

describe('gtin-sync writes', () => {
  it('only writes while the unit has no barcode and never to a parent', async () => {
    await saveGtin('product', 'p1', '4006381333931', 'scan', 'exact')
    await saveGtin('variant', 'v1', '4006381333931', 'scan', 'exact')
    await saveAsin('product', 'p1', 'B0AAA', 'gtin')
    expect(m.sql[0]).toMatch(/gtin IS NULL OR gtin = ''/)
    expect(m.sql[0]).toMatch(/NOT EXISTS \(SELECT 1 FROM product_variants/)
    expect(m.sql[1]).toMatch(/NOT EXISTS \(SELECT 1 FROM product_sub_variants/)
    expect(m.sql[2]).toMatch(/asin IS NULL OR asin = ''/)
  })

  it('a dry run writes nothing at all', async () => {
    const u: Unit = { key: 'k', level: 'variant', unitId: 'u1', productId: 'p1', variantId: 'u1', subVariantId: null, sku: 'S', productName: 'Bosch Drill', label: '', brandId: 'b1', brand: 'Bosch', part: 'GSR120', gtin: null, gtinSource: null, asin: null }
    const item = { asin: 'B0AAA', summaries: [{ itemName: 'Bosch Drill', brand: 'Bosch' }], attributes: { part_number: [{ value: 'GSR120' }] }, identifiers: [{ identifiers: [{ identifierType: 'EAN', identifier: '4006381333931' }] }] }
    const d = makeDeps(async () => [item])
    ;(d as any).prefixStatus = () => 'trusted'
    d.load = async () => {}
    const t = emptyTally()
    await processUnit(u, 'dry_run', null, d, t)
    expect(t.counts.b1.safe).toBe(1)
    expect(m.sql.filter(s => /^\s*(UPDATE|INSERT)/i.test(s))).toEqual([])
  })
})
