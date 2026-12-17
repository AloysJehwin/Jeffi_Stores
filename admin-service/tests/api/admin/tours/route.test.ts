import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ getSiteControls: vi.fn() }))
vi.mock('@/lib/admin/tours/progress', () => ({
  getProgress: vi.fn(),
  setProgress: vi.fn(),
  resetProgress: vi.fn(),
  adminDates: vi.fn(),
}))

import { GET, POST, DELETE } from '@admin/app/api/(admin)/admin/tours/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { getProgress, setProgress, resetProgress, adminDates } from '@/lib/admin/tours/progress'

const admin = { adminId: 'a1', username: 'x', role: 'admin', scopes: [] }
const req = (method: string, body?: unknown) =>
  new NextRequest('http://localhost/api/admin/tours', { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })

beforeEach(() => {
  vi.mocked(requireAdminScope).mockResolvedValue(admin as never)
})

describe('/api/admin/tours', () => {
  it('refuses a caller who is not signed in', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(req('GET'))).status).toBe(401)
    expect((await POST(req('POST', {}))).status).toBe(401)
    expect((await DELETE(req('DELETE'))).status).toBe(401)
    expect(setProgress).not.toHaveBeenCalled()
    expect(resetProgress).not.toHaveBeenCalled()
  })

  it('GET returns own progress and whether auto-start applies', async () => {
    vi.mocked(getProgress).mockResolvedValue({ orders: { version: 1, status: 'completed' } })
    vi.mocked(adminDates).mockResolvedValue({ storeFirstAdminAt: new Date(), adminCreatedAt: new Date() })
    vi.mocked(getSiteControls).mockResolvedValue({ flags: { pageToursEnabled: true } } as never)
    const res = await GET(req('GET'))
    expect(getProgress).toHaveBeenCalledWith('a1')
    expect(await res.json()).toEqual({ progress: { orders: { version: 1, status: 'completed' } }, autoStart: true })
  })

  it('GET turns auto-start off when the Site controls switch is off', async () => {
    vi.mocked(getProgress).mockResolvedValue({})
    vi.mocked(adminDates).mockResolvedValue({ storeFirstAdminAt: new Date(), adminCreatedAt: new Date() })
    vi.mocked(getSiteControls).mockResolvedValue({ flags: { pageToursEnabled: false } } as never)
    expect((await (await GET(req('GET'))).json()).autoStart).toBe(false)
  })

  it('GET answers 500 when loading fails', async () => {
    vi.mocked(getProgress).mockRejectedValue(new Error('db'))
    vi.mocked(adminDates).mockResolvedValue({ storeFirstAdminAt: null, adminCreatedAt: null })
    vi.mocked(getSiteControls).mockResolvedValue({ flags: { pageToursEnabled: true } } as never)
    expect((await GET(req('GET'))).status).toBe(500)
  })

  it('POST saves for the signed-in admin only', async () => {
    const res = await POST(req('POST', { tourId: 'orders', version: 1, status: 'completed' }))
    expect(res.status).toBe(200)
    expect(setProgress).toHaveBeenCalledWith('a1', 'orders', 1, 'completed')
  })

  it("POST accepts the '*' opt-out only as dismissed", async () => {
    expect((await POST(req('POST', { tourId: '*', version: 1, status: 'dismissed' }))).status).toBe(200)
    expect((await POST(req('POST', { tourId: '*', version: 1, status: 'completed' }))).status).toBe(400)
  })

  it.each([
    ['unknown tour', { tourId: 'nope', version: 1, status: 'completed' }],
    ['bad version', { tourId: 'orders', version: 0, status: 'completed' }],
    ['bad status', { tourId: 'orders', version: 1, status: 'maybe' }],
    ['not json', 'oops'],
  ])('POST rejects %s', async (_n, body) => {
    expect((await POST(req('POST', body))).status).toBe(400)
    expect(setProgress).not.toHaveBeenCalled()
  })

  it('POST answers 500 when saving fails', async () => {
    vi.mocked(setProgress).mockRejectedValue(new Error('db'))
    expect((await POST(req('POST', { tourId: 'orders', version: 1, status: 'completed' }))).status).toBe(500)
  })

  it('DELETE resets this admin only', async () => {
    expect((await DELETE(req('DELETE'))).status).toBe(200)
    expect(resetProgress).toHaveBeenCalledWith('a1')
  })

  it('DELETE answers 500 when it fails', async () => {
    vi.mocked(resetProgress).mockRejectedValue(new Error('db'))
    expect((await DELETE(req('DELETE'))).status).toBe(500)
  })
})
