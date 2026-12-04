import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ run: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/worker', () => ({ runWorker: h.run }))

import { GET } from '@controller/app/api/(internal)/internal/workflows/worker/route'

const call = (auth: string | null = 'Bearer test-cron-secret') =>
  GET(new NextRequest('http://localhost/api/internal/workflows/worker', { headers: auth ? { authorization: auth } : {} }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('CRON_SECRET', 'test-cron-secret')
})
afterEach(() => vi.unstubAllEnvs())

describe('GET /api/internal/workflows/worker', () => {
  it('401s a missing or wrong secret without working', async () => {
    expect((await call(null)).status).toBe(401)
    expect((await call('Bearer nope')).status).toBe(401)
    expect(h.run).not.toHaveBeenCalled()
  })

  it('answers with the worker report', async () => {
    const report = { claimed: 2, advanced: 2, failed: 0, lagSeconds: 3, phases: {} }
    h.run.mockResolvedValue(report)
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(report)
  })

  it('500s with the message when the worker throws', async () => {
    h.run.mockRejectedValue(new Error('boom'))
    const res = await call()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'boom' })
  })
})
