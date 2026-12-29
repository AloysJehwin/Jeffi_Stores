import { describe, it, expect } from 'vitest'
import {
  contentLabel,
  defaultPack,
  sellingUnitPrice,
  unitDefaultOrderSql,
  unitInForce,
  unitLevelInForce,
  unitLevelOf,
  unitScopeSql,
  unitsInForce,
} from '../src/selling-units'

const rows = [
  { unit: 'pc', factor: '1', is_base: true },
  { unit: 'box', factor: '10', is_base: false },
  { variant_id: 'v1', unit: 'pc', factor: '1', is_base: true },
  { variant_id: 'v1', unit: 'pack', factor: '50', is_base: false },
  { variant_id: 'v1', sub_variant_id: 's1', unit: 'pack', factor: '25', is_base: true },
]
const names = (r: { unit: string; factor?: string }[]) => r.map(u => `${u.unit}x${u.factor}`)

describe('unitsInForce', () => {
  it('a line without its own units uses the product set', () => {
    expect(names(unitsInForce(rows))).toEqual(['pcx1', 'boxx10'])
    expect(names(unitsInForce(rows, 'v2', 's9'))).toEqual(['pcx1', 'boxx10'])
  })
  it("a variant's own set replaces the product's as a whole", () => {
    expect(names(unitsInForce(rows, 'v1'))).toEqual(['pcx1', 'packx50'])
  })
  it("a sub-variant's own set replaces its variant's, reusing a unit name", () => {
    expect(names(unitsInForce(rows, 'v1', 's1'))).toEqual(['packx25'])
  })
  it('a sub-variant without units inherits its variant set', () => {
    expect(names(unitsInForce(rows, 'v1', 's2'))).toEqual(['pcx1', 'packx50'])
  })
  it('no units at all → empty', () => {
    expect(unitsInForce([], 'v1', 's1')).toEqual([])
    expect(unitLevelInForce([], 'v1')).toBeNull()
  })
  it('without a base row the smallest factor leads', () => {
    const set = unitsInForce([
      { unit: 'b', factor: 5 },
      { unit: 'a', factor: 5 },
      { unit: 'z', factor: 2 },
    ])
    expect(set.map(u => u.unit)).toEqual(['z', 'a', 'b'])
  })
})

describe('unitInForce', () => {
  it('finds a unit by name in the set in force only', () => {
    expect(unitInForce(rows, 'v1', null, 'PACK')?.factor).toBe('50')
    expect(unitInForce(rows, 'v1', null, 'box')).toBeNull()
    expect(unitInForce(rows, null, null, 'box')?.factor).toBe('10')
  })
  it('no name (or the generic "unit") → the default', () => {
    expect(unitInForce(rows, 'v1', 's1')?.unit).toBe('pack')
    expect(unitInForce(rows, 'v1', null, 'unit')?.unit).toBe('pc')
  })
})

describe('defaultPack', () => {
  it('is the default unit where that holds more than one, also beside a piece', () => {
    const boxes = [{ unit: 'case', factor: '100' }, { unit: 'box', factor: '10.000000' }]
    expect(defaultPack(boxes)?.unit).toBe('box')
    expect(defaultPack(rows, 'v1', 's1')?.unit).toBe('pack')
    expect(defaultPack([{ unit: 'sheet', factor: 2.5 }])?.unit).toBe('sheet')
    expect(defaultPack([{ unit: 'pc', factor: '1.000000' }, { unit: 'box', factor: '10', is_base: true }])?.unit).toBe('box')
  })
  it('is null where one piece is the default, or nothing is configured', () => {
    expect(defaultPack(rows)).toBeNull()
    expect(defaultPack(rows, 'v1')).toBeNull()
    expect(defaultPack([{ unit: 'box', factor: '10' }, { unit: 'pc', factor: '1.000000' }])).toBeNull()
    expect(defaultPack([])).toBeNull()
  })
})

describe('a unit that holds several', () => {
  const box = { unit: 'box', factor: '10.000000', dimension: 'count', display_label: 'Box' }

  it('names what it holds: the single unit of its set, else a piece or the measure', () => {
    expect(contentLabel([box, { unit: 'bolt', factor: '1', display_label: 'Bolt' }], box)).toBe('Bolt')
    expect(contentLabel([box, { unit: 'nos', factor: 1, display_label: null }], box)).toBe('nos')
    expect(contentLabel([box], box)).toBe('pc')
    const held = (dimension: string) => contentLabel([], { unit: 'sheet', factor: '2.88', dimension })
    expect(['length', 'area', 'volume', 'weight', 'custom'].map(held)).toEqual(['m', 'm²', 'L', 'kg', 'pc'])
  })
  it('a unit that holds one needs no such name', () => {
    expect(contentLabel([box], { unit: 'pc', factor: '1.000000', dimension: 'count' })).toBeNull()
    expect(contentLabel([], { unit: 'm', dimension: 'length' })).toBeNull()
    expect(contentLabel([], null)).toBeNull()
  })
  it('costs the price of one times what it holds', () => {
    expect(sellingUnitPrice(236, box.factor)).toBe(2360)
    expect(sellingUnitPrice(50, '2.88')).toBe(50 * 2.88)
    expect(sellingUnitPrice(236, null)).toBe(236)
    expect(sellingUnitPrice(236, 1)).toBe(236)
  })
})

describe('levels', () => {
  it('names the level of a row and the level in force', () => {
    expect(rows.map(unitLevelOf)).toEqual(['product', 'product', 'variant', 'variant', 'sub_variant'])
    expect(unitLevelInForce(rows, 'v1', 's1')).toBe('sub_variant')
    expect(unitLevelInForce(rows, 'v1', 's2')).toBe('variant')
    expect(unitLevelInForce(rows, 'v2')).toBe('product')
  })
})

describe('unitScopeSql', () => {
  it('checks the sub-variant, then the variant, then the product, as one set', () => {
    const sql = unitScopeSql('pu', '$1', 'ci.variant_id', 'ci.sub_variant_id')
    expect(sql).toContain('pu.product_id = ($1)::uuid')
    const sub = sql.indexOf('us_.sub_variant_id = (ci.sub_variant_id)::uuid')
    const variant = sql.indexOf('uv_.variant_id = (ci.variant_id)::uuid AND uv_.sub_variant_id IS NULL')
    const product = sql.indexOf('ELSE pu.sub_variant_id IS NULL AND pu.variant_id IS NULL')
    expect(sub).toBeGreaterThan(0)
    expect(variant).toBeGreaterThan(sub)
    expect(product).toBeGreaterThan(variant)
  })
  it('orders the default first the way unitsInForce does', () => {
    expect(unitDefaultOrderSql('x')).toBe('x.is_base DESC, x.factor ASC, x.unit COLLATE "C" ASC')
  })
})
