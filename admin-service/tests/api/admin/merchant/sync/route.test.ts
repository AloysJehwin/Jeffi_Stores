import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  withTransaction: vi.fn(),
}))

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAdmin: vi.fn(),
}))

vi.mock('@/lib/auth/scopes', () => ({
  hasScope: vi.fn(),
}))

vi.mock('@/lib/merchant/sync', () => ({
  isMerchantSyncRunning: vi.fn(async () => false),
  syncAllProductsToMerchant: vi.fn(),
  syncProductToMerchant: vi.fn(),
  sendSyncFailureEmail: vi.fn(),
  MerchantSyncInProgressError: class MerchantSyncInProgressError extends Error {
    constructor() {
      super('A Google Merchant sync is already running. Wait for it to finish.')
    }
  },
}))

const later = vi.hoisted(() => ({ jobs: [] as Array<() => Promise<unknown>>, record: vi.fn(async (_job: string, ok: boolean, error?: string) => ({ ok, error })) }))
vi.mock('@/lib/channels/route', () => ({ afterAnswer: async (job: () => Promise<unknown>) => void later.jobs.push(job) }))
vi.mock('@/lib/shared/cron-record', () => ({ recordCronRun: later.record }))

import { POST, GET } from '@admin/app/api/(admin)/admin/merchant/sync/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { isMerchantSyncRunning, syncAllProductsToMerchant, syncProductToMerchant, sendSyncFailureEmail, MerchantSyncInProgressError } from '@/lib/merchant/sync'

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockSyncAll = vi.mocked(syncAllProductsToMerchant)
const mockSyncOne = vi.mocked(syncProductToMerchant)
const mockSyncFailEmail = vi.mocked(sendSyncFailureEmail)

const admin = { adminId: 'a1', username: 'admin', role: 'super_admin', scopes: ['products'] }

/**
 * Build a POST NextRequest where happy-dom won't strip the `host` header.
 * happy-dom treats `host` as a forbidden header and silently drops it, which
 * makes isSameOriginRequest() return false immediately.  We work around this
 * by overriding `headers.get` on the constructed request so the route sees
 * the values it needs.
 */
function makePostReq(body: any = {}, extraHeaders: Record<string, string> = {}) {
  const req = new NextRequest('http://localhost/api/admin/merchant/sync', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
  const overrides: Record<string, string> = {
    host: 'localhost',
    origin: 'http://localhost',
    'x-requested-with': 'jeffi-admin',
    ...extraHeaders,
  }
  const originalGet = req.headers.get.bind(req.headers)
  Object.defineProperty(req, 'headers', {
    value: {
      get: (name: string) => {
        const lower = name.toLowerCase()
        if (lower in overrides) return overrides[lower] ?? null
        return originalGet(name)
      },
    },
    writable: false,
  })
  return req
}

function makeGetReq(headers: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/admin/merchant/sync', { headers })
}

beforeEach(() => {
  vi.clearAllMocks()
  process.env.CRON_SECRET = 'cron-secret-123'
})

describe('POST /api/admin/merchant/sync', () => {
  it('returns 403 when cross-origin (no origin/referer)', async () => {
    const req = new NextRequest('http://localhost/api/admin/merchant/sync', {
      method: 'POST',
      body: JSON.stringify({}),
      headers: { 'Content-Type': 'application/json' },
    })
    const res = await POST(req)
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.error).toMatch(/Cross-origin/)
  })

  it('returns 403 when x-requested-with header missing', async () => {
    const req = makePostReq({}, { 'x-requested-with': '' })
    const res = await POST(req)
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.error).toMatch(/Missing required header/)
  })

  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await POST(makePostReq())
    expect(res.status).toBe(401)
  })

  it('returns 403 when scope missing', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(false)
    const res = await POST(makePostReq())
    expect(res.status).toBe(403)
  })

  it('syncs single product when productId provided', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockSyncOne.mockResolvedValue(undefined)
    const res = await POST(makePostReq({ productId: 'prod-1' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.mode).toBe('single')
    expect(mockSyncOne).toHaveBeenCalledWith('prod-1')
  })

  it('syncs all products on full sync', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockSyncAll.mockResolvedValue({ synced: 10, errors: [] } as any)
    const res = await POST(makePostReq())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.mode).toBe('full')
    expect(mockSyncFailEmail).not.toHaveBeenCalled()
  })

  it('sends failure email when sync has errors', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    const result = { synced: 5, errors: ['product:p1 failed'] }
    mockSyncAll.mockResolvedValue(result as any)
    mockSyncFailEmail.mockResolvedValue(undefined)
    const res = await POST(makePostReq())
    expect(res.status).toBe(200)
    expect(mockSyncFailEmail).toHaveBeenCalledWith(result)
  })

  it('returns 500 when sync throws', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockSyncAll.mockRejectedValue(new Error('sync failed'))
    const res = await POST(makePostReq())
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('sync failed')
  })

  it('returns 409 without emailing when a sync is already running', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockSyncAll.mockRejectedValue(new MerchantSyncInProgressError())
    const res = await POST(makePostReq())
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.error).toMatch(/already running/)
    expect(body.inProgress).toBe(true)
    expect(mockSyncFailEmail).not.toHaveBeenCalled()
  })
})

describe('GET /api/admin/merchant/sync', () => {
  const nightly = async () => {
    later.jobs.length = 0
    const res = await GET(makeGetReq({ authorization: 'Bearer cron-secret-123' }))
    return { status: res.status, body: await res.json(), run: later.jobs[0] }
  }

  it('the cron waits 15 seconds at most; a longer sync goes on and records how it ended', async () => {
    const result = { synced: 22789, deleted: 1, errors: [{ sku: 'A', error: 'Missing or zero price' }] }
    let end = (_: any) => {}
    mockSyncAll.mockReturnValue(new Promise<any>(resolve => (end = resolve)))
    vi.useFakeTimers()
    const answer = nightly()
    await vi.advanceTimersByTimeAsync(15_000)
    vi.useRealTimers()
    const { status, body, run } = await answer
    expect([status, body]).toEqual([202, { started: true }])
    expect(mockAuth).not.toHaveBeenCalled()
    expect(later.record).not.toHaveBeenCalled()
    end(result)
    await run()
    expect(mockSyncFailEmail).toHaveBeenCalledWith(result)
    expect(later.record).toHaveBeenCalledWith('merchant_sync', true, undefined, { synced: 22789, deleted: 1, notSynced: 1 })
  })

  it('a sync that gets nothing through or breaks answers the cron as failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockSyncAll.mockResolvedValueOnce({ synced: 0, deleted: 0, errors: [{ sku: '__datasource__', error: 'invalid_grant' }] } as any)
    expect(await nightly()).toEqual({ status: 502, body: { ok: false, error: 'invalid_grant' }, run: undefined })
    expect(later.record).toHaveBeenCalledWith('merchant_sync', false, 'invalid_grant', { synced: 0, deleted: 0, notSynced: 1 })
    mockSyncAll.mockRejectedValueOnce(new Error('connect ETIMEDOUT'))
    expect((await nightly()).body).toEqual({ ok: false, error: 'connect ETIMEDOUT' })
  })

  it('a store without Google Merchant is no failure and gets no mail', async () => {
    mockSyncAll.mockResolvedValueOnce({ synced: 0, deleted: 0, errors: [{ sku: '__config__', error: 'Google Merchant is not connected' }] } as any)
    expect((await nightly()).status).toBe(200)
    expect(later.record).toHaveBeenCalledWith('merchant_sync', true, undefined, { skipped: 'Google Merchant is not connected' })
    expect(mockSyncFailEmail).not.toHaveBeenCalled()
  })

  it('leaves a sync that is still running alone', async () => {
    vi.mocked(isMerchantSyncRunning).mockResolvedValueOnce(true)
    expect(await nightly()).toEqual({ status: 200, body: { skipped: 'running' }, run: undefined })
  })

  it('returns 401 when no cron token and unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await GET(makeGetReq())
    expect(res.status).toBe(401)
  })

  it('returns 403 when no cron token and scope missing', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(false)
    const res = await GET(makeGetReq())
    expect(res.status).toBe(403)
  })

  it('syncs all for admin with products scope', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockSyncAll.mockResolvedValue({ synced: 7, errors: [] } as any)
    const res = await GET(makeGetReq())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.synced).toBe(7)
  })

  it('sends failure email when sync has errors', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    const result = { synced: 2, errors: ['p2 failed'] }
    mockSyncAll.mockResolvedValue(result as any)
    mockSyncFailEmail.mockResolvedValue(undefined)
    const res = await GET(makeGetReq())
    expect(res.status).toBe(200)
    expect(mockSyncFailEmail).toHaveBeenCalledWith(result)
  })

  it('returns 500 when sync throws', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockSyncAll.mockRejectedValue(new Error('network error'))
    const res = await GET(makeGetReq())
    expect(res.status).toBe(500)
  })

  it('returns 409 for an admin while a sync is running', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockSyncAll.mockRejectedValue(new MerchantSyncInProgressError())
    expect((await GET(makeGetReq())).status).toBe(409)
  })
})
