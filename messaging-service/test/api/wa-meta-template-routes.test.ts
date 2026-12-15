import { describe, it, expect, vi, beforeEach } from 'vitest'

process.env.SERVICE_AUTH_SECRET = 'test-secret'
process.env.MESSAGING_DATABASE_URL = 'postgres://x'

vi.mock('../../src/db.js', () => ({ db: { query: vi.fn(async () => ({ rows: [], rowCount: 0 })) }, one: vi.fn(async () => undefined) }))
vi.mock('@jeffi/wallet', () => ({ debit: vi.fn(), trueUp: vi.fn() }))
vi.mock('@jeffi/push', () => ({ sendPush: vi.fn(async () => []) }))
vi.mock('../../src/send.js', () => ({
  sendMessage: vi.fn(), getMessage: vi.fn(), resolveTemplate: vi.fn(), systemVars: vi.fn(), assertChannelOn: vi.fn(),
  toApi: (m: any) => m,
  SendError: class SendError extends Error { constructor(public status: number, public code: string, msg: string, public details?: unknown) { super(msg) } },
}))
vi.mock('../../src/templates.js', () => ({ listTemplates: vi.fn(), upsertTemplate: vi.fn(), archiveTemplate: vi.fn(), toApi: (t: any) => t }))
vi.mock('../../src/templates-v2.js', async orig => ({ ...(await orig<any>()), findById: vi.fn(), toApi: (t: any) => t }))
vi.mock('../../src/governance.js', () => ({
  getSettings: vi.fn(async () => ({ editing_enabled: true, review_required: false })),
  putSettings: vi.fn(), standardAllowed: () => true, assertCanEdit: vi.fn(), markReview: vi.fn(), reviewDecision: vi.fn(), reviewQueue: vi.fn(),
}))
vi.mock('../../src/delivery.js', () => ({ applyStatus: vi.fn(), startDeliverySync: vi.fn() }))
vi.mock('../../src/pools.js', () => ({ poolsForTenant: vi.fn(async () => ({ pool: { query: vi.fn() }, pools: {} })) }))
vi.mock('../../src/media.js', () => ({ hostUrl: vi.fn(), hostMedia: vi.fn(), MediaError: class extends Error {} }))
vi.mock('@jeffi/tenancy', async orig => ({ ...(await orig<any>()), resolveServiceScope: vi.fn(async () => ({ tenantId: null, skipStoreTenants: false })), inScope: () => true, verifyLink: vi.fn(() => null), scopeSql: () => ({ sql: 'true', params: [] }) }))
vi.mock('@jeffi/bulk', () => ({
  createJob: vi.fn(), getJob: vi.fn(), listJobs: vi.fn(), listItems: vi.fn(), cancelJob: vi.fn(), retryJob: vi.fn(), jobToApi: (j: any) => j, startWorker: vi.fn(), BulkItemError: class extends Error {},
}))
vi.mock('../../src/wa-meta.js', () => ({
  submitStoreTemplates: vi.fn(async () => undefined),
  syncStoreTemplates: vi.fn(async () => [{ slug: 'order/shipped', locale: 'en', status: 'approved' }]),
  listStoreTemplates: vi.fn(async () => [{ slug: 'order/shipped', locale: 'en', status: 'pending' }]),
  inboxTemplates: vi.fn(async () => ({ provider: 'meta', templates: [{ slug: 'order/shipped', approved: true }] })),
  startMetaTemplateSync: vi.fn(),
}))

import { signServiceToken } from '@jeffi/service-auth'
import { app } from '../../src/server'
import * as meta from '../../src/wa-meta'

const auth = (claims = {}) => ({ authorization: `Bearer ${signServiceToken({ service: 'gateway', tenantId: 't1', ...claims })}` })
const routes: Array<[string, string]> = [['POST', '/wa/meta/templates/sync'], ['GET', '/wa/meta/templates'], ['GET', '/wa/inbox-templates']]

describe('WhatsApp Meta template routes', () => {
  beforeEach(() => vi.clearAllMocks())

  it('reject a missing or bad service token (401)', async () => {
    for (const [method, url] of routes) {
      expect((await app.inject({ method: method as any, url })).statusCode).toBe(401)
      expect((await app.inject({ method: method as any, url, headers: { authorization: 'Bearer nope' } })).statusCode).toBe(401)
    }
    expect(meta.syncStoreTemplates).not.toHaveBeenCalled()
  })

  it('POST /wa/meta/templates/sync submits then syncs for the caller tenant', async () => {
    const res = await app.inject({ method: 'POST', url: '/wa/meta/templates/sync', headers: auth() })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ templates: [{ slug: 'order/shipped', locale: 'en', status: 'approved' }] })
    expect(meta.submitStoreTemplates).toHaveBeenCalledWith('t1')
    expect(meta.syncStoreTemplates).toHaveBeenCalledWith('t1')
  })

  it('POST /wa/meta/templates/sync returns 500 and skips the sync when the submit fails', async () => {
    vi.mocked(meta.submitStoreTemplates).mockRejectedValueOnce(new Error('meta down'))
    const res = await app.inject({ method: 'POST', url: '/wa/meta/templates/sync', headers: auth() })
    expect(res.statusCode).toBe(500)
    expect(meta.syncStoreTemplates).not.toHaveBeenCalled()
  })

  it('GET /wa/meta/templates lists the tenant templates', async () => {
    const res = await app.inject({ method: 'GET', url: '/wa/meta/templates', headers: auth({ tenantId: 't2' }) })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ templates: [{ slug: 'order/shipped', locale: 'en', status: 'pending' }] })
    expect(meta.listStoreTemplates).toHaveBeenCalledWith('t2')
  })

  it('GET /wa/meta/templates returns 500 when the listing fails', async () => {
    vi.mocked(meta.listStoreTemplates).mockRejectedValueOnce(new Error('db'))
    expect((await app.inject({ method: 'GET', url: '/wa/meta/templates', headers: auth() })).statusCode).toBe(500)
  })

  it('GET /wa/inbox-templates returns the provider and sendable templates', async () => {
    const res = await app.inject({ method: 'GET', url: '/wa/inbox-templates', headers: auth() })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ provider: 'meta', templates: [{ slug: 'order/shipped', approved: true }] })
    expect(meta.inboxTemplates).toHaveBeenCalledWith('t1', 'customer')
    await app.inject({ method: 'GET', url: '/wa/inbox-templates?audience=inbox', headers: auth() })
    expect(meta.inboxTemplates).toHaveBeenLastCalledWith('t1', 'inbox')
  })

  it('GET /wa/inbox-templates returns 500 when the lookup fails', async () => {
    vi.mocked(meta.inboxTemplates).mockRejectedValueOnce(new Error('boom'))
    expect((await app.inject({ method: 'GET', url: '/wa/inbox-templates', headers: auth() })).statusCode).toBe(500)
  })
})
