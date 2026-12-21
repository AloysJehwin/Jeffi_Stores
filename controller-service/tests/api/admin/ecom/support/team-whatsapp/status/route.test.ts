import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const num = vi.hoisted(() => ({ teamNumberStatus: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/team-whatsapp/number', () => num)

import { GET } from '@controller/app/api/(admin)/admin/ecom/support/team-whatsapp/status/route'

const admin = { controllerUserId: 'c-1', name: 'Asha', email: 'asha@jeffistores.in', role: 'support' }
const STATUS = { bound: true, number: '••••4479', provider: 'meta', pending: false, bindHref: '/providers/numbers#team' }

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  num.teamNumberStatus.mockResolvedValue(STATUS)
})

describe('GET /support/team-whatsapp/status', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest('http://localhost/x'))).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(num.teamNumberStatus).not.toHaveBeenCalled()
  })

  it('answers whether a team number is bound, masked', async () => {
    const res = await GET(new NextRequest('http://localhost/x'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(STATUS)
  })
})
