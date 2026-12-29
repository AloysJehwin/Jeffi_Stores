import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../src/db.js', () => ({ db: { query: vi.fn() } }))
vi.mock('../src/pools.js', () => ({ poolsForTenant: vi.fn() }))
vi.mock('../src/leader.js', () => ({ onlyLeader: (run: () => unknown) => run }))
vi.mock('../src/providers/policy.js', () => ({ messagingProvider: vi.fn(async () => 'twilio') }))
vi.mock('../src/providers/senders.js', () => ({ tenantSender: vi.fn() }))
vi.mock('../src/providers/meta.js', () => ({ createTemplate: vi.fn(), listTemplates: vi.fn(), uploadTemplateSample: vi.fn() }))
vi.mock('../src/templates-v2.js', async orig => ({ ...(await orig<any>()), listTemplatesWithDefaults: vi.fn(), approvedOn: vi.fn() }))

import { db } from '../src/db'
import { poolsForTenant } from '../src/pools'
import { messagingProvider } from '../src/providers/policy'
import { tenantSender } from '../src/providers/senders'
import * as meta from '../src/providers/meta'
import * as tpl from '../src/templates-v2'
import { AUTO_SUBMIT_BATCH, FAILED_RETRY_MS, inboxCatalog, inboxTemplates, numberCatalog, storeCatalog, listStoreTemplates, startMetaTemplateSync, submitStoreTemplates, syncStoreTemplates } from '../src/wa-meta'

const sender = { provider: 'meta', config: { access_token: 't', waba_id: 'w', phone_number_id: 'p' } }
let rows: any[]
let writes: any[][]
const pool = {
  query: vi.fn(async (sql: string, params: any[] = []) => {
    if (sql.startsWith('SELECT')) return { rows }
    writes.push([sql.trim().split(/\s+/).slice(0, 2).join(' '), params])
    return { rows: [] }
  }),
}
const rowFor = (e: any, over: any = {}) => ({ slug: e.slug, locale: e.locale ?? 'en', meta_name: 'x_v1', status: 'approved', body: e.body, meta_template_id: null, category: 'UTILITY', ...over })
const inserts = () => writes.filter(w => w[0] === 'INSERT INTO')

beforeEach(() => {
  rows = []; writes = []
  vi.mocked(meta.createTemplate).mockReset().mockResolvedValue({ id: 'm1', status: 'PENDING' })
  vi.mocked(meta.listTemplates).mockReset().mockResolvedValue([])
  vi.mocked(meta.uploadTemplateSample).mockReset().mockResolvedValue('HANDLE')
  vi.mocked(tenantSender).mockReset().mockResolvedValue(sender as any)
  vi.mocked(poolsForTenant).mockReset().mockResolvedValue({ pools: { tenant: pool } } as any)
  vi.mocked(messagingProvider).mockReset().mockResolvedValue('twilio')
  marked()
})
// The standards' marks in the flagship DB (template.stores).
const marked = (...list: any[]) => vi.mocked(db.query).mockReset().mockResolvedValue({ rows: list } as any)
const mark = (slug: string, stores: string, over: any = {}) => ({ slug, name: slug, category: 'transactional', tags: [], stores, published_at: null, locale: 'en', meta_category: 'UTILITY', approved: true, body: null, blocks: null, ...over })
const later = (slug: string, over: any = {}) => mark(slug, 'published', { published_at: '2026-12-30T00:00:00Z', body: 'Eid Mubarak {{1}}, our shop is open today.\n— from {{brand_name}} team', blocks: { variables: { 1: 'Asha' } }, ...over })

describe('numberCatalog', () => {
  it('a store\'s number gets what the controller has marked: nothing it keeps, and what it gave out later once Meta approved it', async () => {
    const all = storeCatalog('t1').map(t => t.slug)
    expect((await numberCatalog('t1')).map(t => t.slug)).toEqual(all)
    marked(mark('order/shipped', 'withdrawn'), mark('owner/welcome', 'published'), mark('ops/daily_digest', 'private'), later('festive/eid'), later('festive/new', { approved: false }))
    const got = (await numberCatalog('t1')).map(t => t.slug)
    expect(got).not.toContain('order/shipped')
    expect(got).not.toContain('ops/daily_digest')
    expect(got).toEqual(expect.arrayContaining(['order/confirmed', 'owner/welcome', 'festive/eid']))
    expect(got).not.toContain('festive/new')
  })

  it('the platform\'s own number gets the whole catalog whatever the marks say', async () => {
    marked(mark('ops/daily_digest', 'private'))
    const own = await numberCatalog(tpl.PLATFORM_TENANT_ID)
    expect(own).toEqual(storeCatalog(tpl.PLATFORM_TENANT_ID))
    expect(own.map(t => t.slug)).toEqual(expect.arrayContaining(['ops/daily_digest', 'outreach/claim']))
  })

  it('submits a template given out later with its text and sample', async () => {
    marked(later('festive/eid'))
    rows = storeCatalog('t1').map(e => rowFor(e))
    expect(await submitStoreTemplates('t1')).toEqual([{ slug: 'festive/eid', status: 'pending' }])
    const def = vi.mocked(meta.createTemplate).mock.calls[0][1] as any
    expect(def).toMatchObject({ name: 'festive_eid_v1', category: 'UTILITY', language: 'en' })
    expect(JSON.stringify(def.components)).toContain('Asha')
  })
})

describe('listStoreTemplates', () => {
  it('returns the tenant rows', async () => {
    rows = [{ slug: 'a' }]
    expect(await listStoreTemplates('t1')).toEqual([{ slug: 'a' }])
  })
  it('treats a missing table as no rows but rethrows other errors', async () => {
    pool.query.mockRejectedValueOnce(Object.assign(new Error('nope'), { code: '42P01' }))
    expect(await listStoreTemplates('t1')).toEqual([])
    pool.query.mockRejectedValueOnce(new Error('boom'))
    await expect(listStoreTemplates('t1')).rejects.toThrow('boom')
  })
})

describe('submitStoreTemplates', () => {
  it('rejects when the sender is not a Meta one', async () => {
    vi.mocked(tenantSender).mockResolvedValue({ provider: 'twilio' } as any)
    await expect(submitStoreTemplates('t1')).rejects.toMatchObject({ status: 409, code: 'no_meta_sender' })
  })

  it('submits every store template, uploading each header sample kind once', async () => {
    const res = await submitStoreTemplates('t1')
    const cat = storeCatalog('t1')
    expect(res).toHaveLength(cat.length)
    expect(res.every(r => r.status === 'pending')).toBe(true)
    expect(inserts()).toHaveLength(cat.length)
    const kinds = vi.mocked(meta.uploadTemplateSample).mock.calls.map(c => c[2])
    expect(kinds.length).toBeGreaterThan(0)
    expect(new Set(kinds).size).toBe(kinds.length)
    const withHeader = vi.mocked(meta.createTemplate).mock.calls.filter(c => (c[1] as any).components.some((x: any) => x.type === 'HEADER'))
    expect(withHeader.length).toBeGreaterThan(kinds.length)
    expect((withHeader[0][1] as any).components[0].example.header_handle).toEqual(['HANDLE'])
  })

  it('skips templates that already have a live row', async () => {
    rows = storeCatalog('t1').map(e => rowFor(e))
    expect(await submitStoreTemplates('t1')).toEqual([])
    expect(meta.createTemplate).not.toHaveBeenCalled()
  })

  it('retries a failed row as is, and a rejected row with a changed body as the next version', async () => {
    const cat = storeCatalog('t1')
    rows = cat.map(e => rowFor(e))
    rows[0] = rowFor(cat[0], { status: 'rejected', body: 'old body', meta_name: 'name_v1' })
    rows[1] = rowFor(cat[1], { status: 'failed', meta_name: 'other_v3' })
    rows[2] = rowFor(cat[2], { status: 'rejected' })
    const res = await submitStoreTemplates('t1')
    expect(res.map(r => r.slug).sort()).toEqual([cat[0].slug, cat[1].slug].sort())
    const names = vi.mocked(meta.createTemplate).mock.calls.map(c => (c[1] as any).name)
    expect(names.find(n => n.endsWith('_v2'))).toBeTruthy()
    expect(names.find(n => n.endsWith('_v3'))).toBeTruthy()
  })

  it('adopts the WABA state when the name already exists there', async () => {
    const cat = storeCatalog('t1')
    rows = cat.slice(1).map(e => rowFor(e))
    vi.mocked(meta.createTemplate).mockRejectedValue(new Error('Template name already in use'))
    vi.mocked(meta.listTemplates).mockImplementation(async () => [{ id: '77', name: `${cat[0].slug.toLowerCase().replace(/[^a-z0-9_]+/g, '_')}_v1`, language: 'en', status: 'REJECTED', category: 'UTILITY', rejected_reason: 'INCORRECT_CATEGORY' }])
    const res = await submitStoreTemplates('t1')
    expect(res).toEqual([{ slug: cat[0].slug, status: 'rejected' }])
    expect(inserts()[0][1]).toEqual(expect.arrayContaining(['77', 'INCORRECT_CATEGORY', 'rejected']))
  })

  it('records the row as failed when the name exists but is not listed, or Meta errors', async () => {
    const cat = storeCatalog('t1')
    rows = cat.slice(2).map(e => rowFor(e))
    vi.mocked(meta.createTemplate).mockRejectedValueOnce(new Error('same name'))
    vi.mocked(meta.createTemplate).mockRejectedValueOnce(new Error('x'.repeat(600)))
    const res = await submitStoreTemplates('t1')
    expect(res[0]).toMatchObject({ slug: cat[0].slug, status: 'failed', reason: 'same name' })
    expect(res[1].status).toBe('failed')
    expect(res[1].reason).toHaveLength(500)
    expect(inserts().every(w => w[1].includes('failed'))).toBe(true)
  })

  it('takes the category Meta reports and a NONE rejection as no reason', async () => {
    const cat = storeCatalog('t1')
    rows = cat.slice(1).map(e => rowFor(e))
    vi.mocked(meta.createTemplate).mockRejectedValue(new Error('name in use'))
    vi.mocked(meta.listTemplates).mockImplementation(async () => [{ id: '5', name: `${cat[0].slug.toLowerCase().replace(/[^a-z0-9_]+/g, '_')}_v1`, language: 'en', status: 'APPROVED', rejected_reason: 'NONE' }])
    await submitStoreTemplates('t1')
    const params = inserts()[0][1]
    expect(params[5]).toBe('approved')
    expect(params[7]).toBeNull()
  })
})

describe('submitStoreTemplates, the periodic sync', () => {
  const platform = tpl.PLATFORM_TENANT_ID
  const names = () => vi.mocked(meta.createTemplate).mock.calls.map(c => (c[1] as any).name as string)
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

  it('submits what the WABA has no row for, one batch at a time, outreach and workflow templates first', async () => {
    const res = await submitStoreTemplates(platform, { auto: true })
    expect(res).toHaveLength(AUTO_SUBMIT_BATCH)
    const first = new Set(storeCatalog(platform).filter(t => t.tags?.includes('outreach') || t.tags?.includes('workflows')).map(t => t.slug))
    expect(res.every(r => first.has(r.slug))).toBe(true)
    expect(res.map(r => r.slug)).toContain('outreach/preview_ready')
  })

  it('the next run takes the entries still missing', async () => {
    const done = (await submitStoreTemplates(platform, { auto: true })).map(r => r.slug)
    rows = storeCatalog(platform).filter(t => done.includes(t.slug)).map(e => rowFor(e, { status: 'pending' }))
    const next = (await submitStoreTemplates(platform, { auto: true })).map(r => r.slug)
    expect(next.length).toBeGreaterThan(0)
    expect(next.filter(s => done.includes(s))).toEqual([])
  })

  it('retries a failed row only after six hours, and leaves rejected rows to Resync', async () => {
    const cat = storeCatalog('t1')
    rows = cat.map(e => rowFor(e))
    rows[0] = rowFor(cat[0], { status: 'failed', submitted_at: ago(FAILED_RETRY_MS - 60_000) })
    rows[1] = rowFor(cat[1], { status: 'failed', submitted_at: ago(FAILED_RETRY_MS + 60_000), meta_name: 'other_v2' })
    rows[2] = rowFor(cat[2], { status: 'rejected', body: 'old body' })
    const res = await submitStoreTemplates('t1', { auto: true })
    expect(res.map(r => r.slug)).toEqual([cat[1].slug])
    expect(names()[0]).toMatch(/_v2$/)
  })

  it('stops at a rate limit without recording a failure', async () => {
    vi.mocked(meta.createTemplate)
      .mockResolvedValueOnce({ id: 'm1', status: 'PENDING' })
      .mockRejectedValueOnce(Object.assign(new Error('too many calls'), { status: 400, code: 80008 }))
    const res = await submitStoreTemplates(platform, { auto: true })
    expect(res).toHaveLength(1)
    expect(meta.createTemplate).toHaveBeenCalledTimes(2)
    expect(inserts()).toHaveLength(1)
  })

  it('records an ordinary refusal as failed with the name it tried, and goes on', async () => {
    vi.mocked(meta.createTemplate).mockRejectedValueOnce(Object.assign(new Error('bad body'), { status: 400, code: 100 }))
    const res = await submitStoreTemplates(platform, { auto: true })
    expect(res).toHaveLength(AUTO_SUBMIT_BATCH)
    expect(res[0]).toMatchObject({ status: 'failed', reason: 'bad body' })
    expect(inserts()[0][1][2]).toMatch(/_v1$/)
  })
})

describe('syncStoreTemplates', () => {
  it('returns early when nothing is tracked', async () => {
    expect(await syncStoreTemplates('t1')).toEqual([])
    expect(meta.listTemplates).not.toHaveBeenCalled()
  })

  it('updates rows matched by id or by name+language and skips unmatched ones', async () => {
    rows = [
      { slug: 'a', locale: 'en', meta_name: 'a_v1', meta_template_id: '10' },
      { slug: 'b', locale: 'en-US', meta_name: 'b_v1', meta_template_id: null },
      { slug: 'c', locale: 'en', meta_name: 'c_v1', meta_template_id: null },
    ]
    vi.mocked(meta.listTemplates).mockResolvedValue([
      { id: '10', name: 'renamed', language: 'en', status: 'APPROVED' },
      { id: '11', name: 'b_v1', language: 'en_US', status: 'REJECTED', rejected_reason: 'SPAM' },
    ])
    await syncStoreTemplates('t1')
    const ups = writes.filter(w => w[0] === 'UPDATE wa_meta_templates')
    expect(ups).toHaveLength(2)
    expect(ups[0][1]).toEqual(['a', 'en', 'approved', null, '10', null])
    expect(ups[1][1]).toEqual(['b', 'en-US', 'rejected', 'SPAM', '11', null])
  })

  it('stores the category Meta now reports, and leaves a failed row to its retry', async () => {
    rows = [
      { slug: 'a', locale: 'en', meta_name: 'a_v1', meta_template_id: '10', status: 'approved' },
      { slug: 'f', locale: 'en', meta_name: 'f_v1', meta_template_id: null, status: 'failed' },
    ]
    vi.mocked(meta.listTemplates).mockResolvedValue([
      { id: '10', name: 'a_v1', language: 'en', status: 'APPROVED', category: 'MARKETING' },
      { id: '12', name: 'f_v1', language: 'en', status: 'APPROVED', category: 'UTILITY' },
    ])
    await syncStoreTemplates('t1')
    const ups = writes.filter(w => w[0] === 'UPDATE wa_meta_templates')
    expect(ups).toHaveLength(1)
    expect(ups[0][1]).toEqual(['a', 'en', 'approved', null, '10', 'MARKETING'])
  })
})

describe('inboxTemplates', () => {
  it('lists Meta rows as options, hiding non-catalog and unsendable ones', async () => {
    vi.mocked(tenantSender).mockResolvedValue(sender as any)
    const cat = inboxCatalog()
    rows = [rowFor(cat[0], { body: null }), rowFor(cat[1], { status: 'pending' }), { ...rowFor(cat[0]), slug: 'unknown/x' }, { ...rowFor(cat[0]), slug: 'otp/verify' }]
    const out = await inboxTemplates('t1')
    expect(out.provider).toBe('meta')
    expect(out.templates.map(t => t.slug)).toEqual([cat[0].slug, cat[1].slug])
    expect(out.templates[0].body).toBe(cat[0].body)
    expect(out.templates.map(t => t.approved)).toEqual([true, false])
  })

  it('offers a store nothing the controller keeps, and what it gave out later; the platform\'s own numbers offer all', async () => {
    vi.mocked(tenantSender).mockResolvedValue(sender as any)
    const cat = inboxCatalog()
    rows = [rowFor(cat[0]), rowFor(cat[1]), { ...rowFor(cat[0]), slug: 'festive/eid', body: 'Eid' }]
    marked(mark(cat[1].slug, 'withdrawn'), later('festive/eid', { name: 'Eid wishes' }))
    const slugs = async (tenant: string, audience?: any) => (await inboxTemplates(tenant, audience)).templates.map(t => t.slug)
    expect(await slugs('t1')).toEqual([cat[0].slug, 'festive/eid'])
    // a store asking as the platform's team gets no more
    expect(await slugs('t1', 'team')).toEqual([cat[0].slug, 'festive/eid'])
    expect(await slugs(tpl.PLATFORM_TENANT_ID)).toEqual([cat[0].slug, 'festive/eid'])
    expect(await slugs(tpl.PLATFORM_TENANT_ID, 'ecom')).toEqual([cat[0].slug, cat[1].slug, 'festive/eid'])
  })

  it('lists a library template once, by its best copy (approved, then English)', async () => {
    vi.mocked(tenantSender).mockResolvedValue(sender as any)
    const cat = inboxCatalog()
    const lib = 'account/new_device_login'
    rows = [rowFor(cat[0]), { ...rowFor(cat[0]), slug: lib, locale: 'en', status: 'pending', body: 'EN' }, { ...rowFor(cat[0]), slug: lib, locale: 'hi', body: 'HI' }, { ...rowFor(cat[0]), slug: lib, locale: 'ta', body: 'TA' }]
    const out = await inboxTemplates('t1')
    expect(out.templates.map(t => t.slug)).toEqual([cat[0].slug, lib])
    expect(out.templates[1]).toMatchObject({ body: 'HI', approved: true })
    expect(out.templates[1].name).toBeTruthy()
  })

  it('falls back to the provider policy when the sender lookup fails, and lists store templates for twilio/aws', async () => {
    vi.mocked(tenantSender).mockRejectedValue(new Error('down'))
    const cat = inboxCatalog()
    vi.mocked(tpl.listTemplatesWithDefaults).mockResolvedValue([
      { slug: cat[0].slug, name: 'N', body: 'Hello {{1}}', category: 'transactional', tags: [] },
      { slug: cat[1].slug, name: 'M', body: 'x', category: 'marketing', tags: [] },
      { slug: 'outreach/a', name: 'O', body: 'x', category: 'transactional', tags: [] },
      { slug: cat[2].slug, name: 'E', body: '', category: 'transactional', tags: [] },
    ] as any)
    vi.mocked(tpl.approvedOn).mockReturnValue(true)
    const out = await inboxTemplates('t1')
    expect(out.provider).toBe('twilio')
    expect(out.templates).toHaveLength(1)
    expect(out.templates[0]).toMatchObject({ slug: cat[0].slug, name: 'N', variables: ['1'], approved: true })
    expect(tpl.approvedOn).toHaveBeenLastCalledWith(expect.anything(), 'twilio')

    vi.mocked(messagingProvider).mockResolvedValue('aws')
    await inboxTemplates('t1')
    expect(tpl.approvedOn).toHaveBeenLastCalledWith(expect.anything(), 'aws')
    expect(vi.mocked(tpl.listTemplatesWithDefaults).mock.lastCall![4]).toEqual({ withBody: true, every: false })
    await inboxTemplates(tpl.PLATFORM_TENANT_ID, 'team')
    expect(vi.mocked(tpl.listTemplatesWithDefaults).mock.lastCall![4]).toEqual({ withBody: true, every: true })
  })
})

describe('startMetaTemplateSync', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.mocked(db.query).mockReset().mockResolvedValue({ rows: [] } as any) })
  const stores = (...ids: string[]) => vi.mocked(db.query).mockImplementation((async (sql: string) => ({ rows: sql.includes('tenant_messaging_senders') ? ids.map(tenant_id => ({ tenant_id })) : [] })) as any)
  afterEach(() => { vi.useRealTimers(); delete process.env.WA_APPROVAL_SYNC_MS })

  it('does nothing when disabled', async () => {
    process.env.WA_APPROVAL_SYNC_MS = '0'
    startMetaTemplateSync(vi.fn(), { tenantId: null, skipStoreTenants: false } as any)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(db.query).not.toHaveBeenCalled()
  })

  it('syncs each in-scope store then submits its missing templates, logging per-store failures and the count', async () => {
    const log = vi.fn()
    stores('a', 'b', 'c')
    vi.mocked(tenantSender).mockImplementation(async id => { if (id === 'a') throw new Error('bad creds'); return sender as any })
    startMetaTemplateSync(log, { tenantId: null, skipStoreTenants: false } as any)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(log).toHaveBeenCalledWith('meta template sync a: bad creds')
    expect(log).toHaveBeenCalledWith('meta template sync: 3 store(s)')
    expect(log).toHaveBeenCalledWith(`meta templates b: submitted ${AUTO_SUBMIT_BATCH}, 0 failed`)
    // b and c: the sync, the catalog submit and the library queue.
    expect(poolsForTenant).toHaveBeenCalledTimes(6)
  })

  it("the platform's pod leaves out stores that run their own, but never the flagship", async () => {
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    const stop = startMetaTemplateSync(vi.fn(), { tenantId: null, skipStoreTenants: true })
    await vi.advanceTimersByTimeAsync(20_000)
    stop!()
    const sql = String(vi.mocked(db.query).mock.calls[0][0])
    expect(sql).toContain(`tenant_messaging_senders.tenant_id = '${tpl.PLATFORM_TENANT_ID}' OR NOT EXISTS`)
  })

  it('runs nothing after its stop', async () => {
    const stop = startMetaTemplateSync(vi.fn(), { tenantId: null, skipStoreTenants: false } as any)
    stop!()
    await vi.advanceTimersByTimeAsync(11 * 60_000)
    expect(db.query).not.toHaveBeenCalled()
  })

  it('only asks for the scoped tenant and logs a failed sweep', async () => {
    const log = vi.fn()
    stores('b')
    startMetaTemplateSync(log, { tenantId: 'b', skipStoreTenants: false } as any)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(vi.mocked(db.query).mock.calls[0]).toEqual([expect.stringContaining('tenant_messaging_senders.tenant_id = $1'), ['b']])
    expect(log).toHaveBeenCalledWith('meta template sync: 1 store(s)')
    vi.mocked(db.query).mockRejectedValueOnce(new Error('db down'))
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(log).toHaveBeenCalledWith('meta template sync failed: db down')
  })
})
