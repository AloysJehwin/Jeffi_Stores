import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
const m = vi.hoisted(() => ({ rerun: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ rerunRun: m.rerun }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/runs/[runId]/rerun/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const RUN = '11111111-1111-4111-8111-111111111111'
const post = (body?: unknown, runId = RUN) => POST(new NextRequest('http://localhost/x', { method: 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve({ runId }) })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'administrator', scopes: [] } as any)
  vi.mocked(isPlatformAdmin).mockReturnValue(true)
  m.rerun.mockResolvedValue({ run: { id: 'r2' } })
})

describe('POST /workflows/runs/[runId]/rerun', () => {
  it('gates on the write scope', async () => {
    vi.mocked(isPlatformAdmin).mockReturnValueOnce(false)
    expect((await post({})).status).toBe(403)
    await post({})
    expect(requireAdminScope).toHaveBeenLastCalledWith(expect.anything(), 'ecom_outreach:write')
  })

  it('201 with the new run, passing the options and the actor', async () => {
    const res = await post({ fromNodeId: 'n1', version: 'latest' })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ run: { id: 'r2' } })
    expect(m.rerun).toHaveBeenCalledWith(RUN, { id: 'a1', label: 'admin:a1' }, { fromNodeId: 'n1', version: 'latest' })
    expect((await post()).status).toBe(201)
  })

  it('422 when skipped, the engine status when it throws, 400 on bad input', async () => {
    m.rerun.mockResolvedValueOnce({ skipped: 'not_published' })
    const r = await post({})
    expect(r.status).toBe(422)
    expect(await r.json()).toEqual({ error: 'Could not start the re-run: not_published', reason: 'not_published' })
    m.rerun.mockRejectedValueOnce(Object.assign(new Error('Run is still open'), { status: 409 }))
    expect((await post({})).status).toBe(409)
    expect((await post({ version: 'old' })).status).toBe(400)
    expect((await post({}, 'nope')).status).toBe(400)
  })

  it("409 with its own code when a re-run from the start would call them again, and no code on another conflict", async () => {
    m.rerun.mockRejectedValueOnce(Object.assign(new Error('This run already called them.'), { status: 409, code: 'already_called' }))
    const r = await post({})
    expect(r.status).toBe(409)
    expect(await r.json()).toEqual({ error: 'This run already called them.', code: 'already_called' })
    m.rerun.mockRejectedValueOnce(Object.assign(new Error('The run is still open; cancel it first'), { status: 409 }))
    const open = await post({})
    expect(open.status).toBe(409)
    expect(await open.json()).toEqual({ error: 'The run is still open; cancel it first' })
  })
})
