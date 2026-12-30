import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../src/db.js', () => ({ db: { query: vi.fn(async () => ({ rows: [] })) } })) // no marks: the catalog as it is
vi.mock('../src/pools.js', () => ({ poolsForTenant: vi.fn() }))
vi.mock('../src/leader.js', () => ({ onlyLeader: (run: () => unknown) => run }))
vi.mock('../src/providers/policy.js', () => ({ messagingProvider: vi.fn(async () => 'meta') }))
vi.mock('../src/providers/senders.js', () => ({ tenantSender: vi.fn() }))
vi.mock('../src/providers/meta.js', () => ({
  createTemplate: vi.fn(), listTemplates: vi.fn(), uploadTemplateSample: vi.fn(), templateUsage: vi.fn(), businessVerification: vi.fn(),
}))

import { poolsForTenant } from '../src/pools'
import { tenantSender } from '../src/providers/senders'
import * as meta from '../src/providers/meta'
import { libraryEnglish } from '../seed/library'
import { AUTO_SUBMIT_BATCH, FAILED_RETRY_MS, WABA_CAP, storeCatalog, submitLibraryQueue } from '../src/wa-meta'

const LOCALES = ['en', 'hi', 'bn', 'gu', 'kn', 'ml', 'mr', 'pa', 'ta', 'te', 'ur']
const [A, B, C] = libraryEnglish().account.map(e => e.slug)
const k = (r: { slug: string; locale: string }) => `${r.slug}|${r.locale}`
const sender = { provider: 'meta', config: { access_token: 't', waba_id: 'w', phone_number_id: 'p' } }

let queue: Array<{ slug: string; locale: string; queued_at: string; held: string | null }>
let rows: any[]
let recent: number
let held: string[] | null
let deleted: string[]
const pool = {
  query: vi.fn(async (sql: string, params: any[] = []) => {
    if (sql.startsWith('SELECT') && sql.includes('wa_meta_template_queue')) return { rows: queue }
    if (sql.includes('count(*)')) return { rows: [{ n: String(recent) }] }
    if (sql.startsWith('SELECT') && sql.includes('wa_meta_templates')) return { rows: rows.map(r => ({ ...r })) }
    if (sql.startsWith('INSERT INTO wa_meta_templates')) {
      const [slug, locale, meta_name, ref, category, status, meta_template_id, reason, body] = params
      rows = [...rows.filter(r => k(r) !== k({ slug, locale })), { slug, locale, meta_name, ref, category, status, meta_template_id, reason, body, submitted_at: new Date().toISOString() }]
      return { rows: [], rowCount: 1 }
    }
    if (sql.startsWith('DELETE FROM wa_meta_template_queue')) {
      deleted.push(...params[0])
      queue = queue.filter(q => !params[0].includes(k(q)))
      return { rows: [], rowCount: 1 }
    }
    if (sql.startsWith('UPDATE wa_meta_template_queue')) { held = params[0]; return { rows: [], rowCount: 0 } }
    throw new Error(`unexpected ${sql}`)
  }),
}
const q = (slug: string, locale = 'en') => ({ slug, locale, queued_at: '2026-12-01T00:00:00Z', held: null })
const row = (slug: string, locale: string, status: string, ago = 0) => ({ slug, locale, meta_name: 'x_v1', status, body: 'b', submitted_at: new Date(Date.now() - ago).toISOString() })
// Every catalog template already on the WABA, so the room is the library's alone.
const catalogRows = () => storeCatalog('t1').map(e => row(e.slug, e.locale ?? 'en', 'approved'))

beforeEach(() => {
  queue = []; rows = []; recent = 0; held = null; deleted = []
  pool.query.mockClear()
  vi.mocked(poolsForTenant).mockReset().mockResolvedValue({ pools: { tenant: pool } } as any)
  vi.mocked(tenantSender).mockReset().mockResolvedValue(sender as any)
  vi.mocked(meta.createTemplate).mockReset().mockResolvedValue({ id: 'm1', status: 'PENDING' } as any)
  vi.mocked(meta.listTemplates).mockReset().mockResolvedValue([])
  vi.mocked(meta.templateUsage).mockReset().mockResolvedValue({ count: 0, limit: 250 })
  vi.mocked(meta.businessVerification).mockReset().mockResolvedValue(null)
})

describe('submitLibraryQueue', () => {
  it('does nothing for an empty queue', async () => {
    expect(await submitLibraryQueue('t1')).toEqual([])
    expect(tenantSender).not.toHaveBeenCalled()
  })

  it('drops copies Meta already has and slugs no longer in the library, and waits on a recent failure', async () => {
    rows = [row(A, 'en', 'approved'), row(A, 'hi', 'rejected'), row(B, 'en', 'failed', 60_000)]
    queue = [q(A, 'en'), q(A, 'hi'), q('gone/slug'), q(B, 'en')]
    expect(await submitLibraryQueue('t1')).toEqual([])
    expect(deleted.sort()).toEqual([`${A}|en`, `${A}|hi`, 'gone/slug|en'].sort())
    expect(queue.map(k)).toEqual([`${B}|en`])
    expect(tenantSender).not.toHaveBeenCalled()
  })

  it('submits due copies to the WABA and takes them off the queue once Meta has them', async () => {
    rows = [...catalogRows(), row(B, 'en', 'failed', FAILED_RETRY_MS + 1)]
    queue = [q(A, 'en'), q(A, 'hi'), q(B, 'en')]
    const res = await submitLibraryQueue('t1')
    expect(res.map(r => r.status)).toEqual(['pending', 'pending', 'pending'])
    expect(meta.createTemplate).toHaveBeenCalledTimes(3)
    expect(queue).toEqual([])
    expect(held).toEqual([])
  })

  it('keeps a copy Meta refused in the queue as failed', async () => {
    rows = catalogRows()
    queue = [q(A, 'en'), q(A, 'hi')]
    vi.mocked(meta.createTemplate).mockRejectedValueOnce(new Error('Invalid parameter'))
    const res = await submitLibraryQueue('t1')
    expect(res.map(r => r.status)).toEqual(['failed', 'pending'])
    expect(queue.map(k)).toEqual([`${A}|en`])
    expect(rows.find(r => k(r) === `${A}|en`).status).toBe('failed')
  })

  it('stops on an account refusal without writing a failed row', async () => {
    rows = catalogRows()
    queue = [q(A, 'en'), q(A, 'hi')]
    vi.mocked(meta.createTemplate).mockRejectedValueOnce(Object.assign(new Error('rate'), { status: 429 }))
    expect(await submitLibraryQueue('t1')).toEqual([])
    expect(queue).toHaveLength(2)
    expect(rows.some(r => r.slug === A)).toBe(false)
  })

  it('submits a batch per run', async () => {
    rows = catalogRows()
    queue = [...LOCALES.map(l => q(A, l)), ...LOCALES.map(l => q(B, l)), ...LOCALES.map(l => q(C, l))]
    const res = await submitLibraryQueue('t1')
    expect(res).toHaveLength(AUTO_SUBMIT_BATCH)
    expect(queue).toHaveLength(LOCALES.length * 3 - AUTO_SUBMIT_BATCH)
    expect(held).toEqual([])
  })

  it('stays inside the hour budget without holding the rest', async () => {
    rows = catalogRows()
    recent = 89
    queue = [q(A, 'en'), q(A, 'hi'), q(A, 'ta')]
    expect(await submitLibraryQueue('t1')).toHaveLength(1)
    expect(queue).toHaveLength(2)
    expect(held).toEqual([])
  })

  it('holds what does not fit on the account, after the catalog templates it still lacks', async () => {
    rows = catalogRows()
    vi.mocked(meta.templateUsage).mockResolvedValue({ count: 248, limit: 250 })
    queue = [q(A, 'en'), q(A, 'hi'), q(A, 'ta')]
    expect(await submitLibraryQueue('t1')).toHaveLength(2)
    expect(held).toEqual([`${A}|ta`])
    expect(queue.map(k)).toEqual([`${A}|ta`])

    rows = []
    vi.mocked(meta.templateUsage).mockResolvedValue({ count: 0, limit: 250 })
    queue = [q(A, 'en')]
    const lacking = storeCatalog('t1').length
    expect(lacking).toBeLessThan(250)
    expect(await submitLibraryQueue('t1')).toHaveLength(1)
  })

  it('falls back to the verification cap and the tracked rows when Meta gives no summary', async () => {
    rows = catalogRows()
    vi.mocked(meta.templateUsage).mockRejectedValue(new Error('no summary'))
    vi.mocked(meta.businessVerification).mockResolvedValue('verified')
    queue = [q(A, 'en')]
    expect(await submitLibraryQueue('t1')).toHaveLength(1)
    expect(WABA_CAP).toEqual({ unverified: 250, verified: 6000 })

    vi.mocked(meta.businessVerification).mockResolvedValue('pending')
    rows = [...catalogRows(), ...Array.from({ length: 250 - catalogRows().length }, (_, n) => row(`x/${n}`, 'en', 'approved'))]
    queue = [q(B, 'en')]
    expect(await submitLibraryQueue('t1')).toEqual([])
    expect(held).toEqual([`${B}|en`])
  })
})
