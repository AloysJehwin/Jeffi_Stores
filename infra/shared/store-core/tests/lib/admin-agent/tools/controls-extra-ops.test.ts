import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
const placement = vi.hoisted(() => ({ stockFollowsInventory: vi.fn(async () => false) }))
vi.mock('@/lib/orders/placement', () => placement)
vi.mock('@/lib/catalog/product-attribute-filters', () => ({ buildAttributeFilterClauses: () => ({ conditions: [], params: [] }) }))
vi.mock('@/lib/catalog/search', () => ({ buildProductSearchClause: () => ({ clause: 'TRUE', params: [] }) }))
// Undefined reads as India; a test abroad sets a region once.
const region = vi.hoisted(() => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => region)

import { EXTRA_OPERATIONS, EXTRA_KEYS, describeLogged, extraOperation } from '@/lib/admin-agent/tools/controls-extra-ops'
import { CONTROLS_TOOLS } from '@/lib/admin-agent/tools/controls'
import { TOOL_SCOPES } from '@/lib/admin-agent/permissions'
import { toolFor } from '@/lib/admin-agent/region'
import { countryLocale } from '@/lib/ai/prompt-locale'
import { INDIA_REGION } from '@jeffi/i18n'

const P1 = '11111111-1111-4111-8111-111111111111'
const parse = async (op: string, input: Record<string, unknown>) => EXTRA_OPERATIONS[op].parse(input)
const propose = CONTROLS_TOOLS.find(t => t.name === 'propose_bulk_update_products')!

beforeEach(() => {
  vi.clearAllMocks()
  placement.stockFollowsInventory.mockResolvedValue(false)
  region.getStoreRegion.mockResolvedValue(undefined)
})

// A finished product job that saved before-values.
const done = {
  id: '22222222-2222-4222-8222-222222222222', operation: 'set_discount', value: '10', product_count: 2, applied_by: null, applied_at: '2026-12-24T10:00:00Z',
  rolled_back_at: null, status: 'done', processed: 2, total: 2, kept: true, sample_names: ['Bolt'], later_ops: 0,
}
const GERMANY = { ...INDIA_REGION, country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }

describe('set_selling_unit', () => {
  it('refuses a pack called "unit", which is a single piece', async () => {
    const selling_unit = { unit: 'unit', factor: 10 }
    await expect(propose.handler({ operation: 'set_selling_unit', selling_unit, product_ids: [P1] })).rejects.toThrow(/single piece/)
  })
})

describe('extra Controls operations: value rules', () => {
  it('stock sync reads per-level status and defaults to computed when on', async () => {
    const on = await parse('set_stock_sync', { value: true })
    expect(on.value).toEqual({ enabled: true, products: 'computed', variants: 'computed', subs: 'computed' })
    const off = await parse('set_stock_sync', { value: 'false', stock_levels: { products: 'In Stock', variants: 'Low Stock' } })
    expect(off.value).toEqual({ enabled: false, products: 'In Stock', variants: 'Low Stock', subs: 'keep' })
  })

  it('stock sync cannot be turned off while stock follows inventory', async () => {
    placement.stockFollowsInventory.mockResolvedValue(true)
    await expect(parse('set_stock_sync', { value: false })).rejects.toThrow(/follow/i)
  })

  it('refuses an unknown stock level and an empty stock status change', async () => {
    await expect(parse('set_stock_sync', { value: true, stock_levels: { products: 'Plenty' } })).rejects.toThrow(/stock level/i)
    await expect(parse('set_stock_status', { stock_levels: {} })).rejects.toThrow(/at least one level/)
  })

  it('GST rate must be a slab', async () => {
    expect((await parse('set_gst_percentage', { value: '18%' })).value).toBe('18')
    await expect(parse('set_gst_percentage', { value: 17 })).rejects.toThrow(/GST rate/)
  })

  it('field operations validate like the API and clear with a blank value', async () => {
    expect((await parse('set_moq', { value: 5 })).value).toBe('5')
    await expect(parse('set_moq', { value: 0 })).rejects.toThrow(/whole number/)
    expect((await parse('set_moq', { value: '' })).value).toBe('')
    await expect(parse('set_extra_delivery_days', { value: '' })).rejects.toThrow(/needs a value/)
    expect((await parse('set_fragile', { value: 'yes' })).value).toBe('true')
    await expect(parse('set_fragile', { value: 'maybe' })).rejects.toThrow(/true or false/)
    expect((await parse('set_launch_date', { value: '2027-01-15' })).value).toBe('2027-01-15')
    await expect(parse('set_launch_date', { value: '15/01/2027' })).rejects.toThrow(/YYYY-MM-DD/)
    await expect(parse('set_warranty_type', { value: 'dealer' })).rejects.toThrow(/manufacturer, seller/)
  })

  it('package and declarations need at least one valid field', async () => {
    expect((await parse('set_package', { package: { weight_grams: '250', length_cm: 10 } })).value).toEqual({ weight_grams: 250, length_cm: 10 })
    await expect(parse('set_package', { package: {} })).rejects.toThrow(/at least one/)
    await expect(parse('set_package', { package: { weight_grams: 1.5 } })).rejects.toThrow(/whole grams/)
    expect((await parse('set_declarations', { declarations: { packer_name: ' Acme ' } })).value).toEqual({ packer_name: 'Acme' })
    await expect(parse('set_declarations', { declarations: {} })).rejects.toThrow(/at least one/)
  })

  it('category and brand resolve a name to its id', async () => {
    db.queryMany.mockResolvedValueOnce([{ id: P1, name: 'Fasteners' }])
    expect(await parse('set_category', { value: 'fasteners' })).toEqual({ value: P1, label: 'Fasteners' })
    expect((await parse('set_brand', { value: '' })).value).toBe('')
    await expect(parse('set_category', { value: '' })).rejects.toThrow(/needs a category/)
  })

  it('describes logged values for History', () => {
    expect(describeLogged({ enabled: true, products: 'computed', variants: 'keep' })).toBe('enabled true, products computed')
    expect(describeLogged(true)).toBe('yes')
    expect(describeLogged(null)).toBe('')
  })
})

describe('extra Controls operations: wiring', () => {
  it('are offered by the propose tool and share its scope', () => {
    const offered = (propose.inputSchema.properties as any).operation.enum as string[]
    for (const k of EXTRA_KEYS) expect(offered).toContain(k)
    expect(TOOL_SCOPES.propose_bulk_update_products).toBe('controls:write')
    expect(extraOperation('set_stock_sync')).toBeTruthy()
    expect(extraOperation('nope')).toBeNull()
  })

  it('proposes a stock sync with a preview of the products it changes', async () => {
    db.queryMany.mockResolvedValueOnce([{ id: P1 }]).mockResolvedValueOnce([
      { id: P1, name: 'Bolt', sku: 'B1', inventory_sync: false, stock_status: 'In Stock', is_digital: false, low_stock_threshold: null, total: 1 },
    ])
    const r = (await propose.handler({ operation: 'set_stock_sync', value: true, product_ids: [P1] })) as any
    expect(r.proposed).toBe(true)
    expect(r.kind).toBe('bulk_update_products')
    expect(r.payload).toMatchObject({ operation: 'set_stock_sync', productIds: [P1], value: { enabled: true, products: 'computed' } })
  })

  it('leaves out digital products and says when nothing is left', async () => {
    db.queryMany.mockResolvedValueOnce([{ id: P1 }]).mockResolvedValueOnce([
      { id: P1, name: 'Ebook', sku: null, inventory_sync: false, stock_status: 'In Stock', is_digital: true, low_stock_threshold: null, total: 1 },
    ])
    const r = (await propose.handler({ operation: 'set_stock_sync', value: true, product_ids: [P1] })) as any
    expect(r.proposed).toBe(false)
  })

  it('warns that a bulk GST change leaves subscription prices alone', async () => {
    db.queryMany.mockResolvedValueOnce([{ id: P1 }]).mockResolvedValueOnce([{ id: P1, name: 'Bolt', sku: 'B1', gst_pct: 12, price_ex: 100, price: 112, total: 1 }])
    const r = (await propose.handler({ operation: 'set_gst_percentage', value: 18, product_ids: [P1] })) as any
    expect(r.proposed).toBe(true)
    expect(JSON.stringify(r.ui_blocks)).toContain('Subscription prices stay')
  })
})

describe('India-only Controls operations abroad', () => {
  const find = CONTROLS_TOOLS.find(t => t.name === 'find_products_for_bulk_update')!
  const ops = (t: typeof propose | null) => (t!.inputSchema.properties as any).operation.enum as string[]

  it('a store in India keeps every operation and the same words', () => {
    expect(toolFor(propose, countryLocale('IN'))).toBe(propose)
    expect(toolFor(find, countryLocale('IN'))).toBe(find)
  })

  it('a store abroad is not offered GST, HSN, ex-GST MRP or COD changes', () => {
    for (const t of [propose, find]) {
      const abroad = toolFor(t, countryLocale('DE'))
      for (const k of ['set_mrp_ex_gst', 'set_hsn_code', 'set_gst_percentage', 'set_cod_allowed']) expect(ops(abroad)).not.toContain(k)
      expect(ops(abroad)).toContain('set_discount')
      expect(ops(abroad)).toContain('set_fragile')
    }
    const words = toolFor(propose, countryLocale('DE'))!.description
    expect(words).not.toMatch(/GST|HSN|rupee|set_cod_allowed/)
    expect(words).toContain('set_fragile')
  })

  it('refuses a GST rate change abroad before reading any product', async () => {
    region.getStoreRegion.mockResolvedValueOnce(GERMANY)
    await expect(propose.handler({ operation: 'set_gst_percentage', value: 18, product_ids: [P1] })).rejects.toThrow(/only for stores in India/)
    expect(db.queryMany).not.toHaveBeenCalled()
  })

  it('still runs the other operations abroad', async () => {
    region.getStoreRegion.mockResolvedValue(GERMANY)
    db.queryMany.mockResolvedValueOnce([{ id: P1 }]).mockResolvedValueOnce([
      { id: P1, name: 'Bolt', sku: 'B1', inventory_sync: false, stock_status: 'In Stock', is_digital: false, low_stock_threshold: null, total: 1 },
    ])
    const r = (await propose.handler({ operation: 'set_stock_sync', value: true, product_ids: [P1] })) as any
    expect(r.proposed).toBe(true)
    expect(region.getStoreRegion).not.toHaveBeenCalled()
  })
})

describe('Controls previews abroad', () => {
  const rollback = CONTROLS_TOOLS.find(t => t.name === 'propose_rollback_bulk_update')!
  const bolt = { id: P1, name: 'Bolt', sku: 'B1', mrp_ex_gst: 100, discount_pct: 10, price: 90, has_variants: false, total: 1 }
  const nowAfter = (r: any) => r.ui_blocks.find((b: any) => b.type === 'table').rows[0].slice(2)

  it('keeps the MRP ex-GST words and rupees in India', async () => {
    db.queryMany.mockResolvedValueOnce([{ id: P1 }]).mockResolvedValueOnce([{ ...bolt, gst_pct: 18 }])
    const r = (await propose.handler({ operation: 'inflate_price', value: 5, product_ids: [P1] })) as any
    expect(nowAfter(r)).toEqual(['₹90.00 (MRP ₹100.00 ex-GST, 10% off)', '₹111.51 (MRP ₹105.00 ex-GST)'])
    expect(JSON.stringify(r.ui_blocks)).toContain('each from its own MRP (Ex-GST).')
  })

  it('raises from the price a product really sells at, as the change itself does', async () => {
    db.queryMany.mockResolvedValueOnce([{ id: P1 }]).mockResolvedValueOnce([{ ...bolt, price: 118, price_ex_gst: 100, gst_pct: 18 }])
    const r = (await propose.handler({ operation: 'inflate_price', value: 5, product_ids: [P1] })) as any
    expect(nowAfter(r)[1]).toBe('₹123.90 (MRP ₹105.00 ex-GST)')
  })

  it("shows the list price in the store's currency abroad", async () => {
    region.getStoreRegion.mockResolvedValue(GERMANY)
    db.queryMany.mockResolvedValueOnce([{ id: P1 }]).mockResolvedValueOnce([{ ...bolt, gst_pct: 0 }])
    const r = (await propose.handler({ operation: 'inflate_price', value: 5, product_ids: [P1] })) as any
    expect(nowAfter(r)).toEqual(['€90.00 (list price €100.00, 10% off)', '€94.50 (list price €105.00)'])
    const text = JSON.stringify(r.ui_blocks)
    expect(text).toContain('each from its own list price.')
    expect(text).not.toMatch(/₹|MRP|GST/)
  })

  it("tells when an undone change ran on the store's clock", async () => {
    region.getStoreRegion.mockResolvedValue(GERMANY)
    db.queryMany.mockResolvedValueOnce([
      { ...done, applied_by: 'Ana', applied_at: '2026-12-24T23:30:00Z' },
    ])
    const r = (await rollback.handler({})) as any
    expect(r.proposed).toBe(true)
    expect(r.confirmation).toContain('applied 25 Dec, 0:30')
    expect(JSON.stringify(r.ui_blocks)).toContain('25 Dec, 0:30 by Ana')
  })
})

describe('Controls rollback proposals', () => {
  const rollback = CONTROLS_TOOLS.find(t => t.name === 'propose_rollback_bulk_update')!

  it('reads product jobs alone, and waits for a running one to finish', async () => {
    db.queryMany.mockResolvedValueOnce([{ ...done, status: 'running', processed: 40, total: 120 }])
    const r = (await rollback.handler({})) as any
    expect(r.proposed).toBe(false)
    expect(r.info).toMatch(/is still running \(40 of 120\)\. It can be rolled back once it has finished\.$/)
    expect(db.queryMany.mock.calls[0][0]).toContain("l.target = 'products'")
  })

  it('offers nothing for a job that changed nothing', async () => {
    db.queryMany.mockResolvedValueOnce([{ ...done, status: 'failed', kept: false }])
    const r = (await rollback.handler({})) as any
    expect(r.proposed).toBe(false)
    expect(r.info).toMatch(/changed nothing, so there is nothing to roll back\.$/)
  })

  it('lists only finished, rollable older jobs after one already rolled back', async () => {
    db.queryMany.mockResolvedValueOnce([
      { ...done, rolled_back_at: '2026-12-26T10:00:00Z' },
      { ...done, id: '33333333-3333-4333-8333-333333333333', status: 'running' },
      { ...done, id: '44444444-4444-4444-8444-444444444444', kept: false },
      { ...done, id: '55555555-5555-4555-8555-555555555555' },
    ])
    const r = (await rollback.handler({})) as any
    expect(r.proposed).toBe(false)
    expect(r.recent.map((x: any) => x.logId)).toEqual(['55555555-5555-4555-8555-555555555555'])
  })
})
