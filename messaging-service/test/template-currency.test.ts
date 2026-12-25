// A store abroad reads the shared templates with its own currency sign; an Indian store reads them as stored.
import { describe, it, expect, vi, beforeEach } from 'vitest'

process.env.SERVICE_AUTH_SECRET = 'test-secret'
process.env.MESSAGING_DATABASE_URL = 'postgres://x'
process.env.SHORT_LINK_BASE = 'https://img.test'

vi.mock('../src/db.js', () => ({ db: { query: vi.fn(async () => ({ rows: [], rowCount: 0 })) }, one: vi.fn(async () => undefined) }))
vi.mock('@jeffi/wallet', () => ({ debit: vi.fn(), trueUp: vi.fn() }))
vi.mock('@jeffi/push', () => ({ sendPush: vi.fn(async () => []) }))
vi.mock('../src/send.js', () => ({
  sendMessage: vi.fn(),
  getMessage: vi.fn(async () => undefined),
  resolveTemplate: vi.fn(),
  systemVars: vi.fn(async () => ({ store_name: 'S' })),
  assertChannelOn: vi.fn(async () => {}),
  toApi: (m: any) => m,
  SendError: class SendError extends Error { constructor(public status: number, public code: string, msg: string, public details?: unknown) { super(msg) } },
}))
vi.mock('../src/templates.js', () => ({ listTemplates: vi.fn(async () => []), upsertTemplate: vi.fn(), archiveTemplate: vi.fn(), toApi: (t: any) => t }))
vi.mock('../src/templates-v2.js', async orig => ({
  ...(await orig<any>()),
  findBySlugWithDefaults: vi.fn(), findById: vi.fn(), listVersions: vi.fn(), listTemplatesWithDefaults: vi.fn(),
}))
vi.mock('../src/governance.js', () => ({
  getSettings: vi.fn(async () => ({ standard_templates: 'all', allowed: [], editing_enabled: true, review_required: false })),
  putSettings: vi.fn(), standardAllowed: () => true, assertCanEdit: vi.fn(),
  markReview: vi.fn(), reviewDecision: vi.fn(), reviewQueue: vi.fn(async () => []),
}))
vi.mock('../src/wa-approval.js', () => ({ submit: vi.fn(), syncTenant: vi.fn(), startApprovalSync: vi.fn() }))
vi.mock('../src/delivery.js', () => ({ applyStatus: vi.fn(), startDeliverySync: vi.fn() }))
vi.mock('../src/pools.js', () => ({ poolsForTenant: vi.fn(async () => ({ pool: { query: vi.fn() }, pools: { tenant: {}, platform: {} } })) }))
vi.mock('../src/media.js', () => ({ hostUrl: vi.fn(), hostMedia: vi.fn(), MediaError: class extends Error { constructor(public status: number, public code: string, m: string) { super(m) } } }))
vi.mock('@jeffi/tenancy', async orig => ({ ...(await orig<any>()), resolveServiceScope: vi.fn(async () => ({ tenantId: null, skipStoreTenants: false })), inScope: () => true, verifyLink: vi.fn(() => null), scopeSql: () => ({ sql: 'true', params: [] }), poolsForTenant: vi.fn() }))
vi.mock('@jeffi/bulk', () => ({
  createJob: vi.fn(), getJob: vi.fn(), listJobs: vi.fn(async () => ({ items: [] })), listItems: vi.fn(async () => ({ rows: [], next_cursor: null })),
  cancelJob: vi.fn(), retryJob: vi.fn(), jobToApi: (j: any) => j, startWorker: vi.fn(), BulkItemError: class extends Error {},
}))
const region = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('../src/store-settings.js', () => ({ storeRegion: vi.fn(async () => region.current), storeSettings: vi.fn() }))

import { signServiceToken } from '@jeffi/service-auth'
import { INDIA_REGION, defaultsForCountry } from '@jeffi/i18n'
import { app } from '../src/server'
import { storeRegion } from '../src/store-settings'
import * as tplv2 from '../src/templates-v2'

const PLATFORM = '00000000-0000-0000-0000-000000000000'
const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const auth = (claims = {}) => ({ authorization: `Bearer ${signServiceToken({ service: 'gateway', tenantId: 't1', ...claims })}` })
const standard = {
  family: { id: 'f1', slug: 'order_paid', name: 'Order paid', category: 'orders', description: null, tags: [], tenant_id: PLATFORM, space: 'store' },
  template: { id: 't1', channel: 'email', status: 'active' },
  variant: { id: 'v1', locale: 'en' },
  version: { id: 'ver1', version: 1, subject: 'Paid ₹{{total}}', preheader: 'You paid ₹{{amount}}', body: '<p>Total ₹{{total}}</p>', blocks: null, blocks_format: 'tiptap-html', variables: [], layout: 'store', created_at: '2026-05-01T00:00:00Z' },
}

describe('templates in the store currency', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(tplv2.findBySlugWithDefaults).mockResolvedValue(standard as any)
    vi.mocked(tplv2.findById).mockResolvedValue(standard as any)
    vi.mocked(tplv2.listVersions).mockResolvedValue([{ id: 'ver1', subject: 'Paid ₹{{total}}', preheader: null, body: '<p>Total ₹{{total}}</p>' }] as any)
    vi.mocked(tplv2.listTemplatesWithDefaults).mockResolvedValue([{ slug: 'order_paid', channel: 'email', source: 'platform', subject: 'Paid ₹{{total}}', body: '<p>Total ₹{{total}}</p>' }] as any)
  })

  it('gives a store abroad its own sign in a template, a list and the versions; India reads them as stored', async () => {
    region.current = INDIA_REGION
    const india = (await app.inject({ url: '/v2/templates/email/order_paid', headers: auth() })).json()
    expect(india.current_version).toMatchObject({ subject: 'Paid ₹{{total}}', preheader: 'You paid ₹{{amount}}', body: '<p>Total ₹{{total}}</p>' })
    const indiaList = (await app.inject({ url: '/v2/templates?with_body=1', headers: auth({ service: 'public-api' }) })).json()
    expect(indiaList.items[0]).toMatchObject({ subject: 'Paid ₹{{total}}', body: '<p>Total ₹{{total}}</p>' })

    region.current = GERMANY
    const de = (await app.inject({ url: '/v2/templates/email/order_paid', headers: auth() })).json()
    expect(de.current_version).toMatchObject({ subject: 'Paid €{{total}}', preheader: 'You paid €{{amount}}', body: '<p>Total €{{total}}</p>' })
    const list = (await app.inject({ url: '/v2/templates?with_body=1', headers: auth({ service: 'public-api' }) })).json()
    expect(list.items[0]).toMatchObject({ subject: 'Paid €{{total}}', body: '<p>Total €{{total}}</p>' })
    const versions = (await app.inject({ url: '/v2/templates/t1/versions', headers: auth() })).json()
    expect(versions.items[0]).toMatchObject({ subject: 'Paid €{{total}}', body: '<p>Total €{{total}}</p>' })
  })

  it('previews a store abroad with its own sign, a bare sample amount and samples known there', async () => {
    vi.mocked(tplv2.findBySlugWithDefaults).mockResolvedValue({
      ...standard,
      template: { id: 't2', channel: 'sms', status: 'active' },
      version: { ...standard.version, subject: null, preheader: null, body: 'Paid ₹{{total}}, {{first_name}}. {{product_name}} comes with {{courier}}', layout: 'none' },
    } as any)
    const preview = async () => (await app.inject({ method: 'POST', url: '/v2/templates/preview', headers: auth(), payload: { channel: 'sms', slug: 'order_paid' } })).json()
    region.current = GERMANY
    const res = await preview()
    expect(res.body).toBe('Paid €2,499.00, Alex. Classic Cotton Shirt comes with DHL')
    expect(res.missing).toEqual(['total', 'first_name', 'product_name', 'courier'])
    region.current = INDIA_REGION
    expect((await preview()).body).toContain('Priya. Classic Cotton Kurta comes with Delhivery')
  })

  it('keeps a template as stored when the region cannot be read', async () => {
    vi.mocked(storeRegion).mockRejectedValueOnce(new Error('store down'))
    const res = (await app.inject({ url: '/v2/templates/email/order_paid', headers: auth() })).json()
    expect(res.current_version.body).toBe('<p>Total ₹{{total}}</p>')
  })
})
