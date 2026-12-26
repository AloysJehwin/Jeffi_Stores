import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// GET is answered here, not by document-service: the invoice page asks whether an amendment draft is open.

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn(), authenticateAdmin: vi.fn(), authenticateAnyUser: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), getClient: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({
  resolveTenant: vi.fn(async () => null),
  getCurrentTenant: vi.fn(() => null),
  billingTenantId: vi.fn(async () => '00000000-0000-0000-0000-000000000000'),
  FLAGSHIP_TENANT_ID: '00000000-0000-0000-0000-000000000000',
}))

import { GET } from '@admin/app/api/(admin)/admin/invoices/[id]/amendment-draft/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryOne } from '@/lib/shared/db'

const ADMIN = { adminId: 'admin-1', role: 'super_admin', scopes: ['invoices'] }
const ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const get = (id = ID) => GET(new NextRequest(`http://localhost/api/admin/invoices/${id}/amendment-draft`), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.mocked(requireAdminScope).mockReset().mockResolvedValue(ADMIN as any)
  vi.mocked(queryOne).mockReset()
})

describe('GET invoices/[id]/amendment-draft', () => {
  it('asks for invoices:read and passes a refusal through without reading anything', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }) as any)
    expect((await get()).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'invoices:read')
    expect(queryOne).not.toHaveBeenCalled()
  })

  it("answers the invoice's open amendment draft", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', order_number: 'AMD-1' })
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ draft: { id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', order_number: 'AMD-1' } })
    expect(vi.mocked(queryOne).mock.calls[0][1]).toEqual([ID])
  })

  it('answers null when none is open', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null)
    expect(await (await get()).json()).toEqual({ draft: null })
  })

  it('answers not found for an id that is no UUID, without asking the database', async () => {
    expect((await get('new')).status).toBe(404)
    expect(queryOne).not.toHaveBeenCalled()
  })
})
