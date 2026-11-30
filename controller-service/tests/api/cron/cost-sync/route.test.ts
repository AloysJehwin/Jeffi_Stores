import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const lib = vi.hoisted(() => ({ syncCosts: vi.fn() }))
vi.mock('@controller/lib/costs/sync', () => lib)

import { POST } from '@controller/app/api/(internal)/cron/cost-sync/route'

const mock = lib.syncCosts
const range = { from: '2026-10-26', to: '2026-11-29' }
const ok = { source: 'aws', ok: true, rows: 40, dropped: 0, amount_inr: 1200, range }
const call = (auth: string | null = 'Bearer test-cron-secret') =>
  POST(new NextRequest('http://localhost/api/cron/cost-sync', { method: 'POST', headers: auth ? { authorization: auth } : {} }))

describe('POST /api/cron/cost-sync', () => {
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
  })

  it('rejects a wrong secret', async () => {
    expect((await call('Bearer nope')).status).toBe(401)
    expect(mock).not.toHaveBeenCalled()
  })

  it('rejects everything when CRON_SECRET is unset', async () => {
    vi.stubEnv('CRON_SECRET', '')
    expect((await call('Bearer ')).status).toBe(401)
    expect(mock).not.toHaveBeenCalled()
  })

  it('syncs every source with the right secret', async () => {
    mock.mockResolvedValue([ok])
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ results: [ok] })
    expect(mock).toHaveBeenCalledTimes(1)
    expect(mock).toHaveBeenCalledWith()
  })

  it('answers 200 when a source was skipped as not set up', async () => {
    const skipped = { source: 'twilio', ok: false, skipped: 'Not set up: TWILIO_SID', rows: 0, dropped: 0, amount_inr: 0, range }
    mock.mockResolvedValue([ok, skipped])
    const res = await call()
    expect(res.status).toBe(200)
    expect((await res.json()).results).toHaveLength(2)
  })

  it('answers 500 with every result when a source failed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const failed = { source: 'azure', ok: false, error: 'boom', rows: 0, dropped: 0, amount_inr: 0, range }
    mock.mockResolvedValue([ok, failed])
    const res = await call()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ results: [ok, failed] })
    expect(warn).toHaveBeenCalledWith('[cost-sync] sources failed', ['azure: boom'])
  })
})
