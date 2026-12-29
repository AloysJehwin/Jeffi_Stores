// A selling unit in words: the same on the product's page, in its variants' lines and in the units manager.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, renderHook, screen } from '@testing-library/react'
import SellingUnits from '@/components/admin/SellingUnits'
import { useUnitWords } from '@/hooks/useUnitWords'
import type { ProductUnitRow } from '@/lib/catalog/option-units'

let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})
const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
beforeEach(() => {
  region = undefined
})

// As Postgres sends them: numbers as text.
const unit = (over: Partial<ProductUnitRow> = {}): ProductUnitRow => ({
  id: over.unit ?? 'box', unit: 'box', factor: '10.000000', dimension: 'count', is_base: true, display_label: null, min_qty: '1.0000', max_qty: null, qty_step: '1.0000', rules: [], ...over,
})
const sized = (dimension: string, factor: number, dim_unit: string, ...[length, width, height]: number[]) => ({
  dimension, factor, conversion_meta: { custom_unit: true, dim_unit, length, width, height },
})
const words = () => renderHook(() => useUnitWords()).result.current
const text = (el: Element | null) => el?.textContent

describe('what a unit is and holds', () => {
  it.each([
    ['Box of 10 pieces', {}],
    ['Piece', { unit: 'pc', factor: 1 }],
    ['Loose bolt', { unit: 'loose bolt', factor: 1 }],
    ['Pair (2 pieces)', { unit: 'pair', factor: 2 }],
    ['Dozen (12 pieces)', { unit: 'dozen', factor: 12 }],
    ['Box of 1,200 pieces', { factor: 1200 }],
    // The merchant's own name, and what it says already isn't said twice.
    ['Carton of 10 pieces', { display_label: 'Carton' }],
    ['Box of 100', { display_label: 'Box of 100', factor: 100 }],
    ['Bit set x10', { display_label: 'Bit set x10' }],
    ['M10 bolts (10 pieces)', { display_label: 'M10 bolts' }],
    ['Box of 100 (50 pieces)', { display_label: 'Box of 100', factor: 50 }],
    ['Piece', { unit: 'pc', factor: 1, display_label: 'pcs' }],
    // Measured
    ['Per metre', { unit: 'm', factor: 1, dimension: 'length' }],
    ['Per litre', { unit: 'L', factor: 1, dimension: 'volume' }],
    ['Per kg', { unit: 'kg', factor: 1, dimension: 'weight' }],
    ['Per m²', { unit: 'm2', factor: 1, dimension: 'area' }],
    ['Running metre', { unit: 'm', factor: 1, dimension: 'length', display_label: 'Running metre' }],
    ['Cable (per metre)', { unit: 'm', factor: 1, dimension: 'length', display_label: 'Cable' }],
    ['Roll of 25 m', { unit: 'roll', ...sized('length', 25, 'm', 25) }],
    ['Roll 25m', { unit: 'roll', display_label: 'Roll 25m', ...sized('length', 25, 'm', 25) }],
    ['Roll of 100 ft (30.48 m)', { unit: 'roll', ...sized('length', 30.48, 'ft', 100) }],
    ['Bag of 25 kg', { unit: 'bag', ...sized('weight', 25, 'kg', 25) }],
    ['Sheet 1.2 × 2.4 m (2.88 m²)', { unit: 'sheet', ...sized('area', 2.88, 'm', 1.2, 2.4) }],
    ['Sheet 4 × 8 ft (2.97 m²)', { unit: 'sheet', ...sized('area', 2.972896, 'ft', 4, 8) }],
    ['Ply 4x8 (2.97 m²)', { unit: 'sheet', display_label: 'Ply 4x8', ...sized('area', 2.972896, 'ft', 4, 8) }],
    ['Crate 30 × 20 × 10 cm (6 L)', { unit: 'crate', ...sized('volume', 6, 'cm', 30, 20, 10) }],
    ['Coil of 50 m', { unit: 'coil', factor: 50, dimension: 'length' }],
  ] as [string, Partial<ProductUnitRow>][])('%s', (said, over) => {
    expect(words().name(unit(over))).toBe(said)
  })
})

describe('how many of it', () => {
  it('says least, most and steps in its own words, and nothing without a limit', () => {
    const w = words()
    expect(w.limits(unit())).toEqual([])
    expect(w.limits(unit({ min_qty: '2.0000', max_qty: 50 }))).toEqual(['At least 2 boxes', 'At most 50 boxes'])
    expect(w.limits(unit({ unit: 'm', factor: 1, dimension: 'length', min_qty: 1, qty_step: 0.5 }))).toEqual(['At least 1 m', 'In steps of 0.5 m'])
    expect(w.limits(unit({ unit: 'm', factor: 1, dimension: 'length', min_qty: 0.25, qty_step: 0.25 }))).toEqual(['In steps of 0.25 m'])
    expect(w.limits(unit({ unit: 'Jumbo', min_qty: 3 }))).toEqual(['At least 3 × Jumbo'])
  })

  it('puts the stock beside it: pieces for counted units, the unit itself for measured ones', () => {
    const w = words()
    expect(w.stock(unit(), 240)).toBe('240 pieces = 24 boxes')
    expect(w.stock(unit(), 11)).toBe('11 pieces = 1 box and 1 piece')
    expect(w.stock(unit(), 4)).toBe('4 pieces (less than 1 box)')
    expect(w.stock(unit({ unit: 'roll', ...sized('length', 25, 'm', 25) }), 40)).toBe('40 rolls')
    expect(w.stock(unit({ unit: 'pc', factor: 1 }), 240)).toBeNull()
    for (const none of [0, NaN]) expect(w.stock(unit(), none)).toBeNull()
    expect(w.packs(unit(), 240)).toBe('= 24 boxes')
    expect(w.packs(unit({ unit: 'roll', ...sized('length', 25, 'm', 25) }), 40)).toBeNull()
  })
})

describe('SellingUnits', () => {
  const pc = unit({ unit: 'pc', factor: '1.000000', is_base: false })

  it('one unit: its name, and what it and one piece of it cost', () => {
    const { container } = render(<SellingUnits units={[unit()]} price="23.60" stock={240} />)
    expect(screen.getByText('Box of 10 pieces')).toBeInTheDocument()
    expect(container).toHaveTextContent('₹236.00 per box · ₹23.60 per piece')
    expect(screen.getByText('In stock: 240 pieces = 24 boxes')).toBeInTheDocument()
    expect(screen.queryByText('Default in the shop')).toBeNull()
  })

  it('several: the default first and named as the shop\'s, the one for purchase orders too', () => {
    const { container } = render(<SellingUnits units={[unit(), pc, unit({ unit: 'carton', factor: 100, is_base: false, is_purchase_default: true })]} price={23.6} />)
    const lines = [...container.querySelectorAll('li')].map(text)
    expect(lines).toEqual([
      'Box of 10 piecesDefault in the shop₹236.00 per box · ₹23.60 per piece',
      'Piece₹23.60 per piece',
      'Carton of 100 piecesDefault on purchase orders₹2,360.00 per carton',
    ])
  })

  it('a price that is the lowest of several, none at all, and a measured unit', () => {
    const { container, rerender } = render(<SellingUnits units={[unit()]} price={23.6} from />)
    expect(container).toHaveTextContent('From ₹236.00 per box · ₹23.60 per piece')
    for (const none of [null, '', 0, 'abc']) {
      rerender(<SellingUnits units={[unit()]} price={none} />)
      expect(container).not.toHaveTextContent('₹')
    }
    rerender(<SellingUnits units={[unit({ unit: 'sheet', ...sized('area', 2.88, 'm', 1.2, 2.4) })]} price={100} />)
    expect(container).toHaveTextContent('₹288.00 per sheet · ₹100.00 per m²')
    rerender(<SellingUnits units={[unit({ unit: 'm', factor: 1, dimension: 'length' })]} price={100} />)
    expect(container).toHaveTextContent('Per metre₹100.00 per metre')
  })

  const rules = [
    { rule_type: 'tiered_price', config: { tiers: [{ min_qty: 20, price: 180 }, { min_qty: 5, price: 190 }] }, is_active: true },
    { rule_type: 'bonus_qty', config: { buy: 10, get_extra: 1 }, is_active: true },
    { rule_type: 'tiered_price', config: { tiers: [{ min_qty: 50, price: 1 }] }, is_active: false },
  ]
  it('says the rules switched on, and that no order uses them yet', () => {
    const { container } = render(<SellingUnits units={[unit({ rules })]} price={23.6} />)
    expect([...container.querySelectorAll('li p')].map(text)).toEqual([
      'Box of 10 pieces', 'From 5 boxes: ₹190.00 per box, before GST', 'From 20 boxes: ₹180.00 per box, before GST', 'Buy 10 boxes, get 1 more free',
      '₹236.00 per box · ₹23.60 per piece',
    ])
    expect(screen.getByText('Not used in orders yet')).toBeInTheDocument()
  })

  it('abroad: the store\'s currency and no word of GST', () => {
    region = GERMANY
    const { container } = render(<SellingUnits units={[unit({ rules })]} price={2.5} />)
    expect(container).toHaveTextContent('€25.00 per box · €2.50 per piece')
    expect(container).toHaveTextContent('From 5 boxes: €190.00 per box')
    expect(container).not.toHaveTextContent(/GST|₹/)
  })

  it("in a variant's line: the name, the pack's price, limits, the others and where they come from", () => {
    const { container } = render(<SellingUnits compact units={[unit({ min_qty: 2 }), { ...pc, max_qty: 9 }]} price={23.6} note="inherited from product" />)
    expect([...container.querySelectorAll('p')].map(text)).toEqual(['Box of 10 pieces', '₹236.00 per box · At least 2 boxes', 'Piece · ₹23.60 per piece · At most 9 pieces', 'inherited from product'])
  })

  it('a piece in a variant\'s line needs no price: its column has it', () => {
    const { container } = render(<SellingUnits compact units={[{ ...pc, is_base: true }]} price={23.6} />)
    expect(container.textContent).toBe('Piece')
  })

  it('says when there is none', () => {
    render(<SellingUnits units={[]} price={10} />)
    expect(screen.getByText('No selling unit configured.')).toBeInTheDocument()
  })
})
