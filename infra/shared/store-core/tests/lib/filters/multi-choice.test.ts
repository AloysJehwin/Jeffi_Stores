import { describe, it, expect } from 'vitest'
import { buildWhere, normalizeQuery, type FilterEntity, type KeyedField } from '@jeffi/list-filters'
import { FILTER_ENTITIES } from '@/lib/filters/registry'
import { PRODUCTS_ENTITY, productQuickClauses } from '@/lib/filters/entities/products'
import { productFields } from '@/lib/filters/fields/products'
import { normalizeTicks } from '@/components/admin/AdminMultiSelect'

// A choice filter of a list takes one value only where a second makes no sense. Yes/no filters (bool, flag) are
// single by nature; every other one stays single only when it is named here, with the reason.
const SINGLE_BY_DESIGN: Record<string, string> = {
  'categories.level': 'main or sub: both together are every category',
  'orders.digital': 'any, only or no digital items: degrees of one question, any and none together are every order',
  'orders.return_type': 'any return, refund or replacement: refund and replacement together are any return',
  'reviews.approval': 'pending or approved: both together are every review',
}

const choices = Object.values(FILTER_ENTITIES)
  .filter(e => !e.custom)
  .flatMap(e => (e.fields as KeyedField[]).filter(f => f.options?.length).map(f => ({ e, f, kind: e.sql[f.key]?.kind })))

const where = (e: FilterEntity, name: string, value: string) => {
  const w = buildWhere(e, normalizeQuery(e, new URLSearchParams({ [name]: value })), 1)
  return JSON.stringify([w.conditions, w.params])
}

describe('choice filters of the admin lists', () => {
  it('take several values, except yes/no ones and those named single by design', () => {
    const single = choices
      .filter(({ f, kind }) => f.type !== 'multi-select' && kind !== 'bool' && kind !== 'flag')
      .map(({ e, f }) => `${e.key}.${f.key}`)
    expect(single.sort()).toEqual(Object.keys(SINGLE_BY_DESIGN).sort())
  })

  it('read both of two values on the server, in the list, its counts and its export alike', () => {
    for (const { e, f, kind } of choices) {
      if (f.type !== 'multi-select' || kind === 'custom' || (f.options?.length ?? 0) < 2) continue
      const name = typeof f.name === 'string' ? f.name : f.name[0]
      const [a, b] = f.options!.map(o => o.value)
      const label = `${e.key}.${f.key}`
      expect(normalizeQuery(e, new URLSearchParams({ [name]: `${a}|${b}` }))[name], label).toBe(`${a}|${b}`)
      const both = where(e, name, `${a}|${b}`)
      expect(both, label).not.toBe(where(e, name, a))
      expect(both, label).not.toBe(where(e, name, b))
    }
  })
})

describe('the product list filters', () => {
  const A = '0b5c6a7e-1f2d-4c3b-9a8e-7d6c5b4a3f21'
  const B = '9f8e7d6c-5b4a-4c3b-8a2e-1d0c9b8a7f65'

  it('offer category, brand and stock as several choices', () => {
    const fields = productFields([], [], [], true, [])
    const types = Object.fromEntries(fields.map(f => [f.name as string, f.type]))
    expect(types).toMatchObject({ category_id: 'multi-select', brand_id: 'multi-select', stock: 'multi-select' })
  })

  it('keep two categories, brands and stock states and drop what is no id or state', () => {
    const q = PRODUCTS_ENTITY.custom!.normalize(
      new URLSearchParams({ category_id: `${A}|nonsense|${B}`, brand_id: `${B}`, stock: 'low,out|maybe' })
    )
    expect(q).toMatchObject({ category_id: `${A}|${B}`, brand_id: B, stock: 'low|out' })
    expect(PRODUCTS_ENTITY.custom!.normalize(new URLSearchParams({ category_id: 'nonsense', stock: 'maybe' }))).toEqual({})
  })

  it('bind them as lists, so one value (an old link) and several read the same way', () => {
    const several = productQuickClauses({ category_id: `${A}|${B}`, brand_id: `${A}|${B}`, stock: 'low|out' }, 3)
    expect(several.params).toEqual([[A, B], [A, B], ['Low Stock', 'Out of Stock']])
    expect(several.nextIdx).toBe(6)
    expect(several.conditions[0]).toContain('id = ANY($3::uuid[])')
    expect(several.conditions[1]).toBe('p.brand_id = ANY($4::uuid[])')
    expect(several.conditions[2]).toBe('p.stock_status = ANY($5::text[])')
    const one = productQuickClauses({ category_id: A, brand_id: B, is_active: 'true', stock: 'out' }, 1)
    expect(one.params).toEqual([[A], [B], true, ['Out of Stock']])
    expect(productQuickClauses({ category_id: 'x', brand_id: '', stock: 'maybe' }, 1)).toEqual({ conditions: [], params: [], nextIdx: 1 })
  })

  it('keep all of 150 brands (past the old cut at 50 and the raw cap of 4000 signs) and answer 201 with an error', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    const q = PRODUCTS_ENTITY.custom!.normalize(new URLSearchParams({ brand_id: ids(150).join('|') }))
    expect(q.brand_id.split('|')).toHaveLength(150)
    expect(productQuickClauses(q, 1).params).toEqual([ids(150)])
    expect(() => PRODUCTS_ENTITY.custom!.normalize(new URLSearchParams({ category_id: ids(201).join('|') }))).toThrow('The filter "category_id" has 201 values')
  })
})

describe('every choice of a filter ticked', () => {
  it('keeps both stock states, so the products list reads low and out stock, not the whole catalogue', () => {
    const stock = productFields([], [], [], true, []).find(f => f.name === 'stock')!
    const ticked = normalizeTicks(['out', 'low'], stock.options!)
    expect(ticked).toEqual(['low', 'out'])
    const q = PRODUCTS_ENTITY.custom!.normalize(new URLSearchParams({ stock: ticked.join('|') }))
    expect(q.stock).toBe('low|out')
    const c = productQuickClauses(q, 1)
    expect(c.conditions).toEqual(['p.stock_status = ANY($1::text[])'])
    expect(c.params).toEqual([['Low Stock', 'Out of Stock']])
  })

  it('keeps all four payment link states, so the orders list reads them instead of every order', () => {
    const orders = FILTER_ENTITIES.orders
    const field = (orders.fields as KeyedField[]).find(f => f.key === 'payment_link')!
    const name = typeof field.name === 'string' ? field.name : field.name[0]
    const ticked = normalizeTicks([...field.options!.map(o => o.value)].reverse(), field.options!)
    expect(ticked).toEqual(['created', 'paid', 'expired', 'cancelled'])
    const q = normalizeQuery(orders, new URLSearchParams({ [name]: ticked.join('|') }))
    expect(q[name]).toBe('created|paid|expired|cancelled')
    const all = buildWhere(orders, q, 1)
    const none = buildWhere(orders, normalizeQuery(orders, new URLSearchParams()), 1)
    expect(all.conditions.length).toBe(none.conditions.length + 1)
    expect(JSON.stringify(all.params)).toContain('"expired"')
    expect(JSON.stringify(all.params)).toContain('"cancelled"')
  })
})
