import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn() }))
vi.mock('@/lib/social/instagram-delete', () => {
  class InstagramDeleteError extends Error {
    constructor(message: string, public status = 400, public code?: string) {
      super(message)
    }
  }
  return { InstagramDeleteError, deleteInstagramPost: vi.fn() }
})

import { DELETE } from '@admin/app/api/(admin)/admin/social-posts/[id]/instagram/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { InstagramDeleteError, deleteInstagramPost } from '@/lib/social/instagram-delete'

const req = () => new NextRequest('http://localhost/api/admin/social-posts/p1/instagram', { method: 'DELETE' })
const ctx = { params: Promise.resolve({ id: 'p1' }) }
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(resolveTenantId).mockResolvedValue('t1')
})

describe('DELETE /api/admin/social-posts/[id]/instagram', () => {
  it('rejects unauthenticated and missing scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(deny(401))
    expect((await DELETE(req(), ctx)).status).toBe(401)
    vi.mocked(requireAdminScope).mockResolvedValueOnce(deny(403))
    expect((await DELETE(req(), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'social:write')
    expect(deleteInstagramPost).not.toHaveBeenCalled()
  })

  it('deletes the media for the caller store', async () => {
    vi.mocked(deleteInstagramPost).mockResolvedValue(undefined)
    const res = await DELETE(req(), ctx)
    expect(await res.json()).toEqual({ ok: true })
    expect(deleteInstagramPost).toHaveBeenCalledWith('t1', 'p1')
  })

  it('maps a delete error to its status and code', async () => {
    vi.mocked(deleteInstagramPost).mockRejectedValue(new InstagramDeleteError('Reconnect', 403, 'reconnect'))
    const res = await DELETE(req(), ctx)
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Reconnect', code: 'reconnect' })
  })

  it('rethrows unexpected errors', async () => {
    vi.mocked(deleteInstagramPost).mockRejectedValue(new Error('boom'))
    await expect(DELETE(req(), ctx)).rejects.toThrow('boom')
  })
})
