import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const auth = vi.hoisted(() => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => auth)
const lib = vi.hoisted(() => ({ syncCosts: vi.fn() }))
vi.mock('@controller/lib/costs/sync', () => lib)
const prices = vi.hoisted(() => ({ fillCallPrices: vi.fn() }))
vi.mock('@controller/lib/costs/call-prices', () => prices)
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => 'pool' }))

import { POST } from '@controller/app/api/(admin)/admin/ecom/billing/costs/sync/route'

const post = (body?: unknown) =>
  POST(new NextRequest('http://localhost/api/admin/ecom/billing/costs/sync', { method: 'POST', body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }))
const callsOk = { filled: 1, pending: 0, failed: [], skipped: [] }
const results = [{ source: 'aws', ok: true, rows: 3, dropped: 0, amount_inr: 100, range: { from: '2026-10-26', to: '2026-11-29' } }]

beforeEach(() => {
  vi.clearAllMocks()
  auth.requireAdminScope.mockResolvedValue({ adminId: 'a-1', role: 'administrator', scopes: [] })
  lib.syncCosts.mockResolvedValue(results)
  prices.fillCallPrices.mockResolvedValue(callsOk)
})

describe('POST /api/admin/ecom/billing/costs/sync', () => {
  it('asks for the billing write scope and passes the gate response through', async () => {
    auth.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    const res = await post({ source: 'aws' })
    expect(res.status).toBe(401)
    expect(auth.requireAdminScope.mock.calls[0][1]).toBe('ecom_billing:write')
    expect(lib.syncCosts).not.toHaveBeenCalled()
  })

  it('403s an admin who is not the platform administrator', async () => {
    auth.requireAdminScope.mockResolvedValue({ adminId: 'a-2', role: 'super_admin', scopes: ['ecom_billing:write'] })
    const res = await post({ source: 'aws' })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Insufficient permissions' })
    expect(lib.syncCosts).not.toHaveBeenCalled()
  })

  it.each([[{ source: 'manual' }], [{ source: 'oracle' }], [{ source: '' }], [{ source: null }], [{ source: 7 }], [{ source: 'AWS' }]])('400s an unknown source %#', async body => {
    const res = await post(body)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Unknown bill source' })
    expect(lib.syncCosts).not.toHaveBeenCalled()
  })

  it('syncs one named source', async () => {
    const res = await post({ source: 'azure' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ results })
    expect(lib.syncCosts).toHaveBeenCalledWith({ sources: ['azure'] })
    expect(prices.fillCallPrices).not.toHaveBeenCalled()
  })

  it.each([['aws'], ['azure'], ['anthropic'], ['twilio'], ['razorpay']])('accepts %s', async source => {
    expect((await post({ source })).status).toBe(200)
    expect(lib.syncCosts).toHaveBeenCalledWith({ sources: [source] })
  })

  it('syncs every configured source with an empty body, no body or a body that is not JSON', async () => {
    for (const body of [{}, undefined, 'not json']) {
      lib.syncCosts.mockClear()
      const res = await post(body)
      expect(res.status).toBe(200)
      expect(lib.syncCosts).toHaveBeenCalledWith({})
      expect((await res.json()).calls).toEqual(callsOk)
    }
    expect(prices.fillCallPrices).toHaveBeenCalledWith('pool')
  })

  it('reports a call-price failure in calls without failing the sync', async () => {
    prices.fillCallPrices.mockRejectedValue(new Error('db down'))
    const res = await post({})
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ results, calls: { error: 'db down' } })
  })

  it('returns the results even when a source failed', async () => {
    const failed = [{ source: 'aws', ok: false, error: 'boom', rows: 0, dropped: 0, amount_inr: 0, range: results[0].range }]
    lib.syncCosts.mockResolvedValue(failed)
    const res = await post({ source: 'aws' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ results: failed })
  })
})
