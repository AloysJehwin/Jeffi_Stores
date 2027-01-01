import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/catalog/product-media', () => ({ syncLegacyImagesToMedia: vi.fn() }))
vi.mock('@/lib/orders/placement', () => ({ stockFollowsInventory: vi.fn(async () => false) }))

import core from '../../../../../infra/shared/i18n/messages/en/admin.core.json'
import { OpValueError } from '@admin/app/api/(admin)/admin/controls/bulk-ops'
import {
  applyProductOp,
  checkProductOp,
  deriveFromMrpEx,
  isProductOp,
  productChangedCount,
  restoreProductUnit,
} from '@admin/app/api/(admin)/admin/controls/product-ops'
import { syncLegacyImagesToMedia } from '@/lib/catalog/product-media'

const msg = core.api.controls

// Answers each query with the rows of the first rule whose pattern matches the SQL.
function fakeDb(rules: [RegExp, any[]][] = []) {
  const query = vi.fn(async (sql: string, _params?: any) => ({ rows: rules.find(([re]) => re.test(sql))?.[1] ?? [] }))
  const writes = (re: RegExp) => query.mock.calls.filter(([sql]) => re.test(sql))
  return { query, writes }
}

const refused = async (p: Promise<unknown>, text: string | RegExp) => {
  const e = await p.then(() => null, x => x)
  expect(e).toBeInstanceOf(OpValueError)
  if (typeof text === 'string') expect(e.message).toBe(text)
  else expect(e.message).toMatch(text)
}

beforeEach(() => vi.clearAllMocks())

describe('product operations', () => {
  it('knows its operations; images and unknown ones are not among them', () => {
    for (const op of ['inflate_price', 'set_discount', 'set_mrp_ex_gst', 'set_active', 'set_selling_unit', 'set_moq', 'set_package']) expect(isProductOp(op)).toBe(true)
    expect(isProductOp('set_images')).toBe(false)
    expect(isProductOp('nope')).toBe(false)
  })

  it('derives the four prices from the ex-GST MRP', () => {
    expect(deriveFromMrpEx(100, 10, 18)).toEqual({ mrp_ex_gst: 100, mrp: 118, price_ex_gst: 90, base_price: 106.2 })
  })
})

describe('checkProductOp', () => {
  const db = fakeDb()

  it('refuses a bad price change before the job starts', async () => {
    await refused(checkProductOp(db, 'inflate_price', '0', ['p1']), msg.percentagePositive)
    await refused(checkProductOp(db, 'set_discount', '150', ['p1']), msg.discountRange)
    await refused(checkProductOp(db, 'set_discount', '-5', ['p1']), msg.discountRange)
    await refused(checkProductOp(db, 'set_mrp_ex_gst', '0', ['p1']), msg.mrpPositive)
    await expect(checkProductOp(db, 'set_discount', '15', ['p1'])).resolves.toBeUndefined()
  })

  it('refuses negative days and months', async () => {
    await refused(checkProductOp(db, 'set_handling_days', '-1', ['p1']), msg.handlingDaysMin)
    await refused(checkProductOp(db, 'set_warranty_months', '-1', ['p1']), msg.warrantyMonthsMin)
    await expect(checkProductOp(db, 'set_warranty_months', '12', ['p1'])).resolves.toBeUndefined()
  })

  it('checks the selling unit, a pack called "unit" included', async () => {
    await refused(checkProductOp(db, 'set_selling_unit', 'invalid', ['p1']), msg.unitConfigRequired)
    await refused(checkProductOp(db, 'set_selling_unit', { factor: 1 }, ['p1']), msg.unitNameRequired)
    await refused(checkProductOp(db, 'set_selling_unit', { unit: 'pcs', factor: 0 }, ['p1']), msg.factorPositive)
    await refused(checkProductOp(db, 'set_selling_unit', { unit: 'unit', factor: 10 }, ['p1']), /single piece/)
    await expect(checkProductOp(db, 'set_selling_unit', { unit: 'box', factor: 12, max_qty: null }, ['p1'])).resolves.toBeUndefined()
  })

  it('passes the field operations to their own value rules', async () => {
    await refused(checkProductOp(db, 'set_moq', '0', ['p1']), msg.bulk.invalidValue)
    await expect(checkProductOp(db, 'set_moq', '', ['p1'])).resolves.toBeUndefined()
    await refused(checkProductOp(db, 'set_warranty_type', 'lifetime', ['p1']), msg.bulk.invalidValue)
    await refused(checkProductOp(db, 'set_launch_date', '2026-13-40', ['p1']), msg.bulk.invalidValue)
  })

  it('refuses a stock change for a selection of digital products only', async () => {
    await refused(checkProductOp(fakeDb([[/is_digital/, []]]), 'set_stock_status', { products: 'In Stock' }, ['p1']), msg.bulk.onlyDigital)
    await expect(checkProductOp(fakeDb([[/is_digital/, [{ id: 'p1' }]]]), 'set_stock_status', { products: 'In Stock' }, ['p1'])).resolves.toBeUndefined()
  })

  it('refuses a category that does not exist', async () => {
    await refused(checkProductOp(fakeDb(), 'set_category', '6f1c2d3e-4b5a-4c6d-8e7f-001122334455', ['p1']), msg.bulk.categoryNotFound)
  })

  it('names an unknown operation', async () => {
    await refused(checkProductOp(db, 'unknown_op', '1', ['p1']), /Unknown operation/)
  })
})

describe('applyProductOp', () => {
  it('inflate_price: snapshots and reprices products, variants and sub-variants', async () => {
    const db = fakeDb([
      [/^SELECT id, name, mrp_ex_gst, mrp/, [{ id: 'p1', name: 'Bolt', mrp_ex_gst: '100', mrp: '118', price_ex_gst: '90', base_price: '106.2', discount_pct: '10' }]],
      [/^SELECT pv\.id, pv\.mrp_ex_gst, pv\.mrp/, [{ id: 'v1', mrp_ex_gst: '90' }]],
      [/^SELECT psv\.id, psv\.mrp_ex_gst, psv\.mrp/, [{ id: 'sv1', mrp_ex_gst: '80' }]],
      [/^SELECT id, mrp_ex_gst, price_ex_gst, discount_pct, gst_percentage FROM products/, [{ id: 'p1', mrp_ex_gst: '100', discount_pct: '10', gst_percentage: '18' }]],
      [/^SELECT pv\.id, pv\.mrp_ex_gst, pv\.price_ex_gst/, [{ id: 'v1', mrp_ex_gst: '90', discount_pct: '10', gst_percentage: '18' }]],
      [/^SELECT psv\.id, psv\.mrp_ex_gst, psv\.price_ex_gst/, [{ id: 'sv1', mrp_ex_gst: '80', discount_pct: '10', gst_percentage: '18' }]],
    ])
    const r = await applyProductOp(db, 'inflate_price', '10', ['p1'], { inheritToVariants: true })
    expect(r.updated).toBe(1)
    expect(r.snapshot.products?.[0]).toMatchObject({ id: 'p1', before: { mrp_ex_gst: '100', base_price: '106.2' } })
    expect(r.snapshot.variants).toHaveLength(1)
    expect(r.snapshot.subs).toHaveLength(1)
    const [, params] = db.writes(/^UPDATE products SET mrp_ex_gst/)[0]
    expect(params).toEqual([110, 129.8, 99, 116.82, 'p1'])
    expect(db.writes(/^UPDATE product_variants SET mrp_ex_gst/)[0][1]).toEqual([99, 116.82, 89.1, 105.14, 'v1'])
    expect(db.writes(/^UPDATE product_sub_variants SET mrp_ex_gst/)).toHaveLength(1)
  })

  it("inflate_price: a size and a sub-size keep what they really sell at, whatever the product's or the stored discount says", async () => {
    const db = fakeDb([
      [/^SELECT pv\.id, pv\.mrp_ex_gst, pv\.price_ex_gst/, [
        { id: 'own', mrp_ex_gst: '200', price_ex_gst: '130', discount_pct: '35', product_discount_pct: '0', gst_percentage: '18' },
        { id: 'full', mrp_ex_gst: '200', price_ex_gst: '200', discount_pct: '35', product_discount_pct: '10', gst_percentage: '18' },
      ]],
      [/^SELECT psv\.id, psv\.mrp_ex_gst, psv\.price_ex_gst/, [{ id: 'sub', mrp_ex_gst: '50', price_ex_gst: '40', discount_pct: '0', product_discount_pct: '0', gst_percentage: '5' }]],
    ])
    await applyProductOp(db, 'inflate_price', '20', ['p1'], { inheritToVariants: true })
    expect(db.writes(/^UPDATE product_variants SET mrp_ex_gst/).map(([, p]) => p)).toEqual([
      [240, 283.2, 156, 184.08, 'own'],
      [240, 283.2, 240, 283.2, 'full'],
    ])
    expect(db.writes(/^UPDATE product_sub_variants SET mrp_ex_gst/)[0][1]).toEqual([60, 63, 48, 50.4, 'sub'])
  })

  it('inflate_price: leaves a product without an ex-GST MRP alone', async () => {
    const db = fakeDb([[/^SELECT id, mrp_ex_gst, price_ex_gst, discount_pct, gst_percentage FROM products/, [{ id: 'p1', mrp_ex_gst: '0', discount_pct: '0', gst_percentage: '18' }]]])
    const r = await applyProductOp(db, 'inflate_price', '5', ['p1'], { inheritToVariants: true })
    expect(r.updated).toBe(0)
    expect(db.writes(/^UPDATE/)).toHaveLength(0)
  })

  it('set_discount: writes the discount with the prices', async () => {
    const db = fakeDb([[/^SELECT id, mrp_ex_gst, price_ex_gst, discount_pct, gst_percentage FROM products/, [{ id: 'p1', mrp_ex_gst: '100', discount_pct: '0', gst_percentage: '18' }]]])
    await applyProductOp(db, 'set_discount', '15', ['p1'], { inheritToVariants: true })
    const [sql, params] = db.writes(/^UPDATE products SET/)[0]
    expect(sql).toContain('discount_pct=$6')
    expect(params).toEqual([100, 118, 85, 100.3, 'p1', 15])
  })

  it('set_mrp_ex_gst: products only, nothing read from variants', async () => {
    const db = fakeDb([[/^SELECT id, discount_pct, gst_percentage FROM products/, [{ id: 'p1', discount_pct: '10', gst_percentage: '18' }]]])
    const r = await applyProductOp(db, 'set_mrp_ex_gst', '200', ['p1'], { inheritToVariants: true })
    expect(r.updated).toBe(1)
    expect(r.snapshot.variants).toEqual([])
    expect(db.query.mock.calls.some(([sql]) => /product_variants/.test(sql))).toBe(false)
    expect(db.writes(/^UPDATE products SET mrp_ex_gst/)[0][1]).toEqual([200, 236, 180, 212.4, 'p1'])
  })

  it.each<[string, string, unknown]>([
    ['set_tax_class', 'gst_18', 'gst_18'],
    ['set_condition', 'new', 'new'],
    ['set_grade', '', null],
    ['set_featured', 'true', true],
    ['set_searchable', 'false', false],
    ['set_handling_days', '2', 2],
  ])('%s: one column, snapshot first', async (op, value, stored) => {
    const db = fakeDb([[/^SELECT id, name/, [{ id: 'p1', name: 'P' }]]])
    const r = await applyProductOp(db, op, value, ['p1'], { inheritToVariants: true })
    expect(r.snapshot.products).toHaveLength(1)
    const [sql, params] = db.writes(/^UPDATE products SET/)[0]
    expect(sql).not.toContain('off_with')
    expect(params).toEqual([stored, ['p1']])
  })

  it('set_active: clears the on-sale mark and keeps it in the snapshot', async () => {
    const db = fakeDb([[/^SELECT id, name, is_active, off_with/, [{ id: 'p1', name: 'P', is_active: false, off_with: 'c1' }]]])
    const r = await applyProductOp(db, 'set_active', 'true', ['p1'], { inheritToVariants: true })
    expect(r.snapshot.products?.[0].before).toEqual({ is_active: false, off_with: 'c1' })
    expect(db.writes(/^UPDATE products SET/)[0][0]).toContain('is_active=$1, off_with=NULL')
  })

  it('set_selling_unit: base unit on each product and on variants with their own units', async () => {
    const db = fakeDb([
      [/FROM products p\s+LEFT JOIN product_units/, [{ id: 'p1', name: 'P', unit: null }]],
      [/AS variant_id/, [{ variant_id: 'v1', product_id: 'p1', variant_unit: 'pcs', unit: null }]],
      [/^SELECT pv\.id, pv\.product_id FROM product_variants/, [{ id: 'v1', product_id: 'p1' }]],
    ])
    const r = await applyProductOp(db, 'set_selling_unit', { unit: 'box', factor: 12, display_label: 'Box', max_qty: null }, ['p1'], { inheritToVariants: true })
    expect(r.updated).toBe(1)
    expect(r.snapshot.variantUnits).toEqual([{ variant_id: 'v1', product_id: 'p1', before: { variant_unit: 'pcs' }, after: { unit: null, variant_unit: 'pcs' } }])
    expect(db.writes(/^INSERT INTO product_units \(product_id, unit/)[0][1]).toEqual(['p1', 'box', 12, 'count', 'Box', 1, null, 1])
    expect(db.writes(/^UPDATE product_units SET is_base = false/)).toHaveLength(1)
    expect(db.writes(/^INSERT INTO product_units \(product_id, variant_id/)).toHaveLength(1)
    expect(db.writes(/^UPDATE product_variants SET unit/)[0][1]).toEqual(['box', ['p1']])
  })

  it('set_selling_unit: keeps the unit row it made, the option row it took over, and what each holds after', async () => {
    let written = false
    const query = vi.fn(async (sql: string, p: any[] = []) => {
      if (/^UPDATE product_variants SET unit/.test(sql)) written = true
      if (/FROM products p\s+LEFT JOIN product_units/.test(sql)) return { rows: [{ id: 'p1', name: 'P', unit: written ? 'box' : 'pcs', factor: written ? '12.0000' : '1.0000' }] }
      if (/AS variant_id/.test(sql))
        return { rows: ['v1', 'v2'].map(v => ({ variant_id: v, product_id: 'p1', variant_unit: written ? 'box' : 'pc', unit: written ? 'box' : 'pc' })) }
      if (/^SELECT pv\.id, pv\.product_id FROM product_variants/.test(sql)) return { rows: [{ id: 'v1', product_id: 'p1' }, { id: 'v2', product_id: 'p1' }] }
      if (/^SELECT is_base/.test(sql)) return { rows: p[0] === 'v2' ? [{ is_base: false, unit: 'box', factor: '10.0000' }] : [] }
      if (/RETURNING id$/.test(sql)) return { rows: [{ id: `row-${p[1]}` }] }
      return { rows: [] }
    })
    const r = await applyProductOp({ query }, 'set_selling_unit', { unit: 'box', factor: 12 }, ['p1'], { inheritToVariants: true })
    const pc = { unit: 'pc', variant_unit: 'pc' }
    const box = { unit: 'box', variant_unit: 'box' }
    expect(r.snapshot.variantUnits).toEqual([
      { variant_id: 'v1', product_id: 'p1', before: pc, after: box, made: 'row-v1' },
      { variant_id: 'v2', product_id: 'p1', before: pc, after: box, was: { unit: 'box', factor: '10.0000' } },
    ])
    expect(r.snapshot.products).toEqual([{ id: 'p1', name: 'P', before: { unit: 'pcs', factor: '1.0000' }, after: { unit: 'box', factor: '12.0000' } }])
  })

  it('set_selling_unit: the base unit upsert names the whole one-base index, in the change and in its rollback', async () => {
    const db = fakeDb([[/FROM products p\s+LEFT JOIN product_units/, [{ id: 'p1', name: 'P', unit: null }]]])
    await applyProductOp(db, 'set_selling_unit', { unit: 'box', factor: 12 }, ['p1'], { inheritToVariants: false })
    await restoreProductUnit(db, 'set_selling_unit', { kind: 'products', row: { id: 'p1', before: { unit: 'pcs', factor: 1, dimension: 'count' } } })
    const upserts = db.writes(/ON CONFLICT \(product_id\)/)
    expect(upserts).toHaveLength(2)
    for (const [sql] of upserts) expect(sql).toMatch(/WHERE is_base = true AND variant_id IS NULL AND sub_variant_id IS NULL\s+DO UPDATE/)
  })

  it('keeps what each row holds once the change is written, for the rollback check', async () => {
    const before = { mrp_ex_gst: '100.00', mrp: '118.00', price_ex_gst: '100.00', base_price: '118.00', discount_pct: '0' }
    const after = { mrp_ex_gst: '110.00', mrp: '129.80', price_ex_gst: '110.00', base_price: '129.80', discount_pct: '0' }
    const db = fakeDb([
      [/^SELECT id, name, mrp_ex_gst/, [{ id: 'p1', name: 'P', ...before }]],
      [/^SELECT t\.id, t\.mrp_ex_gst, t\.mrp, t\.price_ex_gst, t\.base_price, t\.discount_pct FROM products t/, [{ id: 'p1', ...after }]],
    ])
    const r = await applyProductOp(db, 'set_mrp_ex_gst', '110', ['p1'], { inheritToVariants: false })
    expect(r.snapshot.products).toEqual([{ id: 'p1', name: 'P', before, after }])
    const simple = fakeDb([
      [/^SELECT id, name, is_featured FROM products/, [{ id: 'p1', name: 'P', is_featured: false }]],
      [/^SELECT t\.id, t\.is_featured FROM products t/, [{ id: 'p1', is_featured: true }]],
    ])
    const s = await applyProductOp(simple, 'set_featured', 'true', ['p1'], { inheritToVariants: false })
    expect(s.snapshot.products).toEqual([{ id: 'p1', name: 'P', before: { is_featured: false }, after: { is_featured: true } }])
  })

  it('set_selling_unit: leaves variants alone when they are not to inherit', async () => {
    const db = fakeDb([[/FROM products p/, [{ id: 'p1', name: 'P' }]]])
    const r = await applyProductOp(db, 'set_selling_unit', { unit: 'pcs', factor: 1 }, ['p1'], { inheritToVariants: false })
    expect(r.snapshot.variantUnits).toEqual([])
    expect(db.query.mock.calls.some(([sql]) => /product_variants/.test(sql))).toBe(false)
  })

  it('refuses an unknown operation', async () => {
    await refused(applyProductOp(fakeDb(), 'unknown_op', '1', ['p1'], { inheritToVariants: true }), /Unknown operation/)
  })
})

describe('restoreProductUnit', () => {
  it('writes snapshotted columns back to their own table', async () => {
    const db = fakeDb()
    expect(await restoreProductUnit(db, 'inflate_price', { kind: 'variants', row: { id: 'v1', before: { mrp: 10, price: 9 } } })).toBe('restored')
    expect(db.query.mock.calls[0]).toEqual(['UPDATE product_variants SET mrp = $2, price = $3, updated_at = NOW() WHERE id = $1', ['v1', 10, 9]])
    expect(await restoreProductUnit(db, 'force_stock_sync', { kind: 'products', row: { id: 'p1', before: { inventory_sync: false } } })).toBe('restored')
  })

  it('leaves a row that was changed since the change as it is', async () => {
    const db = fakeDb([[/AS at_after/, [{ at_after: false, at_before: false }]]])
    const row = { id: 'p1', name: 'P', before: { is_featured: false }, after: { is_featured: true } }
    expect(await restoreProductUnit(db, 'set_featured', { kind: 'products', row })).toBe('changed')
    expect(db.writes(/^UPDATE/)).toHaveLength(0)
  })

  it('refuses what it cannot restore', async () => {
    const db = fakeDb()
    expect(await restoreProductUnit(db, 'nope', { kind: 'products', row: { id: 'p1', before: { x: 1 } } })).toBe(false)
    expect(await restoreProductUnit(db, 'set_active', { kind: 'categories', row: { id: 'c1', before: { is_active: true } } })).toBe(false)
    expect(await restoreProductUnit(db, 'set_images', { kind: 'products', row: { id: 'p1', before: {} } })).toBe(false)
    expect(await restoreProductUnit(db, 'set_selling_unit', { kind: 'subs', row: { id: 's1', before: {} } })).toBe(false)
    expect(db.query).not.toHaveBeenCalled()
  })

  const OLD = { id: 'img1', product_id: 'p1', image_url: 'u', display_order: 0, is_primary: true }
  const MAIN_GUARD = 'NOT EXISTS (SELECT 1 FROM product_images WHERE product_id = $2 AND is_primary)'

  it('puts an image slot of an older entry back as it was, as main only while no other picture is', async () => {
    const db = fakeDb()
    expect(await restoreProductUnit(db, 'set_images', { kind: 'productImages', row: { product_id: 'p1', rows: [OLD] } })).toBe('restored')
    expect(db.query.mock.calls[0][1]).toEqual(['p1', ['img1']])
    expect(db.query.mock.calls[1]).toEqual(['DELETE FROM product_images WHERE product_id = $1 AND display_order = $2', ['p1', 0]])
    expect(db.query.mock.calls[2][0]).toMatch(/^INSERT INTO product_images/)
    expect(db.query.mock.calls[2][0]).toContain(MAIN_GUARD)
    expect(db.query.mock.calls[2][1].slice(0, 3)).toEqual(['img1', 'p1', 'u'])
    expect(syncLegacyImagesToMedia).toHaveBeenCalledWith('p1', db)
  })

  it('takes out only the picture the change made, while it still holds the slot', async () => {
    const row = { product_id: 'p1', rows: [OLD], made: 'img9' }
    const at = (rows: any[]) => fakeDb([[/^SELECT id, display_order FROM product_images/, rows]])
    const db = at([{ id: 'img9', display_order: 0 }])
    expect(await restoreProductUnit(db, 'set_images', { kind: 'productImages', row })).toBe('restored')
    expect(db.query.mock.calls[0][1]).toEqual(['p1', ['img1', 'img9']])
    expect(db.query.mock.calls[1]).toEqual(['DELETE FROM product_images WHERE id = $1', ['img9']])
    expect(db.query.mock.calls[2][0]).toContain(MAIN_GUARD)
    // Moved or deleted by the merchant since: the product's pictures stay as they are.
    for (const rows of [[{ id: 'img9', display_order: 2 }], []]) {
      const moved = at(rows)
      expect(await restoreProductUnit(moved, 'set_images', { kind: 'productImages', row })).toBe('changed')
      expect(moved.query).toHaveBeenCalledTimes(1)
    }
    const back = at([{ id: 'img1', display_order: 0 }])
    expect(await restoreProductUnit(back, 'set_images', { kind: 'productImages', row })).toBe('already')
    expect(back.query).toHaveBeenCalledTimes(1)
  })

  it('restores a base unit, or removes the one the change made', async () => {
    const db = fakeDb()
    await restoreProductUnit(db, 'set_selling_unit', { kind: 'products', row: { id: 'p1', before: { unit: null } } })
    expect(db.query.mock.calls[0][0]).toMatch(/^DELETE FROM product_units WHERE product_id = \$1 AND is_base/)
    await restoreProductUnit(db, 'set_selling_unit', { kind: 'products', row: { id: 'p1', before: { unit: 'unit', factor: 10, dimension: 'count' } } })
    expect(db.query.mock.calls[1][1].slice(0, 3)).toEqual(['p1', 'pack', 10])
    await restoreProductUnit(db, 'set_selling_unit', { kind: 'variantUnits', row: { variant_id: 'v1', product_id: 'p1', before: { variant_unit: 'pcs' } } })
    expect(db.query.mock.calls[2]).toEqual(['UPDATE product_variants SET unit = $1, updated_at = NOW() WHERE id = $2', ['pcs', 'v1']])
    expect(db.query.mock.calls[3][0]).toMatch(/^DELETE FROM product_units WHERE variant_id = \$1/)
  })

  const STEP_DOWN = /^UPDATE product_units SET is_base = false WHERE variant_id = \$1 AND sub_variant_id IS NULL AND is_base = true AND unit <> \$2/
  const PC = { unit: 'pc', factor: '1.0000', dimension: 'count', variant_unit: 'pc' }

  it('gives an option its own base unit back: the row the change made goes, the old base steps up again', async () => {
    const db = fakeDb([[/AS at_after/, [{ at_after: true, at_before: false }]]])
    const row = { variant_id: 'v1', product_id: 'p1', before: PC, after: { unit: 'box', variant_unit: 'box' }, made: 'u9' }
    expect(await restoreProductUnit(db, 'set_selling_unit', { kind: 'variantUnits', row })).toBe('restored')
    const [state, variant, made, down, up] = db.query.mock.calls
    expect(state[0]).toContain('JOIN product_variants p ON p.id')
    expect(state[0]).toMatch(/FOR UPDATE OF p$/)
    expect(variant).toEqual(['UPDATE product_variants SET unit = $1, updated_at = NOW() WHERE id = $2', ['pc', 'v1']])
    expect(made).toEqual(['DELETE FROM product_units WHERE id = $1', ['u9']])
    expect([down[0], down[1]]).toEqual([expect.stringMatching(STEP_DOWN), ['v1', 'pc']])
    expect(up[0]).toMatch(/^INSERT INTO product_units \(product_id, variant_id/)
    expect(up[1].slice(0, 4)).toEqual(['p1', 'v1', 'pc', '1.0000'])
  })

  it('puts back an option row the change took over, and leaves options changed since alone', async () => {
    const db = fakeDb([[/AS at_after/, [{ at_after: true, at_before: false }]]])
    const was = { unit: 'box', factor: '10.0000', dimension: 'count', display_label: null, min_qty: '1', max_qty: null, qty_step: '1' }
    const row = { variant_id: 'v1', product_id: 'p1', before: PC, after: { unit: 'box', variant_unit: 'box' }, was }
    expect(await restoreProductUnit(db, 'set_selling_unit', { kind: 'variantUnits', row })).toBe('restored')
    const back = db.writes(/^UPDATE product_units SET factor = \$3/)
    expect(back[0][0]).toContain('is_base = false')
    expect(back[0][1]).toEqual(['v1', 'box', '10.0000', 'count', null, '1', null, '1'])
    expect(db.writes(/^DELETE/)).toHaveLength(0)
    for (const [state, result] of [[{ at_after: false, at_before: false }, 'changed'], [{ at_after: false, at_before: true }, 'already']] as const) {
      const left = fakeDb([[/AS at_after/, [state]]])
      expect(await restoreProductUnit(left, 'set_selling_unit', { kind: 'variantUnits', row })).toBe(result)
      expect(left.query).toHaveBeenCalledTimes(1)
    }
  })

  it('an older entry can finish too: the base the change set steps down before the old one steps up', async () => {
    const db = fakeDb()
    await restoreProductUnit(db, 'set_selling_unit', { kind: 'variantUnits', row: { variant_id: 'v1', product_id: 'p1', before: PC } })
    const sqls = db.query.mock.calls.map(([sql]) => sql)
    expect(sqls[1]).toMatch(STEP_DOWN)
    expect(sqls[2]).toMatch(/^INSERT INTO product_units \(product_id, variant_id/)
  })

  it('counts the pictures and units a rollback would leave as they are', async () => {
    const pics = fakeDb([[/x\.e \? 'made'/, [{ n: 2 }]]])
    expect(await productChangedCount(pics, 'log-1', 'set_images')).toBe(2)
    expect(pics.query.mock.calls[0][1]).toEqual(['log-1', 'productImages'])
    const units = fakeDb([
      [/JOIN products p ON/, [{ n: 1 }]],
      [/JOIN product_variants p ON/, [{ n: 3 }]],
    ])
    expect(await productChangedCount(units, 'log-1', 'set_selling_unit')).toBe(4)
    expect(units.query.mock.calls.map(c => c[1])).toEqual([['log-1', 'products'], ['log-1', 'variantUnits']])
    expect(units.query.mock.calls[1][0]).toContain("DISTINCT ON (x.e->>'variant_id')")
  })
})
