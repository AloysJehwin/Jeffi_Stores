import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ set: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ setRunAnnotation: m.set }))

import { PUT } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/runs/[runId]/annotation/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const RUN = '11111111-1111-4111-8111-111111111111'
const put = (body?: unknown, runId = RUN) => PUT(new NextRequest('http://localhost/x', { method: 'PUT', ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve({ runId }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.set.mockResolvedValue({ note: 'n', tags: ['vip'], by: 'admin:a1', at: 'now' })
})

describe('PUT /workflows/runs/[runId]/annotation', () => {
  it('gates on the write scope', async () => {
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await put({})).status).toBe(403)
    await put({})
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('saves the note and tags with the actor', async () => {
    const res = await put({ note: 'n', tags: ['vip'] })
    expect(await res.json()).toEqual({ annotation: { note: 'n', tags: ['vip'], by: 'admin:a1', at: 'now' } })
    expect(m.set).toHaveBeenCalledWith(RUN, { note: 'n', tags: ['vip'] }, { id: 'a1', label: 'admin:a1' })
  })

  it('400 on a bad id or body; the engine status when it throws', async () => {
    expect((await put({}, 'nope')).status).toBe(400)
    expect((await put()).status).toBe(400)
    expect((await put({ tags: 'x' })).status).toBe(400)
    expect((await put({ note: 'x'.repeat(2001) })).status).toBe(400)
    m.set.mockRejectedValueOnce(Object.assign(new Error('Run not found'), { status: 404 }))
    expect((await put({ note: 'x' })).status).toBe(404)
  })
})
