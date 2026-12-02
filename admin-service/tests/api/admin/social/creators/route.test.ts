import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn() }))
vi.mock('@/lib/social/creators', async () => {
  class CreatorsError extends Error {
    constructor(m: string, public status = 400) {
      super(m)
    }
  }
  return { CreatorsError, loadCreators: vi.fn(), runCreatorAction: vi.fn() }
})

import { GET, POST } from '@admin/app/api/(admin)/admin/social/creators/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { CreatorsError, loadCreators, runCreatorAction } from '@/lib/social/creators'

const get = () => new NextRequest('http://localhost/api/admin/social/creators')
const post = (body: unknown) =>
  new NextRequest('http://localhost/api/admin/social/creators', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(resolveTenantId).mockResolvedValue('t1')
  vi.mocked(loadCreators).mockResolvedValue({ instagram: {}, facebook: {} } as any)
  vi.mocked(runCreatorAction).mockResolvedValue({ ok: true, message: 'done' })
})

describe('GET /api/admin/social/creators', () => {
  it('requires social:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(deny(403))
    expect((await GET(get())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'social:read')
  })
  it('returns the overview for the tenant', async () => {
    expect((await GET(get())).status).toBe(200)
    expect(loadCreators).toHaveBeenCalledWith('t1')
  })
  it("serves the platform's own admin (no store id) through the platform connection", async () => {
    vi.mocked(resolveTenantId).mockResolvedValueOnce(null)
    expect((await GET(get())).status).toBe(200)
    expect(loadCreators).toHaveBeenCalledWith(null)
  })
})

describe('POST /api/admin/social/creators', () => {
  it('requires social:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(deny(403))
    expect((await POST(post({}))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'social:write')
  })
  it('rejects unknown network or action', async () => {
    expect((await POST(post({ network: 'x', action: 'approve' }))).status).toBe(400)
    expect((await POST(post({ network: 'instagram', action: 'nuke' }))).status).toBe(400)
  })
  it('runs the action', async () => {
    const body = { network: 'instagram', action: 'approve', username: 'maker' }
    const res = await POST(post(body))
    expect(await res.json()).toEqual({ ok: true, message: 'done' })
    expect(runCreatorAction).toHaveBeenCalledWith('t1', body)
  })
  it('maps errors to their status', async () => {
    vi.mocked(runCreatorAction).mockRejectedValueOnce(new CreatorsError('Reconnect', 409))
    expect((await POST(post({ network: 'facebook', action: 'remove' }))).status).toBe(409)
    vi.mocked(runCreatorAction).mockRejectedValueOnce(new Error('boom'))
    expect((await POST(post({ network: 'facebook', action: 'remove' }))).status).toBe(502)
  })
})
