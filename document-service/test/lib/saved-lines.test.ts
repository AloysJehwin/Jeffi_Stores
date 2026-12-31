import { describe, it, expect } from 'vitest'
import { matchLines, type SavedLine } from '../../src/lib/saved-lines'

// Written to a database: infra/shared/store-core/integration-tests/api-db/invoice-edit-keeps-lines.test.ts.

const saved = (id: string, product_id: string | null, more: Partial<SavedLine> = {}): SavedLine => ({
  id, product_id, variant_id: null, sub_variant_id: null, product_name: 'Drill', unit: 'pc', ...more,
})
const typed = (temp_id: string | null, product_id: string | null, more: Record<string, unknown> = {}) => ({
  temp_id, product_id, variant_id: null, sub_variant_id: null, product_name: 'Drill', buy_unit: 'pc', ...more,
})
const ids = (s: SavedLine[], t: ReturnType<typeof typed>[]) => matchLines(s, t).map(l => l?.id)

describe('matchLines', () => {
  it('goes by the id the form sends, two lines of one product included', () => {
    const two = [saved('a', 'p1'), saved('b', 'p1')]
    expect(ids(two, [typed('b', 'p1'), typed('a', 'p1')])).toEqual(['b', 'a'])
    // The first of them taken out.
    expect(ids(two, [typed('b', 'p1')])).toEqual(['b'])
    expect(ids(two, [typed('new', 'p1'), typed('a', 'p1')])).toEqual(['b', 'a'])
  })

  it('takes another option on a line for the same line, another product for a new one', () => {
    expect(ids([saved('a', 'p1', { variant_id: 'v1' })], [typed('a', 'p1', { variant_id: 'v2' })])).toEqual(['a'])
    expect(ids([saved('a', 'p1')], [typed('a', 'p2')])).toEqual([undefined])
    expect(ids([saved('a', 'p1')], [typed('a', null)])).toEqual([undefined])
  })

  it('without ids goes by product, option and unit, then without the unit', () => {
    const lines = [saved('box', 'p1', { unit: 'BOX' }), saved('pc', 'p1'), saved('blue', 'p1', { variant_id: 'v1' })]
    expect(ids(lines, [typed(null, 'p1'), typed(null, 'p1', { buy_unit: 'box' }), typed(null, 'p1', { variant_id: 'v2' })])).toEqual(['pc', 'box', undefined])
    expect(ids(lines, [typed(null, 'p1', { variant_id: 'v1', buy_unit: null })])).toEqual(['blue'])
  })

  it('knows a custom line by its id, renamed too, else by its name', () => {
    const lines = [saved('a', null, { product_name: 'Freight' }), saved('b', null, { product_name: 'Packing' })]
    expect(ids(lines, [typed('a', null, { product_name: 'Freight to Mysuru' })])).toEqual(['a'])
    expect(ids(lines, [typed(null, null, { product_name: 'Packing' }), typed(null, null, { product_name: 'Fitting' })])).toEqual(['b', undefined])
  })
})
