import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../src/db.js', () => ({ db: { query: vi.fn() } }))
vi.mock('../src/pools.js', () => ({ poolsForTenant: vi.fn() }))
vi.mock('../src/providers/senders.js', () => ({ tenantSender: vi.fn() }))
vi.mock('../src/providers/policy.js', () => ({ messagingProvider: vi.fn() }))
vi.mock('../src/templates-v2.js', async orig => ({ ...(await orig<any>()), isStandard: vi.fn(), flagshipFamily: vi.fn(), upsertTemplate: vi.fn() }))

import { poolsForTenant } from '../src/pools'
import { tenantSender } from '../src/providers/senders'
import { messagingProvider } from '../src/providers/policy'
import * as tpl from '../src/templates-v2'
import { addLibrary, isLibrarySlug, librarySeedFor, listLibrary, removeFromQueue, queueRows, MAX_COPIES } from '../src/wa-library'

const CUSTOMER = 'account/new_device_login'
const OWNER = 'merchants/new_order_received'
const k = (slug: string, locale: string) => `${slug}|${locale}`

let queue: Array<{ slug: string; locale: string; held: string | null }>
let meta: Array<{ slug: string; locale: string; status: string; reason: string | null }>
let installed: Array<{ slug: string; locale: string }>
let calls: Array<[string, any[]]>
const pool = {
  query: vi.fn(async (sql: string, params: any[] = []) => {
    calls.push([sql, params])
    if (sql.includes('INSERT INTO wa_meta_template_queue')) {
      if (queue.some(q => k(q.slug, q.locale) === k(params[0], params[1]))) return { rows: [], rowCount: 0 }
      queue.push({ slug: params[0], locale: params[1], held: null })
      return { rows: [], rowCount: 1 }
    }
    if (sql.startsWith('DELETE FROM wa_meta_template_queue')) return { rows: [], rowCount: params[0].length }
    if (sql.includes('FROM wa_meta_template_queue')) return { rows: queue }
    if (sql.includes('FROM wa_meta_templates')) return { rows: meta }
    if (sql.includes('FROM template_family')) return { rows: installed }
    return { rows: [], rowCount: 0 }
  }),
}

beforeEach(() => {
  queue = []; meta = []; installed = []; calls = []
  vi.mocked(poolsForTenant).mockReset().mockResolvedValue({ pool, pools: { tenant: pool, platform: pool } } as any)
  vi.mocked(tenantSender).mockReset().mockResolvedValue({ provider: 'meta' } as any)
  vi.mocked(messagingProvider).mockReset().mockResolvedValue('twilio' as any)
  vi.mocked(tpl.isStandard).mockReset().mockResolvedValue(false)
  vi.mocked(tpl.flagshipFamily).mockReset().mockResolvedValue(undefined as any)
  vi.mocked(tpl.upsertTemplate).mockReset().mockResolvedValue({} as any)
})

describe('library seeds', () => {
  it('builds a copy per language and nothing for an unknown slug', () => {
    expect(isLibrarySlug(CUSTOMER)).toBe(true)
    expect(isLibrarySlug('nope/none')).toBe(false)
    expect(librarySeedFor(CUSTOMER)).toMatchObject({ slug: CUSTOMER, channel: 'whatsapp', locale: 'en' })
    expect(librarySeedFor(CUSTOMER, 'hi')).toMatchObject({ slug: CUSTOMER, locale: 'hi' })
    expect(librarySeedFor(CUSTOMER, 'xx')).toBeNull()
    expect(librarySeedFor('nope/none')).toBeNull()
  })
})

describe('listLibrary', () => {
  it('hides owner templates from a store and shows them to the platform', async () => {
    const store = await listLibrary('t1', { q: 'new_order_received' })
    expect(store.items.map(i => i.slug)).not.toContain(OWNER)
    expect(store.audiences).not.toContain('owner')
    const platform = await listLibrary(tpl.PLATFORM_TENANT_ID, { q: 'new_order_received' })
    expect(platform.items.map(i => i.slug)).toContain(OWNER)
    expect(platform.audiences).toContain('owner')
  })

  it('filters by domain and pages, counting every visible domain', async () => {
    const r = await listLibrary('t1', { domain: 'account', limit: '2', offset: '1' })
    expect(r.items).toHaveLength(2)
    expect(r.items.every(i => i.domain === 'account')).toBe(true)
    expect(r.total).toBe(r.domains.find(d => d.id === 'account')!.count)
    expect(r.domains.length).toBeGreaterThan(5)
  })

  it('shows the chosen language with its locales', async () => {
    const r = await listLibrary('t1', { q: 'new_device_login', lang: 'hi' })
    const item = r.items.find(i => i.slug === CUSTOMER)!
    expect(item.lang).toBe('hi')
    expect(item.body).toBe(librarySeedFor(CUSTOMER, 'hi')!.body)
    expect(item.locales).toEqual(expect.arrayContaining(['en', 'hi', 'ta']))
  })

  it('reports each copy the store has: installed, queued (held) or what Meta holds', async () => {
    installed = [{ slug: CUSTOMER, locale: 'en' }, { slug: CUSTOMER, locale: 'hi' }, { slug: CUSTOMER, locale: 'ta' }]
    queue = [{ slug: CUSTOMER, locale: 'hi', held: 'account_full' }]
    meta = [{ slug: CUSTOMER, locale: 'ta', status: 'rejected', reason: 'INVALID_FORMAT' }, { slug: 'order/shipped', locale: 'en', status: 'approved', reason: null }]
    const r = await listLibrary('t1', { q: 'new_device_login' })
    expect(r.items.find(i => i.slug === CUSTOMER)!.added).toEqual({
      en: { state: 'installed' }, hi: { state: 'queued', held: 'account_full' }, ta: { state: 'rejected', reason: 'INVALID_FORMAT' },
    })
    expect(r.account).toEqual({ provider: 'meta', meta_number: true, queued: 1, held: 1, hourly_limit: 90 })
    const added = await listLibrary('t1', { added: '1' })
    expect(added.items.map(i => i.slug)).toEqual([CUSTOMER])
    const rest = await listLibrary('t1', { added: '0', domain: 'account' })
    expect(rest.items.map(i => i.slug)).not.toContain(CUSTOMER)
  })

  it('names the provider when the store has no Meta number, and tolerates missing tables', async () => {
    vi.mocked(tenantSender).mockRejectedValue(new Error('none'))
    pool.query.mockRejectedValueOnce(Object.assign(new Error('no table'), { code: '42P01' }))
    const r = await listLibrary('t1', {})
    expect(r.account).toMatchObject({ provider: 'twilio', meta_number: false, queued: 0 })
  })

  it('rejects a bad query', async () => {
    await expect(listLibrary('t1', { lang: 'xx' })).rejects.toThrow()
    await expect(listLibrary('t1', { limit: '500' })).rejects.toThrow()
  })
})

describe('addLibrary', () => {
  it('installs and queues each picked copy for a store', async () => {
    const r = await addLibrary('t1', { templates: [{ slug: CUSTOMER, locales: ['en', 'hi'] }] })
    expect(r).toEqual({ installed: 2, queued: 2, skipped: [] })
    expect(tpl.upsertTemplate).toHaveBeenCalledTimes(2)
    const [p, tenant, input, space, opts] = vi.mocked(tpl.upsertTemplate).mock.calls[1]
    expect(p).toBe(pool)
    expect(tenant).toBe('t1')
    expect(input).toMatchObject({ slug: CUSTOMER, locale: 'hi', publish: true, tags: expect.arrayContaining(['library']) })
    expect(input).not.toHaveProperty('dltTemplateId')
    expect([space, opts]).toEqual(['store', {}])
    expect(queue.map(q => k(q.slug, q.locale))).toEqual([k(CUSTOMER, 'en'), k(CUSTOMER, 'hi')])
  })

  it('makes the platform copies its own (flagship only) and skips a standard slug', async () => {
    await addLibrary(tpl.PLATFORM_TENANT_ID, { templates: [{ slug: OWNER, locales: ['en'] }] })
    expect(vi.mocked(tpl.upsertTemplate).mock.calls[0][4]).toEqual({ flagshipOnly: true })
    vi.mocked(tpl.flagshipFamily).mockClear().mockResolvedValue({ flagship_only: false } as any)
    const r = await addLibrary(tpl.PLATFORM_TENANT_ID, { templates: [{ slug: CUSTOMER, locales: ['en', 'hi'] }] })
    expect(r.skipped).toEqual([{ slug: CUSTOMER, locale: 'en', reason: 'standard' }, { slug: CUSTOMER, locale: 'hi', reason: 'standard' }])
    expect(tpl.flagshipFamily).toHaveBeenCalledTimes(1)
  })

  it('keeps the controller\'s picks from the stores and never writes over another template', async () => {
    const pick = (slug: string) => addLibrary(tpl.PLATFORM_TENANT_ID, { templates: [{ slug, locales: ['hi'] }] }, true)
    expect(await pick(OWNER)).toMatchObject({ installed: 1, skipped: [] })
    expect(vi.mocked(tpl.upsertTemplate).mock.calls[0][4]).toEqual({ flagshipOnly: false, stores: 'private' })
    // Its own from before takes another language.
    vi.mocked(tpl.flagshipFamily).mockResolvedValue({ flagship_only: false, tags: ['library', 'owner'] } as any)
    expect(await pick(OWNER)).toMatchObject({ installed: 1, skipped: [] })
    for (const other of [{ flagship_only: false, tags: ['orders'] }, { flagship_only: false, tags: null }, { flagship_only: true, tags: ['library'] }]) {
      vi.mocked(tpl.flagshipFamily).mockResolvedValue(other as any)
      expect(await pick(CUSTOMER)).toMatchObject({ installed: 0, skipped: [{ slug: CUSTOMER, locale: 'hi', reason: 'standard' }] })
    }
    // Only the platform has a controller.
    await addLibrary('t1', { templates: [{ slug: CUSTOMER, locales: ['en'] }] }, true)
    expect(vi.mocked(tpl.upsertTemplate).mock.calls.at(-1)![4]).toEqual({})
  })

  it('skips what a store may not add: unknown, owner-only, a standard slug', async () => {
    vi.mocked(tpl.isStandard).mockResolvedValue(true)
    const r = await addLibrary('t1', { templates: [{ slug: 'nope/none', locales: ['en'] }, { slug: OWNER, locales: ['en'] }, { slug: CUSTOMER, locales: ['en'] }] })
    expect(r).toEqual({ installed: 0, queued: 0, skipped: [
      { slug: 'nope/none', locale: 'en', reason: 'unknown' }, { slug: OWNER, locale: 'en', reason: 'unknown' }, { slug: CUSTOMER, locale: 'en', reason: 'standard' },
    ] })
    expect(tpl.upsertTemplate).not.toHaveBeenCalled()
  })

  it('is idempotent: an installed copy at Meta or in the queue is already added; a failed one goes back in the queue', async () => {
    installed = [{ slug: CUSTOMER, locale: 'en' }, { slug: CUSTOMER, locale: 'hi' }, { slug: CUSTOMER, locale: 'ta' }]
    meta = [{ slug: CUSTOMER, locale: 'en', status: 'approved', reason: null }, { slug: CUSTOMER, locale: 'ta', status: 'failed', reason: 'x' }]
    queue = [{ slug: CUSTOMER, locale: 'hi', held: null }]
    const r = await addLibrary('t1', { templates: [{ slug: CUSTOMER, locales: ['en', 'hi', 'ta', 'en'] }] })
    expect(r).toEqual({ installed: 0, queued: 1, skipped: [{ slug: CUSTOMER, locale: 'en', reason: 'already_added' }, { slug: CUSTOMER, locale: 'hi', reason: 'already_added' }] })
    expect(tpl.upsertTemplate).not.toHaveBeenCalled()
    expect(queue.map(q => q.locale)).toEqual(['hi', 'ta'])
  })

  it('rejects an empty pick and too many copies', async () => {
    await expect(addLibrary('t1', { templates: [] })).rejects.toThrow()
    const many = Array.from({ length: 101 }, (_, n) => ({ slug: `x/${n}`, locales: ['en', 'hi', 'bn', 'gu', 'kn', 'ml', 'mr', 'pa', 'ta', 'te', 'ur'] }))
    expect(101 * 11).toBeGreaterThan(MAX_COPIES)
    await expect(addLibrary('t1', { templates: many })).rejects.toMatchObject({ status: 400, code: 'too_many' })
  })
})

describe('removeFromQueue and queueRows', () => {
  it('deletes the picked copies from the queue', async () => {
    const r = await removeFromQueue('t1', { templates: [{ slug: CUSTOMER, locales: ['en', 'hi'] }] })
    expect(r).toEqual({ removed: 2 })
    const del = calls.find(c => c[0].startsWith('DELETE'))!
    expect(del[1]).toEqual([[CUSTOMER, CUSTOMER], ['en', 'hi']])
  })

  it('treats a missing queue table as nothing removed, and rethrows other errors', async () => {
    pool.query.mockRejectedValueOnce(Object.assign(new Error('no table'), { code: '42P01' }))
    expect(await removeFromQueue('t1', { templates: [{ slug: CUSTOMER, locales: ['en'] }] })).toEqual({ removed: 0 })
    pool.query.mockRejectedValueOnce(new Error('boom'))
    await expect(removeFromQueue('t1', { templates: [{ slug: CUSTOMER, locales: ['en'] }] })).rejects.toThrow('boom')
  })

  it('reads the queue oldest first', async () => {
    queue = [{ slug: CUSTOMER, locale: 'en', held: null }]
    expect(await queueRows(pool as any)).toEqual(queue)
    expect(calls[0][0]).toContain('ORDER BY queued_at')
  })
})
