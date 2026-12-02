import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn() }))
vi.mock('@/lib/social/instagram-dm', () => {
  class DmError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { DmError, loadDmThreads: vi.fn(), loadDmThread: vi.fn(), sendDm: vi.fn() }
})

import { GET, POST } from '@admin/app/api/(admin)/admin/social/messages/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { DmError, loadDmThread, loadDmThreads, sendDm } from '@/lib/social/instagram-dm'

const get = (qs = '') => new NextRequest(`http://localhost/api/admin/social/messages${qs}`)
const post = (body: unknown) =>
  new NextRequest('http://localhost/api/admin/social/messages', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(resolveTenantId).mockResolvedValue('t1')
  vi.mocked(loadDmThreads).mockResolvedValue({ state: 'ready', missingScopes: [], threads: [] })
})

describe('GET /api/admin/social/messages', () => {
  it('needs social:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(deny(403))
    expect((await GET(get())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'social:read')
  })

  it('lists conversations, passing a null tenant for the flagship', async () => {
    vi.mocked(resolveTenantId).mockResolvedValue(null)
    expect(await (await GET(get())).json()).toEqual({ state: 'ready', missingScopes: [], threads: [] })
    expect(loadDmThreads).toHaveBeenCalledWith(null)
  })

  it('reads one conversation and rejects a malformed id', async () => {
    vi.mocked(loadDmThread).mockResolvedValue({ id: 't_1' } as any)
    expect(await (await GET(get('?thread=t_1'))).json()).toEqual({ thread: { id: 't_1' } })
    expect(loadDmThread).toHaveBeenCalledWith('t1', 't_1')
    expect((await GET(get('?thread=../x'))).status).toBe(400)
  })

  it('maps lib errors to their status, anything else to 502', async () => {
    vi.mocked(loadDmThreads).mockRejectedValueOnce(new DmError('Reconnect', 409))
    expect((await GET(get())).status).toBe(409)
    vi.mocked(loadDmThreads).mockRejectedValueOnce(new Error('x'))
    expect((await GET(get())).status).toBe(502)
  })
})

describe('POST /api/admin/social/messages', () => {
  it('needs social:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(deny(403))
    expect((await POST(post({ threadId: 't_1', text: 'hi' }))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'social:write')
  })

  it('validates the body', async () => {
    expect((await POST(post({ threadId: 't_1', text: '  ' }))).status).toBe(400)
    expect((await POST(post({ text: 'hi' }))).status).toBe(400)
    expect(sendDm).not.toHaveBeenCalled()
  })

  it('sends the reply', async () => {
    vi.mocked(sendDm).mockResolvedValue({ messageId: 'mid1' })
    const res = await POST(post({ threadId: 't_1', text: ' hi ' }))
    expect(await res.json()).toEqual({ ok: true, messageId: 'mid1' })
    expect(sendDm).toHaveBeenCalledWith('t1', 't_1', 'hi')
  })

  it('surfaces the 24-hour window refusal', async () => {
    vi.mocked(sendDm).mockRejectedValue(new DmError('outside the 24-hour messaging window', 409))
    const res = await POST(post({ threadId: 't_1', text: 'hi' }))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain('24-hour')
  })
})
