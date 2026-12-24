import { describe, it, expect } from 'vitest'
import { isUnitSymbol, unitSide, unitSymbol } from '../src/unit-symbol'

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
