import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ list: vi.fn(), upsert: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/secrets', () => ({ listSecrets: m.list, upsertSecret: m.upsert, SECRET_NAME: /^[A-Z][A-Z0-9_]{0,63}$/ }))

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/secrets/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const post = (body: unknown) => POST(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(body) }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.list.mockResolvedValue([{ id: 's1', name: 'API_KEY' }])
  m.upsert.mockResolvedValue({ id: 's1', name: 'API_KEY' })
})

describe('GET/POST /workflows/secrets', () => {
  it('gates reads on :read and writes on :write', async () => {
    await GET(new NextRequest('http://localhost/x'))
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:read')
    await post({ name: 'API_KEY', value: 'v' })
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await post({ name: 'API_KEY', value: 'v' })).status).toBe(403)
  })

  it('lists, and creates without echoing the value', async () => {
    expect(await (await GET(new NextRequest('http://localhost/x'))).json()).toEqual({ secrets: [{ id: 's1', name: 'API_KEY' }] })
    const res = await post({ name: 'API_KEY', value: 'hunter2' })
    expect(res.status).toBe(201)
    expect(JSON.stringify(await res.json())).not.toContain('hunter2')
    expect(m.upsert).toHaveBeenCalledWith('API_KEY', 'hunter2', { id: 'a1', label: 'admin:a1' })
  })

  it('refuses a bad name or an empty value', async () => {
    expect((await post({ name: 'lower', value: 'v' })).status).toBe(400)
    expect((await post({ name: 'API_KEY', value: '' })).status).toBe(400)
    expect((await post({ name: 'API_KEY' })).status).toBe(400)
    expect(m.upsert).not.toHaveBeenCalled()
  })
})
