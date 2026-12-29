import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { hasScope } from '@/lib/auth/scopes'

const auth = vi.hoisted(() => ({ admin: { adminId: 'a1', role: 'manager', scopes: ['orders:read'] } }))
const db = vi.hoisted(() => ({ calls: [] as { sql: string; params?: unknown[] }[], rows: [] as Record<string, unknown>[] }))
vi.mock('@/lib/auth/jwt', () => ({
  requireAdminScope: vi.fn(async (_req: unknown, scope: string | null) =>
    scope && !hasScope(auth.admin.role, auth.admin.scopes, scope)
      ? NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
      : auth.admin
  ),
}))
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryMany: vi.fn(),
  queryOne: vi.fn(),
  withTransaction: vi.fn(async (fn: (c: unknown) => unknown) =>
    fn({
      query: async (sql: string, params?: unknown[]) => {
        db.calls.push({ sql, params })
        return { rows: sql.startsWith('SET LOCAL') ? [] : db.rows }
      },
    })
  ),
}))

import { POST } from '@admin/app/api/(admin)/admin/list-columns/values/route'
import { MAX_COLUMN_IDS } from '@jeffi/list-filters'

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/admin/list-columns/values', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))

beforeEach(() => {
  auth.admin = { adminId: 'a1', role: 'manager', scopes: ['orders:read'] }
  db.calls = []
  db.rows = [{ __id: 'o1', c0: 'Chennai', c1: null }]
})

describe('/api/admin/list-columns/values', () => {
  it('rejects an unknown list, and needs its read scope', async () => {
    expect((await post({ list: 'admins', keys: ['city'], ids: ['o1'] })).status).toBe(400)
    auth.admin.scopes = ['products:read']
    expect((await post({ list: 'orders', keys: ['city'], ids: ['o1'] })).status).toBe(403)
    expect(db.calls).toHaveLength(0)
  })

  it('needs columns and at most one page of rows', async () => {
    expect((await post({ list: 'orders', keys: [], ids: ['o1'] })).status).toBe(400)
    expect((await post({ list: 'orders', keys: ['city'], ids: [] })).status).toBe(400)
    const many = Array.from({ length: MAX_COLUMN_IDS + 1 }, (_, i) => `o${i}`)
    expect((await post({ list: 'orders', keys: ['city'], ids: many })).status).toBe(400)
    expect(db.calls).toHaveLength(0)
  })

  it('reads the asked columns of rows the list shows, under a statement timeout', async () => {
    const res = await post({ list: 'orders', keys: ['city', 'awb', 7], ids: ['o1', 'o2'] })
    expect(res.status).toBe(200)
    expect((await res.json()).values).toEqual({ o1: { city: 'Chennai', awb: null } })
    expect(db.calls[0].sql).toContain('SET LOCAL statement_timeout')
    const read = db.calls[1]
    expect(read.sql).toContain('FROM orders o')
    expect(read.sql).toContain('(o.id)::text = ANY(')
    expect(read.params?.at(-1)).toEqual(['o1', 'o2'])
  })

  it('gives out a column with a right of its own only to those who hold it', async () => {
    expect((await (await post({ list: 'orders', keys: ['city', 'payment_mode'], ids: ['o1'] })).json()).values).toEqual({ o1: { city: 'Chennai' } })
    expect(db.calls[1].sql).not.toContain('AS "c1"')
    db.calls = []
    expect(await (await post({ list: 'orders', keys: ['payment_mode'], ids: ['o1'] })).json()).toEqual({ values: {} })
    expect(db.calls).toHaveLength(0)
    auth.admin.scopes = ['orders:read', 'orders:write']
    expect((await (await post({ list: 'orders', keys: ['city', 'payment_mode'], ids: ['o1'] })).json()).values).toEqual({ o1: { city: 'Chennai', payment_mode: null } })
  })
})
