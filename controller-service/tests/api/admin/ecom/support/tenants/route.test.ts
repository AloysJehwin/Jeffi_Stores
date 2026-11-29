import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const store = vi.hoisted(() => ({ searchTenants: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/store', () => store)

import { GET } from '@controller/app/api/(admin)/admin/ecom/support/tenants/route'

const get = (qs = '') => GET(new NextRequest(`http://localhost/api/admin/ecom/support/tenants${qs}`))

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue({ adminId: 'a-1', controllerUserId: null, name: 'Asha Team', email: 'admin@jeffistores.in', scopes: [] })
  store.searchTenants.mockResolvedValue([{ id: 't-1' }])
})

describe('GET /support/tenants', () => {
  it('passes the gate refusal through', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(store.searchTenants).not.toHaveBeenCalled()
  })

  it('searches with an empty q by default', async () => {
    const res = await get()
    expect(await res.json()).toEqual({ tenants: [{ id: 't-1' }] })
    expect(store.searchTenants).toHaveBeenCalledWith('')
  })

  it('trims q and caps it at 80 chars', async () => {
    await get('?q=%20acme%20')
    expect(store.searchTenants).toHaveBeenLastCalledWith('acme')
    await get(`?q=${'y'.repeat(200)}`)
    expect(store.searchTenants).toHaveBeenLastCalledWith('y'.repeat(80))
  })
})
