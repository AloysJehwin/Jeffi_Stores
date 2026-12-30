import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/catalog/on-sale-switch', () => ({ switchSubCategories: vi.fn(), switchProducts: vi.fn() }))
vi.mock('@/lib/orders/placement', () => ({ stockFollowsInventory: vi.fn(async () => false) }))

import core from '../../../../../infra/shared/i18n/messages/en/admin.core.json'
import { OpValueError } from '@admin/app/api/(admin)/admin/controls/bulk-ops'
import { applyTaxonomyOp, checkTaxonomyOp, restoreTaxonomyUnit, switchOwn, switchSlice } from '@admin/app/api/(admin)/admin/controls/taxonomy-ops'
import { switchProducts, switchSubCategories } from '@/lib/catalog/on-sale-switch'

function fakeDb(rules: [RegExp, any[]][] = []) {
  const query = vi.fn(async (sql: string, _params?: any) => ({ rows: rules.find(([re]) => re.test(sql))?.[1] ?? [] }))
  const writes = (re: RegExp) => query.mock.calls.filter(([sql]) => re.test(sql))
  return { query, writes }
}
const refusal = async (p: Promise<unknown>) => p.then(() => null, e => e)

beforeEach(() => vi.clearAllMocks())

describe('checkTaxonomyOp', () => {
  it('refuses an operation the kind does not have, and a value it cannot take', async () => {
    const unknown = await refusal(checkTaxonomyOp('brands', 'set_show_in_nav', 'true'))
    expect(unknown).toBeInstanceOf(OpValueError)
    expect(unknown.message).toBe(core.api.controls.unknownOperation.replace('{operation}', 'set_show_in_nav'))
    expect((await refusal(checkTaxonomyOp('categories', 'set_default_handling_days', '90'))).message).toBe(core.api.controls.bulk.invalidValue)
    await expect(checkTaxonomyOp('categories', 'set_show_in_nav', 'false')).resolves.toBeUndefined()
  })
})

describe('applyTaxonomyOp', () => {
  const IDS = ['b1', 'b2']

  it('sets one column on every chosen row but drafts, snapshot first', async () => {
    const db = fakeDb([[/^SELECT id, name, is_featured FROM brands/, [{ id: 'b1', name: 'Bosch', is_featured: false }]]])
    const r = await applyTaxonomyOp(db, 'brands', 'set_featured', 'true', IDS)
    expect(r).toEqual({ updated: 1, snapshot: { brands: [{ id: 'b1', name: 'Bosch', before: { is_featured: false } }] }, logValue: 'true' })
    const [sql, params] = db.writes(/^UPDATE brands/)[0]
    expect(sql).toBe('UPDATE brands SET is_featured = $2, updated_at = NOW() WHERE id = ANY($1::uuid[]) AND NOT is_draft')
    expect(params).toEqual([IDS, true])
  })

  it('writes a return policy with its window', async () => {
    const db = fakeDb()
    await applyTaxonomyOp(db, 'categories', 'set_returns', { allowed: 'true', days: '10' }, ['c1'])
    expect(db.query.mock.calls[0][0]).toBe('SELECT id, name, return_allowed, return_window_days FROM categories WHERE id = ANY($1::uuid[]) AND NOT is_draft')
    expect(db.writes(/^UPDATE categories/)[0][1]).toEqual([['c1'], true, 10])
  })

  it('keeps the window of a policy turned off, 7 days when it had none, and snapshots it', async () => {
    const db = fakeDb([[/^SELECT/, [{ id: 'b1', name: 'Bosch', replacement_allowed: true, replacement_window_days: null }]]])
    const r = await applyTaxonomyOp(db, 'brands', 'set_replacement', { allowed: 'false' }, ['b1'])
    expect(r.snapshot.brands?.[0].before).toEqual({ replacement_allowed: true, replacement_window_days: null })
    const [sql, params] = db.writes(/^UPDATE brands/)[0]
    expect(sql).toContain('replacement_allowed = $2, replacement_window_days = COALESCE(replacement_window_days, 7)')
    expect(params).toEqual([['b1'], false])
  })

  it('keeps what each row holds once the change is written, for the rollback check', async () => {
    const db = fakeDb([
      [/^SELECT id, name, is_featured FROM brands/, [{ id: 'b1', name: 'Bosch', is_featured: false }]],
      [/^SELECT t\.id, t\.is_featured FROM brands t/, [{ id: 'b1', is_featured: true }]],
    ])
    const r = await applyTaxonomyOp(db, 'brands', 'set_featured', 'true', IDS)
    expect(r.snapshot).toEqual({ brands: [{ id: 'b1', name: 'Bosch', before: { is_featured: false }, after: { is_featured: true } }] })
  })

  it('refuses a bad value before writing', async () => {
    const db = fakeDb()
    expect(await refusal(applyTaxonomyOp(db, 'categories', 'set_listing_layout', 'list', ['c1']))).toBeInstanceOf(OpValueError)
    expect(db.query).not.toHaveBeenCalled()
  })
})

describe('switching a category or brand on or off', () => {
  it('switches the category and its sub-categories first, and none of its products yet', async () => {
    vi.mocked(switchSubCategories).mockResolvedValue(['c1'])
    const db = fakeDb([
      [/^SELECT id, name, is_active, off_with FROM categories WHERE id = \$1/, [{ id: 'c1', name: 'Tools', is_active: true, off_with: null }]],
      [/WHERE parent_category_id = \$1 AND is_active/, [{ id: 'c2', name: 'Drills', is_active: true, off_with: null }]],
    ])
    const r = await switchOwn(db, 'categories', 'c1', 'false')
    expect(db.writes(/^UPDATE categories SET is_active/)[0][1]).toEqual(['c1', false])
    expect(switchSubCategories).toHaveBeenCalledWith(db, 'category', 'c1', false)
    expect(switchProducts).not.toHaveBeenCalled()
    expect(r?.snapshot.categories).toEqual([
      { id: 'c1', name: 'Tools', before: { is_active: true, off_with: null }, marks: ['c1'] },
      { id: 'c2', name: 'Drills', before: { is_active: true, off_with: null } },
    ])
  })

  it('brings back the sub-categories it took off, and keeps the marks their products carry', async () => {
    vi.mocked(switchSubCategories).mockResolvedValue(['c1', 'c2'])
    const db = fakeDb([
      [/^SELECT id, name, is_active, off_with FROM categories WHERE id = \$1/, [{ id: 'c1', name: 'Tools', is_active: false, off_with: null }]],
      [/WHERE off_with = \$1/, [{ id: 'c2', name: 'Drills', is_active: false, off_with: 'c1' }]],
    ])
    const r = await switchOwn(db, 'categories', 'c1', 'true')
    expect(switchSubCategories).toHaveBeenCalledWith(db, 'category', 'c1', true)
    expect(r?.snapshot.categories?.map(c => [c.id, (c as any).marks])).toEqual([['c1', ['c1', 'c2']], ['c2', undefined]])
  })

  it('switches the products a hundred at a time, and is done once fewer are left', async () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, is_active: true, off_with: null }))
    vi.mocked(switchProducts).mockResolvedValueOnce(rows(100)).mockResolvedValueOnce(rows(7))
    const db = fakeDb([[/^SELECT is_active FROM brands/, [{ is_active: false }]]])
    const first = await switchSlice(db, 'brands', 'b1', 'false', ['b1'], 100)
    expect(switchProducts).toHaveBeenCalledWith(db, 'brand', 'b1', false, ['b1'], 100)
    expect(first).toMatchObject({ updated: 100, done: 0 })
    expect(first.snapshot.products?.[0]).toEqual({ id: 'p0', name: 'P0', before: { is_active: true, off_with: null } })
    expect(await switchSlice(db, 'brands', 'b1', 'false', ['b1'], 100)).toMatchObject({ updated: 7, done: 1 })
  })

  it('leaves the products as they are once the row was switched back since', async () => {
    const db = fakeDb([[/^SELECT is_active FROM categories/, [{ is_active: true }]]])
    expect(await switchSlice(db, 'categories', 'c1', 'false', ['c1'], 100)).toEqual({ updated: 0, snapshot: {}, logValue: 'false', done: 1 })
    expect(switchProducts).not.toHaveBeenCalled()
  })

  it('leaves a row that already has the state, or is a draft, alone', async () => {
    const db = fakeDb([[/^SELECT id, name, is_active FROM brands/, [{ id: 'b1', name: 'Bosch', is_active: false }]]])
    expect(await switchOwn(db, 'brands', 'b1', 'false')).toBeNull()
    expect(await switchOwn(fakeDb(), 'brands', 'b9', 'false')).toBeNull()
    expect(db.writes(/^UPDATE/)).toHaveLength(0)
    expect(switchSubCategories).not.toHaveBeenCalled()
  })
})

describe('restoreTaxonomyUnit', () => {
  it('writes a snapshot row back to its own table', async () => {
    const db = fakeDb()
    expect(await restoreTaxonomyUnit(db, { kind: 'categories', row: { id: 'c1', before: { is_active: true, off_with: null } } })).toBe('restored')
    expect(db.query.mock.calls[0]).toEqual(['UPDATE categories SET is_active = $2, off_with = $3, updated_at = NOW() WHERE id = $1', ['c1', true, null]])
  })

  it('leaves a row that was changed since the change as it is', async () => {
    const db = fakeDb([[/AS at_after/, [{ at_after: false, at_before: false }]]])
    const row = { id: 'c1', name: 'Tools', before: { is_active: true, off_with: null }, after: { is_active: false, off_with: null } }
    expect(await restoreTaxonomyUnit(db, { kind: 'categories', row })).toBe('changed')
    expect(db.writes(/^UPDATE/)).toHaveLength(0)
  })

  it('refuses a row of another table or without its values', async () => {
    const db = fakeDb()
    expect(await restoreTaxonomyUnit(db, { kind: 'variants', row: { id: 'v1', before: { x: 1 } } })).toBe(false)
    expect(await restoreTaxonomyUnit(db, { kind: 'brands', row: { id: 'b1' } })).toBe(false)
    expect(db.query).not.toHaveBeenCalled()
  })
})
