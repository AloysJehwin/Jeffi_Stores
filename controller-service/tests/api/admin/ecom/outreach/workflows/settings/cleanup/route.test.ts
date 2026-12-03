import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ cleanup: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/retention', () => ({ cleanupWorkflowData: m.cleanup }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/settings/cleanup/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const post = () => POST(new NextRequest('http://localhost/x', { method: 'POST' }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.cleanup.mockResolvedValue({ runs: 3, executions: 1, at: '2026-12-03T00:00:00.000Z' })
})

describe('POST /workflows/settings/cleanup', () => {
  it('gates on the write scope', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post()).status).toBe(401)
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await post()).status).toBe(403)
    expect(m.cleanup).not.toHaveBeenCalled()
  })

  it('forces a cleanup and returns the counts', async () => {
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ result: { runs: 3, executions: 1, at: '2026-12-03T00:00:00.000Z' } })
    expect(m.cleanup).toHaveBeenCalledWith({ force: true })
  })
})
