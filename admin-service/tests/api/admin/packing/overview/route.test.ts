import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/queue', () => ({ packQueue: vi.fn(), defaultWarehouseId: vi.fn() }))
vi.mock('@/lib/packing/holds', () => ({ holdList: vi.fn() }))
vi.mock('@/lib/packing/dispatch', () => ({ dispatchBoard: vi.fn() }))
import { GET } from '@admin/app/api/(admin)/admin/packing/overview/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { defaultWarehouseId, packQueue } from '@/lib/packing/queue'
import { holdList } from '@/lib/packing/holds'
import { dispatchBoard } from '@/lib/packing/dispatch'
const auth = vi.mocked(requireAdminScope)
const admin = { adminId: 'a1', role: 'admin', scopes: [], first_name: 'Pat', last_name: 'Packer' } as any
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const req = (url = 'http://localhost/api/admin/packing/overview') => new NextRequest(url, { method: 'GET' })

beforeEach(() => {
  vi.clearAllMocks()
  auth.mockResolvedValue(admin)
})

describe('GET /api/admin/packing/overview', () => {
  it('is refused without a session (401) or the packing:read scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await GET(req())).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await GET(req())).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:read')
  })

  it('counts the queue, holds and dispatch stages for the warehouse', async () => {
    vi.mocked(packQueue).mockResolvedValue([{ id: 'o1', isCod: true }, { id: 'o2', isCod: false }] as any)
    vi.mocked(holdList).mockResolvedValue([{ sessionId: 's1' }] as any)
    vi.mocked(dispatchBoard).mockResolvedValue([{ stage: 'packed' }, { stage: 'labelled' }, { stage: 'awaiting_pickup' }, { stage: 'handed_over' }] as any)
    const body = await (await GET(req('http://localhost/api/admin/packing/overview?warehouseId=w1'))).json()
    expect(body.counts).toEqual({ toPack: 2, onHold: 1, packed: 2, awaitingPickup: 1, handedOver: 1, cod: 1 })
    expect(body.queue).toHaveLength(2)
    expect(packQueue).toHaveBeenCalledWith('w1')
  })

  it('falls back to the default warehouse, and to zeros without one', async () => {
    vi.mocked(defaultWarehouseId).mockResolvedValue(null)
    const body = await (await GET(req())).json()
    expect(body.counts.toPack).toBe(0)
    expect(packQueue).not.toHaveBeenCalled()
  })
})
