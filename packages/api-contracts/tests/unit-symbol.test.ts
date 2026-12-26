import { describe, it, expect } from 'vitest'
import { isUnitSymbol, paperUnit, unitIn, unitSide, unitSymbol } from '../src/unit-symbol'

describe('unitSymbol', () => {
  it('writes area and volume codes as symbols', () => {
    expect(unitSymbol('m2')).toBe('m²')
    expect(unitSymbol('ft2')).toBe('ft²')
    expect(unitSymbol('cm3')).toBe('cm³')
    expect(unitSymbol('M2', 'area')).toBe('m²')
    expect(unitSymbol('m²')).toBe('m²')
  })

  it('leaves every other label as typed', () => {
    for (const l of ['Pack of 12', 'Box of 2', 'M2', 'M12', 'set', 'kg', 'L', 'Pack of 1²x']) expect(unitSymbol(l)).toBe(l)
    expect(unitSymbol('m2', 'count')).toBe('m2')
    expect(unitSymbol(null)).toBe('')
  })

  it('knows symbols and their sides', () => {
    expect(isUnitSymbol('ft2')).toBe(true)
    expect(isUnitSymbol('Pack of 12')).toBe(false)
    expect(unitSide('ft2', 'area')).toBe('ft')
    expect(unitSide('Sheet', 'area')).toBe('')
  })
})

describe('a unit on a paper', () => {
  const own: Record<string, string> = { pc: 'Stk.', box: 'Karton' }
  const german = Object.assign((k: string) => own[k]!, { has: (k: string) => k in own })

  it("is the shop's word in another language; symbols and the store's own words stay", () => {
    expect(['pcs', 'Boxes', 'kg', null].map(u => unitIn(u, german))).toEqual(['Stk.', 'Karton', 'kg', 'Stk.'])
    expect([unitIn('m2', german), unitIn('Pack of 12', german), unitIn('Stange', german)]).toEqual(['m²', 'Pack of 12', 'Stange'])
    expect([unitIn('pcs'), unitIn('pcs', null), unitIn(null)]).toEqual(['pcs', 'pcs', ''])
  })

  it('on an invoice and a packing slip keeps capitals in English and in India', () => {
    expect([paperUnit('kg', false), paperUnit(null, false), paperUnit(null, true), paperUnit('kg', true, german)]).toEqual(['KG', 'UNIT', 'NOS', 'KG'])
    expect([paperUnit('kg', false, german), paperUnit(null, false, german)]).toEqual(['kg', 'Stk.'])
  })
})
