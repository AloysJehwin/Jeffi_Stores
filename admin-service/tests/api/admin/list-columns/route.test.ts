import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import { hasScope } from '@/lib/auth/scopes'

const auth = vi.hoisted(() => ({ admin: { adminId: 'a1', role: 'manager', scopes: ['orders:read'] } }))
vi.mock('@/lib/auth/jwt', () => ({
  requireAdminScope: vi.fn(async (_req: unknown, scope: string | null) =>
    scope && !hasScope(auth.admin.role, auth.admin.scopes, scope)
      ? NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
      : auth.admin
  ),
}))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: vi.fn(), withTransaction: vi.fn() }))

import { GET, PUT } from '@admin/app/api/(admin)/admin/list-columns/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { query, queryMany } from '@/lib/shared/db'

const url = 'http://localhost/api/admin/list-columns'
const put = (body: unknown) => new NextRequest(url, { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  vi.clearAllMocks()
  auth.admin = { adminId: 'a1', role: 'manager', scopes: ['orders:read'] }
  vi.mocked(queryMany).mockResolvedValue([{ list_key: 'orders', columns: ['status', '+city', '-edd'] }])
  vi.mocked(query).mockResolvedValue({ rows: [], rowCount: 1 } as never)
})

describe('/api/admin/list-columns', () => {
  it('rejects a list that is not registered', async () => {
    expect((await GET(new NextRequest(`${url}?list=admins`))).status).toBe(400)
    expect((await PUT(put({ list: 'nope', columns: [] }))).status).toBe(400)
    expect(requireAdminScope).not.toHaveBeenCalled()
  })

  it("needs the list's read scope", async () => {
    auth.admin.scopes = ['products:read']
    expect((await GET(new NextRequest(`${url}?list=orders`))).status).toBe(403)
    expect((await PUT(put({ list: 'orders', columns: ['status'] }))).status).toBe(403)
    expect(queryMany).not.toHaveBeenCalled()
    expect(query).not.toHaveBeenCalled()
  })

  it('returns the caller’s own columns and what the list offers', async () => {
    const res = await GET(new NextRequest(`${url}?list=orders`))
    expect(res.status).toBe(200)
    const j = await res.json()
    expect(j.columns).toEqual(['status', '+city', '-edd'])
    expect(vi.mocked(queryMany).mock.calls[0][1]).toEqual(['a1'])
    expect(j.extra).toContainEqual({ key: 'city', label: 'city', format: 'text', sortable: true })
    expect(j.extra).toContainEqual({ key: 'shipped', label: 'shipped_at', format: 'datetime', sortable: true })
    expect(j.extra.find((c: { key: string }) => c.key === 'changed_by')).toMatchObject({ format: 'person', sortable: false })
  })

  it('stores a cleaned choice for the caller only, and null brings the standard back', async () => {
    const res = await PUT(put({ list: 'orders', columns: ['status', '+city', '+nope', '-edd', 'status', 'Bad'] }))
    expect(res.status).toBe(200)
    expect((await res.json()).columns).toEqual(['status', '+city', '-edd'])
    const [sql, params] = vi.mocked(query).mock.calls[0]
    expect(sql).toContain('ON CONFLICT (admin_id, list_key)')
    expect(params).toEqual(['a1', 'orders', ['status', '+city', '-edd']])

    vi.mocked(query).mockClear()
    const reset = await PUT(put({ list: 'orders', columns: null }))
    expect((await reset.json()).columns).toBeNull()
    expect(vi.mocked(query).mock.calls[0][0]).toContain('DELETE FROM admin_list_columns WHERE admin_id = $1 AND list_key = $2')
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['a1', 'orders'])
  })

  it('offers and keeps a column with a right of its own only for those who hold it', async () => {
    const offered = async () => (await (await GET(new NextRequest(`${url}?list=orders`))).json()).extra.map((c: { key: string }) => c.key)
    const kept = async () => (await (await PUT(put({ list: 'orders', columns: ['+payment_mode', '+city'] }))).json()).columns
    expect(await offered()).not.toContain('payment_mode')
    expect(await kept()).toEqual(['+city'])
    auth.admin.scopes = ['orders:read', 'orders:write']
    expect(await offered()).toContain('payment_mode')
    expect(await kept()).toEqual(['+payment_mode', '+city'])
  })

  it('refuses columns that are not a list', async () => {
    expect((await PUT(put({ list: 'orders', columns: 'status' }))).status).toBe(400)
    expect(query).not.toHaveBeenCalled()
  })
})
