import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const t360 = vi.hoisted(() => ({ loadTenant360: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/tenant360', () => t360)

import { GET } from '@controller/app/api/(admin)/admin/ecom/support/tenants/[id]/route'

const get = (id = 't-1') => GET(new NextRequest(`http://localhost/api/admin/ecom/support/tenants/${id}`), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue({ controllerUserId: 'u1', name: 'Asha Team', email: null, role: 'support' })
  t360.loadTenant360.mockResolvedValue({ tenant: { id: 't-1' } })
})

describe('GET /support/tenants/[id]', () => {
  it('passes the gate refusal through', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(t360.loadTenant360).not.toHaveBeenCalled()
  })

  it('returns Tenant 360 behind the read scope', async () => {
    const res = await get()
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(await res.json()).toEqual({ tenant: { id: 't-1' } })
    expect(t360.loadTenant360).toHaveBeenCalledWith('t-1')
  })

  it('404s an unknown store', async () => {
    t360.loadTenant360.mockResolvedValue(null)
    expect((await get('nope')).status).toBe(404)
  })
})
