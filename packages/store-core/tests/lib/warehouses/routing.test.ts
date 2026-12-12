import { describe, it, expect } from 'vitest'
import { holdsLine, pickWarehouse, pincodeCloseness } from '@/lib/warehouses/routing-pure'
import { DEFAULT_ROUTING, type RoutingCandidate, type RoutingLine, type RoutingSettings } from '@/lib/warehouses/types'

const line = (id: string, productId: string, extra: Partial<RoutingLine> = {}): RoutingLine => ({
  orderItemId: id, productId, variantId: null, subVariantId: null, quantity: 1, ...extra,
})
const wh = (id: string, products: string[], extra: Partial<RoutingCandidate> = {}): RoutingCandidate => ({
  id, isDefault: false, pincode: null, holds: products.map(p => ({ productId: p, variantId: null, subVariantId: null, stock: null })), ...extra,
})
const S = (o: Partial<RoutingSettings> = {}): RoutingSettings => ({ ...DEFAULT_ROUTING, ...o })

describe('holdsLine', () => {
  it('a product-level assignment covers every variant', () => {
    expect(holdsLine(wh('a', ['p']), line('1', 'p', { variantId: 'v1' })).held).toBe(true)
  })
  it('a variant row covers only that variant', () => {
    const c: RoutingCandidate = { id: 'a', isDefault: false, pincode: null, holds: [{ productId: 'p', variantId: 'v1', subVariantId: null, stock: 4 }] }
    expect(holdsLine(c, line('1', 'p', { variantId: 'v1' }))).toEqual({ held: true, stock: 4 })
    expect(holdsLine(c, line('1', 'p', { variantId: 'v2' })).held).toBe(false)
    expect(holdsLine(c, line('1', 'p')).held).toBe(false)
  })
  it('another product is not held', () => {
    expect(holdsLine(wh('a', ['q']), line('1', 'p')).held).toBe(false)
  })
})

describe('pincodeCloseness', () => {
  it('longer shared prefix is closer, then the smaller gap', () => {
    expect(pincodeCloseness('110001', '110099').shared).toBe(4)
    expect(pincodeCloseness('560001', '110099').shared).toBe(0)
    expect(pincodeCloseness('110010', '110099').gap).toBe(89)
  })
  it('a missing pincode is the worst', () => {
    expect(pincodeCloseness(null, '110001').shared).toBe(-1)
  })
})

describe('pickWarehouse majority', () => {
  it('picks the warehouse holding most lines', () => {
    const r = pickWarehouse([line('1', 'p'), line('2', 'q'), line('3', 'r')], [wh('a', ['p']), wh('b', ['q', 'r'])], null, S())
    expect(r.warehouseId).toBe('b')
    expect(r.lines).toBe(2)
    expect(r.total).toBe(3)
    expect(r.perWarehouse).toEqual([{ warehouseId: 'a', lines: 1 }, { warehouseId: 'b', lines: 2 }])
    expect(r.perItem.find(i => i.orderItemId === '1')?.warehouseIds).toEqual(['a'])
  })
  it('breaks a tie on stock covering the quantity first', () => {
    const lines = [line('1', 'p', { quantity: 5 })]
    const a: RoutingCandidate = { ...wh('a', []), holds: [{ productId: 'p', variantId: null, subVariantId: null, stock: 2 }] }
    const b: RoutingCandidate = { ...wh('b', []), holds: [{ productId: 'p', variantId: null, subVariantId: null, stock: 9 }] }
    expect(pickWarehouse(lines, [a, b], null, S()).warehouseId).toBe('b')
  })
  it('then on the nearest pincode', () => {
    const r = pickWarehouse([line('1', 'p')], [wh('a', ['p'], { pincode: '560001' }), wh('b', ['p'], { pincode: '110045' })], '110001', S())
    expect(r.warehouseId).toBe('b')
  })
  it('then on the default warehouse', () => {
    const r = pickWarehouse([line('1', 'p')], [wh('a', ['p']), wh('b', ['p'], { isDefault: true })], null, S())
    expect(r.warehouseId).toBe('b')
  })
  it('honours the tie-breaker order', () => {
    const cands = [wh('a', ['p'], { pincode: '110045' }), wh('b', ['p'], { pincode: '560001', isDefault: true })]
    expect(pickWarehouse([line('1', 'p')], cands, '110001', S({ tieBreakers: ['default', 'pincode'] })).warehouseId).toBe('b')
    expect(pickWarehouse([line('1', 'p')], cands, '110001', S({ tieBreakers: ['pincode', 'default'] })).warehouseId).toBe('a')
  })
})

describe('pickWarehouse fallbacks', () => {
  it('uses the default when nothing holds the lines and fallback is on', () => {
    const r = pickWarehouse([line('1', 'p')], [wh('a', ['q']), wh('d', [], { isDefault: true })], null, S())
    expect(r).toMatchObject({ warehouseId: 'd', lines: 0, total: 1 })
  })
  it('returns none when fallback is off', () => {
    expect(pickWarehouse([line('1', 'p')], [wh('d', [], { isDefault: true })], null, S({ fallbackToDefault: false })).warehouseId).toBeNull()
  })
  it('strategy default always picks the default', () => {
    const r = pickWarehouse([line('1', 'p')], [wh('a', ['p']), wh('d', [], { isDefault: true })], null, S({ strategy: 'default' }))
    expect(r.warehouseId).toBe('d')
  })
  it('strategy default without a default warehouse picks none', () => {
    expect(pickWarehouse([line('1', 'p')], [wh('a', ['p'])], null, S({ strategy: 'default' })).warehouseId).toBeNull()
  })
  it('an order with no physical lines routes nowhere', () => {
    expect(pickWarehouse([], [wh('a', ['p'])], null, S({ fallbackToDefault: false })).warehouseId).toBeNull()
  })
})
