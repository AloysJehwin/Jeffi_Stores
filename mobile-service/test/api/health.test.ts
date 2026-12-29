import { describe, it, expect, vi, beforeEach } from 'vitest'
import { resetProbes } from '@jeffi/tenancy/src/probes'
import { boot, dbQuery, resetFakes } from './harness'

vi.mock('fastify', async orig => (await import('./harness')).fastifyCapture(orig as any))
vi.mock('undici', async () => { const h = await import('./harness'); return { request: (...a: any[]) => h.undiciMock(...a) } })
vi.mock('@jeffi/tenancy', async () => { const h = await import('./harness'); return { mainPool: () => ({ query: h.dbQuery }) } })

beforeEach(() => resetFakes())

describe('GET /healthz and /api/health', () => {
  it('both answer ok without credentials and never touch the storefront', async () => {
    const app = await boot()
    for (const url of ['/healthz', '/api/health']) {
      const res = await app.inject({ method: 'GET', url })
      expect(res.statusCode).toBe(200)
      expect(res.json()).toEqual({ ok: true, service: 'mobile' })
    }
    const { undiciMock } = await import('./harness')
    expect(undiciMock).not.toHaveBeenCalled()
  })
})

describe('GET /readyz', () => {
  it('is open, pings the database and names only the failure code', async () => {
    const app = await boot()
    resetProbes()
    const ready = await app.inject({ method: 'GET', url: '/readyz' })
    expect(ready.statusCode).toBe(200)
    expect(ready.json()).toEqual({ status: 'ready', checks: { db: 'ok' } })
    expect(dbQuery).toHaveBeenCalledWith('SELECT 1')
    dbQuery.mockRejectedValue(Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), { code: 'ECONNREFUSED' }))
    resetProbes()
    const down = await app.inject({ method: 'GET', url: '/readyz' })
    expect(down.statusCode).toBe(503)
    expect(down.json()).toEqual({ status: 'not_ready', checks: { db: 'fail: ECONNREFUSED' } })
  })
})

describe('unknown routes', () => {
  it('404s with the not_found envelope', async () => {
    const res = await (await boot()).inject({ method: 'GET', url: '/v1/nope' })
    expect(res.statusCode).toBe(404)
    expect(res.json()).toEqual({ error: 'not_found', message: 'No such endpoint' })
  })

  it("says it in the app's language, keeping the code", async () => {
    const ta = (await import('../../../infra/shared/i18n/messages/ta/mobile.json')).default as { server: { notFound: string } }
    const res = await (await boot()).inject({ method: 'GET', url: '/v1/nope', headers: { 'accept-language': 'ta' } })
    expect(res.statusCode).toBe(404)
    expect(res.json()).toEqual({ error: 'not_found', message: ta.server.notFound })
  })
})
