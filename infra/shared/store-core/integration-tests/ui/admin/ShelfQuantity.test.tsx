import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ShelfPlacement, isMeasured, shelfUnit, useShelfAmounts } from '@/components/admin/ShelfQuantity'

const box = shelfUnit({ unit_name: 'box', unit_label: 'Box of 10', unit_factor: 10, unit_dimension: 'count' })
const kg = shelfUnit({ unit_name: 'kg', unit_label: 'kg', unit_factor: 1, unit_dimension: 'weight' })

let amounts: ReturnType<typeof useShelfAmounts>
function Probe() {
  amounts = useShelfAmounts()
  return null
}

describe('shelfUnit', () => {
  it('is a piece when the line has no unit', () => {
    expect(shelfUnit({})).toEqual({ unit: 'pc', factor: 1, dimension: 'count' })
  })

  it('reads the default unit of a shelf row', () => {
    expect(box).toMatchObject({ unit: 'box', factor: 10, dimension: 'count', display_label: 'Box of 10' })
    expect(isMeasured(box)).toBe(false)
    expect(isMeasured(kg)).toBe(true)
  })
})

describe('useShelfAmounts', () => {
  it('says a quantity as the product page does', () => {
    render(<Probe />)
    expect(amounts.full(box, 240)).toBe('240 pieces = 24 boxes')
    expect(amounts.full(box, 5)).toBe('5 pieces (less than 1 box)')
    expect(amounts.full(box, 0)).toBe('0 pieces')
    expect(amounts.short(box, 25)).toBe('25 pieces')
    expect(amounts.full(kg, 2.5)).toMatch(/2\.5\s*kg/)
  })

  it('types pieces whole and a measure to three decimals', () => {
    render(<Probe />)
    expect(amounts.parse(box, '12')).toBe(12)
    expect(amounts.parse(box, '2.5')).toBeNaN()
    expect(amounts.parse(box, '')).toBeNaN()
    expect(amounts.parse(kg, '1.23456')).toBe(1.235)
    expect(amounts.step(box)).toBe(1)
    expect(amounts.step(kg)).toBe(0.001)
    expect(amounts.unitOf(box)).toBe('pieces')
    expect(amounts.unitOf(kg)).toBe('kg')
  })

  it('gives the packs beside a typed number only where there are packs', () => {
    render(<Probe />)
    expect(amounts.hint(box, 25)).toBe('= 2 boxes and 5 pieces')
    expect(amounts.hint(box, 0)).toBeNull()
    expect(amounts.hint(kg, 3)).toBeNull()
    expect(amounts.hint(shelfUnit({}), 7)).toBeNull()
  })
})

describe('ShelfPlacement', () => {
  it('shows what the shelves hold and what is not placed yet', () => {
    render(<ShelfPlacement unit={box} stock={40} shelved={30} />)
    expect(screen.getByText('On all shelves: 30 pieces of 40 pieces · 10 pieces not placed yet')).toBeInTheDocument()
  })

  it('says nothing more when everything is placed', () => {
    render(<ShelfPlacement unit={box} stock={40} shelved={40} />)
    expect(screen.getByText('On all shelves: 40 pieces of 40 pieces')).toBeInTheDocument()
  })

  it('warns when the shelves hold more than the stock', () => {
    render(<ShelfPlacement unit={kg} stock={1} shelved={1.5} />)
    expect(screen.getByText(/Shelves hold 0\.5\s*kg more than the stock/)).toBeInTheDocument()
  })
})
