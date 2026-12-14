import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), planGate: vi.fn(), coverage: vi.fn(), startRun: vi.fn(), pauseResume: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/gtin-sync/coverage', () => ({ coverage: m.coverage }))
vi.mock('@/lib/gtin-sync/runs', () => ({ startRun: m.startRun, pauseResume: m.pauseResume }))

import { GET, POST, PATCH } from '@admin/app/api/(admin)/admin/products/barcodes/route'
import { BarcodeError } from '@/lib/gtin-sync/types'

const BRAND = '11111111-1111-4111-8111-111111111111'
const req = (method: string, body?: unknown) =>
  new NextRequest('https://acme.jeffistores.in/api/admin/products/barcodes', { method, body: body ? JSON.stringify(body) : undefined, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue({ adminId: 'a1', email: 'o@x.test', role: 'staff', scopes: ['products:read', 'products:write'] })
  m.planGate.mockResolvedValue({ allowed: true })
})

describe('products barcodes route', () => {
  it('GET needs products:read and returns coverage', async () => {
    m.coverage.mockResolvedValue({ brands: [], run: null, prefixes: [] })
    expect(await (await GET(req('GET'))).json()).toEqual({ brands: [], run: null, prefixes: [] })
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'products:read')
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(req('GET'))).status).toBe(403)
  })

  it('POST starts a run only with products:write', async () => {
    m.startRun.mockResolvedValue({ id: 'r1' })
    const res = await POST(req('POST', { mode: 'dry_run', brandId: BRAND }))
    expect(res.status).toBe(201)
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'products:write')
    expect(m.startRun).toHaveBeenCalledWith({ mode: 'dry_run', brandId: BRAND, by: 'o@x.test' })
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await POST(req('POST', { mode: 'apply' }))).status).toBe(403)
  })

  it('POST rejects a bad mode and answers 409 while a run is active', async () => {
    expect((await POST(req('POST', { mode: 'now' }))).status).toBe(400)
    m.startRun.mockRejectedValue(new BarcodeError('already', 409))
    expect((await POST(req('POST', { mode: 'apply' }))).status).toBe(409)
  })

  it('PATCH pauses and resumes, and validates its input', async () => {
    m.pauseResume.mockResolvedValue({ id: BRAND, status: 'paused' })
    expect((await PATCH(req('PATCH', { runId: BRAND, action: 'pause' }))).status).toBe(200)
    expect(m.pauseResume).toHaveBeenCalledWith(BRAND, 'pause')
    expect((await PATCH(req('PATCH', { runId: 'x', action: 'pause' }))).status).toBe(400)
    expect((await PATCH(req('PATCH', { runId: BRAND, action: 'stop' }))).status).toBe(400)
  })
})
