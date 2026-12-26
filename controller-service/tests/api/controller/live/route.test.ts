import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenant: vi.fn(async () => ({ tenantId: 'flagship' })) }))
vi.mock('@/lib/live/feed', () => ({ subscribeLiveChanges: vi.fn() }))

import { GET } from '@controller/app/api/(controller)/controller/live/route'
import { requireController } from '@/lib/controller-auth/gate'
import { subscribeLiveChanges } from '@/lib/live/feed'

const req = () => new NextRequest('http://localhost/api/controller/live')

describe('GET /api/controller/live', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireController).mockResolvedValue({ userId: 'a1' } as any)
  })

  it('needs a controller session', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 401 }))
    expect((await GET(req())).status).toBe(401)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), null)
    expect(subscribeLiveChanges).not.toHaveBeenCalled()
  })

  it('names its release, then streams every store\'s changes, marking its own and the control plane\'s', async () => {
    vi.stubEnv('NEXT_PUBLIC_GIT_SHA', 'abc123')
    let push: (f: any) => void = () => {}
    const off = vi.fn()
    vi.mocked(subscribeLiveChanges).mockImplementation((_t, fn) => {
      push = fn
      return off
    })
    const res = await GET(req())
    expect(res.headers.get('content-type')).toContain('text/event-stream')
    expect(subscribeLiveChanges).toHaveBeenCalledWith('all', expect.any(Function))
    const reader = res.body!.getReader()
    const next = async () => JSON.parse(new TextDecoder().decode((await reader.read()).value).replace(/^data: /, ''))
    expect(await next()).toEqual({ kind: 'hello', release: 'abc123' })
    push({ kind: 'live', tenantId: 'flagship', tables: ['tenants'], at: 1 })
    expect(await next()).toEqual({ kind: 'live', tables: ['tenants'], at: 1, own: true })
    push({ kind: 'live', tenantId: 'control-plane', tables: ['wallets'], at: 2 })
    expect((await next()).own).toBe(true)
    push({ kind: 'live', tenantId: 'other', tables: ['orders'], at: 3 })
    expect((await next()).own).toBe(false)
    await reader.cancel()
    expect(off).toHaveBeenCalled()
    vi.unstubAllEnvs()
  })
})
