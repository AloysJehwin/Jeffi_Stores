import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn(async () => 't1') }))
vi.mock('@/lib/filters/run', () => ({ filterContext: vi.fn(async () => ({})) }))

import { BROWSE_PAGE, browseRecords } from '@/lib/team-hub/browse'
import { BROWSE_KINDS, KIND_FILTERS, KIND_SCOPE } from '@/lib/team-hub/kinds'
import { getEntity } from '@/lib/filters/registry'
import type { TeamScope } from '@/lib/team-hub/scope'
import type { RecordKind } from '@/lib/team-hub/types'

const all = { id: 'a1', role: 'manager', scopes: ['orders:read', 'invoices:read', 'products:read'] }
const none = { id: 'a1', role: 'manager', scopes: [] as string[] }

const calls: { sql: string; params: any[]; one: boolean }[] = []
let rows: any[] = []
let count = 0
const scope = (over: Partial<TeamScope> = {}) =>
  ({
    records: true,
    db: {
      query: vi.fn(),
      queryOne: vi.fn(async (sql: string, params: any[]) => (calls.push({ sql, params, one: true }), { n: count })),
      queryMany: vi.fn(async (sql: string, params: any[]) => (calls.push({ sql, params, one: false }), rows)),
    },
    ...over,
  }) as unknown as TeamScope
const orderRow = (i: number) => ({ id: `id${i}`, order_number: String(i), customer_name: 'A', total_amount: '10', status: 'paid', created_at: new Date('2026-01-01') })
const list = () => calls.find(c => !c.one)!
const counted = () => calls.find(c => c.one)

beforeEach(() => {
  calls.length = 0
  rows = []
  count = 0
})

describe('browseRecords', () => {
  it('403s without the kind scope and never queries', async () => {
    const s = scope()
    await expect(browseRecords(none, 'order', new URLSearchParams(), 1, s)).rejects.toMatchObject({ status: 403 })
    expect(calls).toHaveLength(0)
  })

  it('400s when records are off or the kind is not listable', async () => {
    await expect(browseRecords(all, 'order', new URLSearchParams(), 1, scope({ records: false }))).rejects.toMatchObject({ status: 400 })
    await expect(browseRecords(all, 'variant', new URLSearchParams(), 1, scope())).rejects.toMatchObject({ status: 400 })
  })

  it('applies the list base rules with no filters', async () => {
    rows = [orderRow(1)]
    const r = await browseRecords(all, 'order', new URLSearchParams(), 1, scope())
    const sql = list().sql
    expect(sql).toContain("WHERE o.id IN (SELECT o.id FROM orders o WHERE o.status IS DISTINCT FROM 'draft')")
    expect(sql).toContain('ORDER BY o.created_at DESC, o.id')
    expect(r.rows[0]).toMatchObject({ kind: 'order', id: 'id1', access: 'ok', title: 'Order #1' })
  })

  it('binds a filter value as a parameter', async () => {
    await browseRecords(all, 'order', new URLSearchParams('status=shipped'), 1, scope())
    expect(list().sql).not.toContain("'shipped'")
    expect(JSON.stringify(list().params)).toContain('shipped')
  })

  it('compares invoices by their order or sale id across both branches', async () => {
    await browseRecords(all, 'invoice', new URLSearchParams(), 1, scope())
    const sql = list().sql
    expect(sql).toContain('WHERE COALESCE(i.order_id, i.sale_id) IN (')
    expect(sql).toContain('UNION ALL')
    expect(sql).toContain('FROM orders o')
    expect(sql).toContain('FROM cash_sales cs')
  })

  it('keeps the shipment extra in rows and count', async () => {
    await browseRecords(all, 'shipment', new URLSearchParams(), 1, scope())
    expect(list().sql).toContain('AND o.awb_number IS NOT NULL')
    expect(counted()!.sql).toContain('AND o.awb_number IS NOT NULL')
  })

  it('browses products through their custom filter entity', async () => {
    await browseRecords(all, 'product', new URLSearchParams('search=lamp'), 1, scope())
    expect(list().sql).toContain('FROM products p')
    expect(list().sql).toContain('p.is_draft = false')
    expect(list().params.length).toBeGreaterThan(0)
  })

  it('slices the extra row into hasMore and offsets later pages', async () => {
    rows = Array.from({ length: BROWSE_PAGE + 1 }, (_, i) => orderRow(i))
    const r = await browseRecords(all, 'order', new URLSearchParams(), 2, scope())
    expect(r.rows).toHaveLength(BROWSE_PAGE)
    expect(r.hasMore).toBe(true)
    expect(list().sql).toContain(`LIMIT ${BROWSE_PAGE + 1} OFFSET ${BROWSE_PAGE}`)
  })

  it('counts on page 1 only, capped at 500', async () => {
    count = 501
    const first = await browseRecords(all, 'order', new URLSearchParams(), 1, scope())
    expect(first).toMatchObject({ count: 500, capped: true, hasMore: false })
    expect(counted()!.sql).toContain('LIMIT 501')
    calls.length = 0
    const later = await browseRecords(all, 'order', new URLSearchParams(), 2, scope())
    expect(later).toMatchObject({ count: 0, capped: false })
    expect(counted()).toBeUndefined()
    count = 42
    expect(await browseRecords(all, 'order', new URLSearchParams(), 1, scope())).toMatchObject({ count: 42, capped: false })
  })
})

describe('browse kinds and filter entities', () => {
  it.each(BROWSE_KINDS)('%s has a registered entity whose fields exist', kind => {
    const f = KIND_FILTERS[kind]
    const entity = getEntity(f.entity)
    expect(entity).toBeTruthy()
    expect(KIND_SCOPE[kind as RecordKind]).toBeTruthy()
    if (entity!.custom) return
    const keys = new Set(entity!.fields.map(x => x.key))
    for (const field of f.fields as { key: string }[]) expect(keys.has(field.key), `${kind}.${field.key}`).toBe(true)
  })
})
