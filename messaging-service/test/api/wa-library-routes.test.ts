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
vi.mock('../../src/templates-v2.js', async orig => ({ ...(await orig<any>()), findById: vi.fn(), listTemplatesWithDefaults: vi.fn(async () => []), toApi: (t: any) => t }))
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
vi.mock('../../src/wa-library.js', () => ({
  listLibrary: vi.fn(async () => ({ total: 1, items: [{ slug: 'retail/back_in_stock' }] })),
  addLibrary: vi.fn(async () => ({ installed: 1, queued: 1, skipped: [] })),
  removeFromQueue: vi.fn(async () => ({ removed: 1 })),
}))

vi.mock('../../src/wa-meta.js', () => ({
  listStoreTemplates: vi.fn(async () => [{ slug: 'account/new_device_login', locale: 'en', status: 'approved' }, { slug: 'order/shipped', locale: 'hi', status: 'pending' }]),
  startMetaTemplateSync: vi.fn(),
}))

import { signServiceToken } from '@jeffi/service-auth'
import { app } from '../../src/server'
import * as lib from '../../src/wa-library'
import * as tplv2 from '../../src/templates-v2'
import * as meta from '../../src/wa-meta'

const auth = (claims = {}) => ({ authorization: `Bearer ${signServiceToken({ service: 'gateway', tenantId: 't1', internal: true, ...claims })}` })
const picks = { templates: [{ slug: 'retail/back_in_stock', locales: ['en'] }] }

describe('WhatsApp template library routes', () => {
  beforeEach(() => vi.clearAllMocks())

  it('reject a missing service token (401)', async () => {
    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      expect((await app.inject({ method, url: '/wa/library' })).statusCode).toBe(401)
    }
    expect(lib.listLibrary).not.toHaveBeenCalled()
  })

  it('are for the store admin only (403 without internal or in the api space)', async () => {
    for (const claims of [{ internal: false }, { space: 'api' }]) {
      expect((await app.inject({ method: 'GET', url: '/wa/library', headers: auth(claims) })).statusCode).toBe(403)
      expect((await app.inject({ method: 'POST', url: '/wa/library', headers: auth(claims), payload: picks })).statusCode).toBe(403)
      expect((await app.inject({ method: 'DELETE', url: '/wa/library', headers: auth(claims), payload: picks })).statusCode).toBe(403)
    }
    expect(lib.listLibrary).not.toHaveBeenCalled()
    expect(lib.addLibrary).not.toHaveBeenCalled()
    expect(lib.removeFromQueue).not.toHaveBeenCalled()
  })

  it('GET /wa/library lists for the caller tenant with the query', async () => {
    const res = await app.inject({ method: 'GET', url: '/wa/library?domain=retail&lang=hi', headers: auth() })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ total: 1, items: [{ slug: 'retail/back_in_stock' }] })
    expect(lib.listLibrary).toHaveBeenCalledWith('t1', { domain: 'retail', lang: 'hi' })
  })

  it('POST /wa/library adds the picks for the caller tenant', async () => {
    const res = await app.inject({ method: 'POST', url: '/wa/library', headers: auth({ tenantId: 't2' }), payload: picks })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ installed: 1, queued: 1, skipped: [] })
    expect(lib.addLibrary).toHaveBeenCalledWith('t2', picks, false)
  })

  it('tells the controller from the flagship store', async () => {
    const add = (claims = {}) => app.inject({ method: 'POST', url: '/wa/library', headers: auth({ tenantId: tplv2.PLATFORM_TENANT_ID, ...claims }), payload: picks })
    await add()
    await add({ standards: true })
    expect(vi.mocked(lib.addLibrary).mock.calls.slice(-2).map(c => c[2])).toEqual([false, true])
  })

  it('DELETE /wa/library takes picks off the queue', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/wa/library', headers: auth(), payload: picks })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ removed: 1 })
    expect(lib.removeFromQueue).toHaveBeenCalledWith('t1', picks)
  })

  it('maps a validation error to 400 and a failure to 500', async () => {
    const { ZodError } = await import('zod')
    vi.mocked(lib.addLibrary).mockRejectedValueOnce(new ZodError([]))
    expect((await app.inject({ method: 'POST', url: '/wa/library', headers: auth(), payload: {} })).statusCode).toBe(400)
    vi.mocked(lib.listLibrary).mockRejectedValueOnce(new Error('db'))
    expect((await app.inject({ method: 'GET', url: '/wa/library', headers: auth() })).statusCode).toBe(500)
  })

  it('GET /v2/templates marks each store WhatsApp template with its state on the Meta number', async () => {
    vi.mocked(tplv2.listTemplatesWithDefaults).mockResolvedValueOnce([
      { slug: 'account/new_device_login', channel: 'whatsapp', locale: 'en' },
      { slug: 'order/shipped', channel: 'whatsapp', locale: 'hi' },
      { slug: 'order/placed', channel: 'whatsapp' },
      { slug: 'welcome', channel: 'email' },
    ] as any)
    const res = await app.inject({ url: '/v2/templates', headers: auth() })
    expect(res.json().items).toEqual([
      { slug: 'account/new_device_login', channel: 'whatsapp', locale: 'en', meta_status: 'approved' },
      { slug: 'order/shipped', channel: 'whatsapp', locale: 'hi', meta_status: 'pending' },
      { slug: 'order/placed', channel: 'whatsapp', meta_status: null },
      { slug: 'welcome', channel: 'email' },
    ])
    expect(meta.listStoreTemplates).toHaveBeenCalledWith('t1')
  })

  it('GET /v2/templates leaves api-space lists and email-only lists alone', async () => {
    vi.mocked(tplv2.listTemplatesWithDefaults).mockResolvedValueOnce([{ slug: 's', channel: 'whatsapp' }] as any)
    expect((await app.inject({ url: '/v2/templates', headers: auth({ space: 'api' }) })).json().items).toEqual([{ slug: 's', channel: 'whatsapp' }])
    vi.mocked(tplv2.listTemplatesWithDefaults).mockResolvedValueOnce([{ slug: 'w', channel: 'email' }] as any)
    await app.inject({ url: '/v2/templates', headers: auth() })
    expect(meta.listStoreTemplates).not.toHaveBeenCalled()
  })
})
