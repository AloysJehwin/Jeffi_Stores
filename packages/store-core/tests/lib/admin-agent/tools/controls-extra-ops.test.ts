import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
const placement = vi.hoisted(() => ({ stockFollowsInventory: vi.fn(async () => false) }))
vi.mock('@/lib/orders/placement', () => placement)
vi.mock('@/lib/catalog/product-attribute-filters', () => ({ buildAttributeFilterClauses: () => ({ conditions: [], params: [] }) }))
vi.mock('@/lib/catalog/search', () => ({ buildProductSearchClause: () => ({ clause: 'TRUE', params: [] }) }))

import { EXTRA_OPERATIONS, EXTRA_KEYS, describeLogged, extraOperation } from '@/lib/admin-agent/tools/controls-extra-ops'
import { CONTROLS_TOOLS } from '@/lib/admin-agent/tools/controls'
import { TOOL_SCOPES } from '@/lib/admin-agent/permissions'

const P1 = '11111111-1111-4111-8111-111111111111'
const parse = async (op: string, input: Record<string, unknown>) => EXTRA_OPERATIONS[op].parse(input)
const propose = CONTROLS_TOOLS.find(t => t.name === 'propose_bulk_update_products')!

beforeEach(() => {
  vi.clearAllMocks()
  placement.stockFollowsInventory.mockResolvedValue(false)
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
