import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/support/http', () => ({ adminFor: vi.fn() }))
vi.mock('@/lib/support/inbox/assign', () => ({ listAgents: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/support/agents/route'
import { adminFor } from '@/lib/support/http'
import { listAgents } from '@/lib/support/inbox/assign'

const req = () => new NextRequest('http://localhost/api/admin/support/agents')
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(adminFor).mockResolvedValue({ adminId: 'a1' } as any)
})

describe('GET /api/admin/support/agents', () => {
  it('rejects unauthenticated and missing customers:read', async () => {
    vi.mocked(adminFor).mockResolvedValueOnce(deny(401))
    expect((await GET(req())).status).toBe(401)
    vi.mocked(adminFor).mockResolvedValueOnce(deny(403))
    expect((await GET(req())).status).toBe(403)
    expect(adminFor).toHaveBeenCalledWith(expect.anything(), 'customers:read')
    expect(listAgents).not.toHaveBeenCalled()
  })

  it('returns the team', async () => {
    vi.mocked(listAgents).mockResolvedValue([{ adminId: 'a1', name: 'Asha' }] as any)
    expect(await (await GET(req())).json()).toEqual({ agents: [{ adminId: 'a1', name: 'Asha' }] })
  })

  it('reports a failure readably', async () => {
    vi.mocked(listAgents).mockRejectedValue(new Error('db'))
    const res = await GET(req())
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBeTruthy()
  })
})
