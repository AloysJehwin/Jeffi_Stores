import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/catalog/shelf', () => ({ listWarehouses: vi.fn() }))
vi.mock('@/lib/warehouses/warehouses', () => ({ createWarehouse: vi.fn() }))
vi.mock('@/lib/warehouses/routing', () => ({ recomputeOpenOrders: vi.fn().mockResolvedValue(0) }))

import { GET, POST } from '@admin/app/api/(admin)/admin/shelving/warehouses/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { listWarehouses } from '@/lib/catalog/shelf'
import { createWarehouse } from '@/lib/warehouses/warehouses'

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockListWarehouses = vi.mocked(listWarehouses)
const mockCreateWarehouse = vi.mocked(createWarehouse)

const adminPayload = { adminId: 'admin-1', username: 'testadmin', role: 'super_admin', scopes: ['inventory'] }

function makeRequest(method: string, body?: unknown) {
  return new NextRequest('http://localhost/api/admin/shelving/warehouses', {
    method,
    headers: { 'content-type': 'application/json', cookie: 'admin_sid=valid-token' },
    body: body ? JSON.stringify(body) : undefined,
  })
}

describe('GET /api/admin/shelving/warehouses', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await GET(makeRequest('GET'))
    expect(res.status).toBe(401)
    expect((await res.json()).error).toMatch(/unauthorized/i)
  })

  it('returns 403 when scope is missing', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(false)
    const res = await GET(makeRequest('GET'))
    expect(res.status).toBe(403)
    expect((await res.json()).error).toMatch(/forbidden/i)
  })

  it('returns warehouses list on success', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    const warehouses = [{ id: 'wh-1', name: 'Main Warehouse', code_locked: true }]
    mockListWarehouses.mockResolvedValue(warehouses as any)
    const res = await GET(makeRequest('GET'))
    expect(res.status).toBe(200)
    expect((await res.json()).warehouses).toEqual(warehouses)
  })

  it('returns 500 on DB error', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockListWarehouses.mockRejectedValue(new Error('DB failure'))
    const res = await GET(makeRequest('GET'))
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('DB failure')
  })
})

describe('POST /api/admin/shelving/warehouses', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
  })

  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await POST(makeRequest('POST', { name: 'WH', code: 'WH01' }))).status).toBe(401)
  })

  it('returns 403 when scope is missing', async () => {
    mockHasScope.mockReturnValue(false)
    expect((await POST(makeRequest('POST', { name: 'WH', code: 'WH01' }))).status).toBe(403)
  })

  it('returns 400 when name is missing', async () => {
    const res = await POST(makeRequest('POST', { code: 'WH01' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/name required/i)
  })

  it('returns 400 when code is missing', async () => {
    const res = await POST(makeRequest('POST', { name: 'Main WH' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/code required/i)
  })

  it('returns 400 when the code is too long', async () => {
    const res = await POST(makeRequest('POST', { name: 'Main WH', code: 'X'.repeat(21) }))
    expect(res.status).toBe(400)
    expect(mockCreateWarehouse).not.toHaveBeenCalled()
  })

  it('creates the warehouse through the warehouses lib, code exact, and returns 201', async () => {
    const warehouse = { id: 'wh-1', name: 'Main WH', code: 'WH01' }
    mockCreateWarehouse.mockResolvedValue({ ok: true, warehouse } as any)
    const res = await POST(makeRequest('POST', { name: ' Main WH ', code: 'WH01', address: '' }))
    expect(res.status).toBe(201)
    expect((await res.json()).warehouse).toEqual(warehouse)
    expect(mockCreateWarehouse).toHaveBeenCalledWith({ name: 'Main WH', code: 'WH01', address: null }, { exactCode: true })
  })

  it('passes the lib refusal through (taken code)', async () => {
    mockCreateWarehouse.mockResolvedValue({ ok: false, error: 'Warehouse code already exists', status: 409 })
    const res = await POST(makeRequest('POST', { name: 'Main WH', code: 'WH01' }))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/already exists/i)
  })

  it('returns 409 when the insert races on the unique code', async () => {
    mockCreateWarehouse.mockRejectedValue(Object.assign(new Error('pg error'), { code: '23505' }))
    expect((await POST(makeRequest('POST', { name: 'Main WH', code: 'WH01' }))).status).toBe(409)
  })

  it('returns 500 on unexpected DB error', async () => {
    mockCreateWarehouse.mockRejectedValue(new Error('Connection reset'))
    expect((await POST(makeRequest('POST', { name: 'Main WH', code: 'WH01' }))).status).toBe(500)
  })
})
