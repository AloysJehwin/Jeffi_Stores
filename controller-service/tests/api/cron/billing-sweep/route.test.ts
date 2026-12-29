import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const lib = vi.hoisted(() => ({ runBillingSweep: vi.fn() }))
vi.mock('@controller/lib/billing/sweep', () => lib)
const invoices = vi.hoisted(() => ({ issueHeldInvoices: vi.fn(async () => 0) }))
vi.mock('@/lib/billing/platform-invoice', () => invoices)

import { POST } from '@controller/app/api/(internal)/cron/billing-sweep/route'

const mock = lib.runBillingSweep
const call = (auth: string | null = 'Bearer test-cron-secret') =>
  POST(new NextRequest('http://localhost/api/cron/billing-sweep', { method: 'POST', headers: auth ? { authorization: auth } : {} }))

describe('POST /api/cron/billing-sweep', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('CRON_SECRET', 'test-cron-secret')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('rejects a missing secret', async () => {
    expect((await call(null)).status).toBe(401)
    expect(mock).not.toHaveBeenCalled()
    expect(invoices.issueHeldInvoices).not.toHaveBeenCalled()
  })

  it('rejects a wrong secret', async () => {
    expect((await call('Bearer nope')).status).toBe(401)
    expect(mock).not.toHaveBeenCalled()
  })

  it('rejects everything when CRON_SECRET is unset', async () => {
    vi.stubEnv('CRON_SECRET', '')
    expect((await call('Bearer ')).status).toBe(401)
  })

  it('runs the job with the right secret', async () => {
    mock.mockResolvedValue({ failed: [], done: 3 })
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ failed: [], done: 3, heldInvoices: 0 })
    expect(mock).toHaveBeenCalledTimes(1)
  })

  it('reports a failure', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mock.mockResolvedValue({ failed: ['trial'], done: 1 })
    const res = await call()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ failed: ['trial'], done: 1, heldInvoices: 0 })
  })

  it('sends the export invoices held for want of a letter each day, a failure there failing the run', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mock.mockResolvedValue({ failed: [], done: 1 })
    invoices.issueHeldInvoices.mockResolvedValueOnce(2)
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ failed: [], done: 1, heldInvoices: 2 })
    mock.mockResolvedValue({ failed: [], done: 1 })
    invoices.issueHeldInvoices.mockRejectedValueOnce(new Error('pool closed'))
    const failed = await call()
    expect(failed.status).toBe(500)
    expect(await failed.json()).toEqual({ failed: [{ what: 'invoices', error: 'pool closed' }], done: 1, heldInvoices: 0 })
  })

})
