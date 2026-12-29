import { describe, expect, it } from 'vitest'
import { byThePiece, optionUnits, pricesDiffer, productUnits, unitSetKey, type ProductUnitRow } from '@/lib/catalog/option-units'

const row = (over: Partial<ProductUnitRow> = {}): ProductUnitRow => ({
  variant_id: null, sub_variant_id: null, unit: 'box', factor: '10.000000', dimension: 'count', is_base: true, min_qty: '1.0000', max_qty: null, qty_step: '1.0000', rules: [], ...over,
})
const names = (l: { units: ProductUnitRow[] }) => l.units.map(u => u.unit)

describe('which units each variant sells in', () => {
  it('a product without variants: its own set, default first', () => {
    const r = optionUnits([row({ unit: 'pc', factor: 1, is_base: false }), row()])
    expect(r).toMatchObject({ shared: true, variants: [] })
    expect(names(r)).toEqual(['box', 'pc'])
  })

  it('all the same because every line inherits', () => {
    const r = optionUnits([row()], [{ id: 'a' }, { id: 'b', subs: [{ id: 'b1' }, { id: 'b2' }] }])
    expect(r.shared).toBe(true)
    expect(names(r)).toEqual(['box'])
    expect(r.variants.map(v => [v.variantId, v.from, v.same])).toEqual([['a', 'product', true], ['b', 'product', true]])
    expect(r.variants[1].subs.map(s => [s.subVariantId, s.from])).toEqual([['b1', 'product'], ['b2', 'product']])
  })

  it('all the same though typed twice: numbers and empty fields are read, not compared as text', () => {
    const own = row({ variant_id: 'b', unit: 'Box ', factor: 10, min_qty: 1, qty_step: null, display_label: '', rules: null })
    const r = optionUnits([row(), own], [{ id: 'a' }, { id: 'b' }])
    expect(r.shared).toBe(true)
    expect(r.variants.map(v => v.from)).toEqual(['product', 'own'])
  })

  it("the lines' own set is the shared one, not the product's that no line uses", () => {
    const r = optionUnits([row({ unit: 'pc', factor: 1 }), row({ variant_id: 'a' }), row({ variant_id: 'b' })], [{ id: 'a' }, { id: 'b' }])
    expect(r.shared).toBe(true)
    expect(names(r)).toEqual(['box'])
  })

  it('different: one variant has its own, the others keep the product\'s', () => {
    const r = optionUnits([row(), row({ variant_id: 'b', factor: 25 })], [{ id: 'a' }, { id: 'b' }])
    expect(r.shared).toBe(false)
    expect(names(r)).toEqual(['box'])
    expect(r.variants.map(v => [v.from, Number(v.units[0].factor)])).toEqual([['product', 10], ['own', 25]])
  })

  it('mixed levels: a sub-variant with its own set speaks for itself, its neighbours take the variant\'s', () => {
    const rows = [row(), row({ variant_id: 'a', unit: 'pack', factor: 5 }), row({ variant_id: 'a', sub_variant_id: 'a2', unit: 'roll', factor: 1 })]
    const r = optionUnits(rows, [{ id: 'a', subs: [{ id: 'a1' }, { id: 'a2' }] }, { id: 'b', subs: [{ id: 'b1' }] }])
    expect(r.shared).toBe(false)
    expect(r.variants[0]).toMatchObject({ same: false, from: 'own' })
    expect(r.variants[0].subs.map(s => [s.from, names(s)])).toEqual([['variant', ['pack']], ['own', ['roll']]])
    expect(r.variants[1]).toMatchObject({ same: true, from: 'product' })
  })

  it("a variant says the set its sub-variants typed alike, and its own that none of them uses is not asked", () => {
    const sub = (id: string) => row({ variant_id: 'a', sub_variant_id: id, unit: 'roll', factor: 1 })
    const r = optionUnits([row(), row({ variant_id: 'a', unit: 'pack', factor: 5 }), sub('a1'), sub('a2')], [{ id: 'a', subs: [{ id: 'a1' }, { id: 'a2' }] }])
    expect(r.shared).toBe(true)
    expect(names(r)).toEqual(['roll'])
    expect(r.variants[0]).toMatchObject({ same: true, from: 'own' })
  })

  it('no units at all: all the same, nothing to say', () => {
    expect(optionUnits([], [{ id: 'a', subs: [{ id: 'a1' }] }, { id: 'b' }])).toMatchObject({ shared: true, units: [], variants: [{ from: null }, { from: null }] })
    expect(optionUnits([])).toEqual({ shared: true, units: [], variants: [] })
  })

  it('units on one variant only: the others have none, so they differ', () => {
    const r = optionUnits([row({ variant_id: 'a' })], [{ id: 'a' }, { id: 'b' }])
    expect(r).toMatchObject({ shared: false, units: [] })
  })
})

describe('when two sets say the same', () => {
  const key = (over: Partial<ProductUnitRow>) => unitSetKey([row(over)])
  const tier = { rule_type: 'tiered_price', config: { tiers: [{ min_qty: 10, price: 90 }] } }
  const sheet = (width: number) => ({ dimension: 'area', factor: 2.88, conversion_meta: { custom_unit: true, dim_unit: 'm', length: 1.2, width } })

  it.each([
    ['unit', { unit: 'pack' }], ['content', { factor: 12 }], ['kind of measure', { dimension: 'length' }], ['name shown', { display_label: 'Carton' }],
    ['least', { min_qty: 2 }], ['most', { max_qty: 50 }], ['step', { qty_step: 5 }], ['purchase default', { is_purchase_default: true }], ['price', { price_override: 99 }],
    ['rule', { rules: [tier] }],
  ] as [string, Partial<ProductUnitRow>][])('not when the %s differs', (_, over) => {
    expect(key(over)).not.toBe(key({}))
  })

  it('not when the measurements differ, and not when another unit is the default', () => {
    expect(key(sheet(2.4))).not.toBe(key(sheet(2)))
    const [box, pc] = [row(), row({ unit: 'pc', factor: 1, is_base: false })]
    expect(optionUnits([box, pc, { ...box, variant_id: 'a', is_base: false }, { ...pc, variant_id: 'a', is_base: true }], [{ id: 'a' }, { id: 'b' }]).shared).toBe(false)
  })

  it('a rule switched off counts for nothing, and their order neither', () => {
    const bonus = { rule_type: 'bonus_qty', config: { buy: 10, get_extra: 1 } }
    expect(key({ rules: [{ ...tier, is_active: false }] })).toBe(key({}))
    expect(key({ rules: [tier, bonus] })).toBe(key({ rules: [bonus, { ...tier, is_active: true }] }))
  })
})

describe('what a short view needs of it', () => {
  it('sold by the piece: one plain piece, however it is spelled, or no unit at all', () => {
    const pc = row({ unit: 'pc', factor: '1.000000' })
    for (const units of [[], [pc], [row({ unit: 'Nos', factor: 1, display_label: 'pcs' })], [{ ...pc, is_purchase_default: true, price_override: '5' }]]) expect(byThePiece(units)).toBe(true)
    for (const units of [
      [row()], [pc, row()], [{ ...pc, display_label: 'Loose bolt' }], [{ ...pc, min_qty: 5 }], [{ ...pc, max_qty: 5 }], [{ ...pc, unit: 'pair' }],
      [row({ unit: 'm', factor: 1, dimension: 'length' })], [{ ...pc, rules: [{ rule_type: 'bonus_qty', config: { buy: 2, get_extra: 1 } }] }],
    ])
      expect(byThePiece(units)).toBe(false)
  })

  it('a price for several lines is a lowest one only when they differ', () => {
    expect(pricesDiffer([{ price: '5.00' }, { price: 5 }])).toBe(false)
    expect(pricesDiffer([{ price: '5.00' }, { price: null }])).toBe(true)
    expect(pricesDiffer([])).toBe(false)
  })

  it('a digital product has none, whatever its rows say', () => {
    expect(productUnits({ is_digital: true, product_units: [row()] })).toBeNull()
    expect(productUnits({})).toBeNull()
    expect(productUnits({ product_units: [row()] }, [{ id: 'a' }])).toMatchObject({ shared: true, variants: [{ variantId: 'a' }] })
  })
})
