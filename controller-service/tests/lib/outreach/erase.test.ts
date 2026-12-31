// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

const h = vi.hoisted(() => ({ query: vi.fn(), release: vi.fn(), eraseKeptFiles: vi.fn(async (_id: string) => 0), deleteObjectKey: vi.fn(async (_key: string) => {}), isTest: vi.fn(async (_p: string) => false), removeLine: vi.fn(async () => ({ status: 'cancelled' })) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ connect: async () => ({ query: h.query, release: h.release }) }) }))
vi.mock('@controller/lib/outreach/call-events', () => ({ RECORDING_KEY: /^recordings\// }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ maskPhone: (p: string) => `••••${p.slice(-4)}` }))
vi.mock('@controller/lib/outreach/reply-files', () => ({ eraseKeptFiles: h.eraseKeptFiles }))
vi.mock('@controller/lib/outreach/workflows/test-numbers', () => ({ isTestRecipient: h.isTest }))
vi.mock('@controller/lib/outreach/claim', () => ({ ensureOutreachSystemOwner: async () => ({ id: 'outreach-owner' }) }))
vi.mock('@controller/lib/billing/subscription', () => ({ removeLine: h.removeLine }))
vi.mock('@/lib/shared/s3', () => ({ deleteObjectKey: h.deleteObjectKey, deletePlatformObject: vi.fn() }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn((contactId: string, kind: string, o: { data: unknown }) => void h.query('event', [contactId, kind, o.data])) }))

import { EraseConfirmNeededError, eraseContact, scrubRows } from '@controller/lib/outreach/erase'
import { dropPublicCopy, rememberPublicCopy } from '@controller/lib/outreach/public-copies'

const PHONE = '+919000000017'
const sqlCalls = (prefix: string) => h.query.mock.calls.filter(c => String(c[0]).trimStart().startsWith(prefix))
const exec = (over: Record<string, unknown>) => ({ inputs: [], started: 0, total: 0, skipped: [], skipped_count: 0, ...over })

describe('scrubRows', () => {
  it('drops every row carrying the number however it was typed, and keeps the others', () => {
    const out = scrubRows(exec({ inputs: [{ phone: '90000 00017' }, { phone: '9876543210', name: 'B' }, { mobile: 9000000017 }, { phone: '+91-90000-00017' }], started: 4, total: 4 }), PHONE)
    expect(out).toMatchObject({ inputs: [{ phone: '9876543210', name: 'B' }], started: 1, total: 1 })
  })

  it('moves started back only by the rows before it, and renumbers or drops the skipped entries', () => {
    const out = scrubRows(
      exec({
        inputs: [{ phone: '9876543210' }, { phone: '9000000017' }, { phone: '9123456780' }, { phone: '09000000017' }],
        started: 2,
        total: 4,
        skipped: [{ row: 0, reason: 'opted_out' }, { row: 1, reason: 'bad_phone' }, { row: 2, reason: 'invalid' }],
        skipped_count: 3,
      }),
      PHONE
    )
    expect(out).toEqual({
      inputs: [{ phone: '9876543210' }, { phone: '9123456780' }],
      started: 1,
      total: 2,
      skipped: [{ row: 0, reason: 'opted_out' }, { row: 1, reason: 'invalid' }],
      skippedCount: 2,
    })
  })

  it('null when no single value is the number (the digits only matched across values)', () => {
    expect(scrubRows(exec({ inputs: [{ phone: '9876543210', rating: '90000', count: '00017' }], started: 1, total: 1 }), PHONE)).toBeNull()
  })
})

describe('eraseContact: workflow executions', () => {
  let contact: Record<string, unknown> | null
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    contact = { id: 'c1', phone: PHONE, showcase_site_id: null }
    h.query.mockImplementation(async (sql: string) => {
      const s = sql.trimStart()
      if (s.startsWith('SELECT e.id, e.inputs')) {
        return {
          rows: [
            { id: 'x1', ...exec({ inputs: [{ phone: '9000000017', business_name: 'Test Customer' }], started: 1, total: 1 }) },
            { id: 'x2', ...exec({ inputs: [{ phone: '9000000017' }, { phone: '9876543210' }], started: 2, total: 2, skipped: [{ row: 1, reason: 'opted_out' }], skipped_count: 1 }) },
            { id: 'x3', ...exec({ inputs: [{ phone: '9876543210', rating: '90000', count: '00017' }], started: 1, total: 1 }) },
          ],
        }
      }
      if (s.startsWith('SELECT id, phone, showcase_site_id FROM outreach_contacts')) return { rows: contact ? [contact] : [] }
      return { rows: [], rowCount: 0 }
    })
  })

  it('locks the executions first, deletes one left empty, scrubs the rest, and clears the inbox events', async () => {
    const r = await eraseContact('c1', 'admin:a1')
    expect(r).toEqual({ siteDeleted: false, executions: 2, recordings: 0, images: 0, files: 0 })
    const order = h.query.mock.calls.map(c => String(c[0]).trimStart())
    // The executions are locked before the contact row (the read before the transaction takes no lock).
    expect(order.findIndex(s => s.startsWith('SELECT e.id, e.inputs'))).toBeLessThan(order.findIndex(s => s.startsWith('SELECT id, phone, showcase_site_id') && s.includes('FOR UPDATE')))
    expect(sqlCalls('DELETE FROM workflow_executions')).toEqual([[expect.any(String), ['x1']]])
    expect(sqlCalls('UPDATE workflow_executions')).toEqual([[expect.any(String), ['x2', JSON.stringify([{ phone: '9876543210' }]), 1, 1, JSON.stringify([{ row: 0, reason: 'opted_out' }]), 1]]])
    expect(sqlCalls('DELETE FROM workflow_events')[0][1]).toEqual(['c1'])
    expect(sqlCalls('COMMIT')).toHaveLength(1)
    expect(h.release).toHaveBeenCalled()
  })

  it('null and nothing written when there is no such contact', async () => {
    contact = null
    expect(await eraseContact('c1', 'admin:a1')).toBeNull()
    expect(sqlCalls('COMMIT')).toHaveLength(0)
    expect(sqlCalls('DELETE')).toHaveLength(0)
    expect(sqlCalls('UPDATE')).toHaveLength(0)
  })
})

describe('eraseContact: staff bells', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    h.query.mockImplementation(async (sql: string) => {
      const s = sql.trimStart()
      if (s.startsWith('SELECT id, phone, showcase_site_id FROM outreach_contacts')) return { rows: [{ id: 'c1', phone: PHONE, showcase_site_id: null }] }
      if (s.startsWith('SELECT id, recording_key FROM outreach_calls')) return { rows: [{ id: 'k1', recording_key: null }, { id: 'k2', recording_key: null }] }
      if (s.startsWith('WITH gone AS (DELETE FROM workflow_runs')) return { rows: [{ id: 'r1' }, { id: 'r2' }] }
      return { rows: [], rowCount: 0 }
    })
  })

  it('deletes the bells about the contact, its runs and its calls in the same transaction, matching whole ids only', async () => {
    expect(await eraseContact('c1', 'admin:a1')).toEqual({ siteDeleted: false, executions: 0, recordings: 0, images: 0, files: 0 })
    const bells = sqlCalls('DELETE FROM admin_notifications')
    expect(bells).toEqual([[expect.any(String), [['c1', 'r1', 'r2', 'k1', 'k2']]]])
    // A step's entity_id is "<run id>:<node>:<step>"; links end in /workflows/runs/<id>, /workflows/contacts/<id> or /outreach/calls/<id>.
    expect(bells[0][0]).toContain("split_part(entity_id, ':', 1) = ANY($1::text[])")
    expect(bells[0][0]).toContain("substring(link from '^/(?:workflows/contacts|workflows/runs|outreach/calls)/([^/?#]+)') = ANY($1::text[])")
    expect(bells[0][0]).not.toMatch(/\bLIKE\b/i)
    const order = h.query.mock.calls.map(c => String(c[0]).trimStart())
    const at = (prefix: string) => order.findIndex(s => s.startsWith(prefix))
    expect(at('BEGIN')).toBeLessThan(at('WITH gone AS (DELETE FROM workflow_runs'))
    expect(at('WITH gone AS (DELETE FROM workflow_runs')).toBeLessThan(at('DELETE FROM admin_notifications'))
    expect(at('DELETE FROM admin_notifications')).toBeLessThan(at('COMMIT'))
  })
})

describe('eraseContact: files they sent on WhatsApp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    h.query.mockImplementation(async (sql: string) =>
      sql.trimStart().startsWith('SELECT id, phone, showcase_site_id FROM outreach_contacts') ? { rows: [{ id: 'c1', phone: PHONE, showcase_site_id: null }] } : { rows: [], rowCount: 0 }
    )
  })

  it('deletes the files kept from them once the contact is gone', async () => {
    h.eraseKeptFiles.mockResolvedValueOnce(3)
    expect(await eraseContact('c1', 'admin:a1')).toMatchObject({ files: 3 })
    expect(h.eraseKeptFiles).toHaveBeenCalledWith('c1')
    const commit = h.query.mock.calls.findIndex(c => String(c[0]).trimStart().startsWith('COMMIT'))
    expect(h.query.mock.invocationCallOrder[commit]).toBeLessThan(h.eraseKeptFiles.mock.invocationCallOrder[0])
  })

  it('a storage failure there never undoes the erase', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.eraseKeptFiles.mockRejectedValueOnce(new Error('storage down'))
    expect(await eraseContact('c1', 'admin:a1')).toMatchObject({ siteDeleted: false, files: 0 })
  })
})

describe('eraseContact: the rows and pictures of a contact with a Showcase', () => {
  const OWNER = '11111111-1111-4111-8111-111111111111'
  const picture = (n: number, kind = 'logo') => `showcase/${OWNER}/${kind}-22222222-2222-4222-8222-22222222222${n}.webp`
  const url = (key: string) => `https://cdn.example.com/prod/${key}`
  let stillShown: string[]
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    stillShown = []
    h.query.mockImplementation(async (sql: string) => {
      const s = sql.trimStart()
      if (s.startsWith('SELECT id, phone, showcase_site_id FROM outreach_contacts')) return { rows: [{ id: 'c1', phone: PHONE, showcase_site_id: 's1' }] }
      if (s.startsWith('SELECT id, paid_until')) return { rows: [{ id: 's1', paid_until: null, content: {}, page: null, theme: null, business: { logo: url(picture(2)) } }] }
      if (s.startsWith("SELECT data->>'key'")) return { rows: [{ key: picture(1) }, { key: picture(2) }, { key: picture(3, 'work') }] }
      if (s.startsWith('SELECT k FROM unnest')) return { rows: stillShown.map(k => ({ k })) }
      return { rows: [], rowCount: 0 }
    })
  })

  // Live lacks many of our foreign keys: what they would delete has to be deleted by name.
  it('names every table whose rows the foreign keys would take along', async () => {
    await eraseContact('c1', 'admin:a1')
    const named = h.query.mock.calls.flatMap(c => [...String(c[0]).matchAll(/DELETE FROM (\w+)/g)].map(d => d[1]))
    const root = path.resolve(__dirname, '../../../..')
    const keys = ['controller-service/database', 'controller-service/database/platform-only', 'showcase-service/database/platform-only'].map(d => readFileSync(path.join(root, d, 'foreign-keys.sql'), 'utf8')).join('\n')
    const taken = [...keys.matchAll(/ALTER TABLE ONLY public\.(\w+)\s+ADD CONSTRAINT \w+ FOREIGN KEY \([\w, ]+\) REFERENCES public\.(?:outreach_contacts|outreach_calls|outreach_agent_runs|outreach_jobs|showcase_sites|showcase_sessions|workflow_runs)\([\w, ]+\) ON DELETE CASCADE/g)].map(k => k[1])
    expect(taken.length).toBeGreaterThan(12)
    expect(taken.filter(t => !named.includes(t))).toEqual([])
    expect(sqlCalls('DELETE FROM outreach_messages')[0][1]).toEqual(['c1'])
    expect(sqlCalls('DELETE FROM showcase_leads')[0][1]).toEqual(['s1'])
  })

  it('removes every public copy of what they sent, the replaced ones too, unless another site shows it', async () => {
    expect(await eraseContact('c1', 'admin:a1')).toMatchObject({ siteDeleted: true, images: 3 })
    expect(h.deleteObjectKey.mock.calls.map(c => c[0])).toEqual([picture(1), picture(2), picture(3, 'work')])
    const order = h.query.mock.calls.map(c => String(c[0]).trimStart())
    expect(order.findIndex(s => s.startsWith("SELECT data->>'key'"))).toBeLessThan(order.findIndex(s => s.startsWith('DELETE FROM outreach_events')))
    h.deleteObjectKey.mockClear()
    stillShown = [picture(1)]
    expect(await eraseContact('c1', 'admin:a1')).toMatchObject({ images: 2 })
    expect(h.deleteObjectKey.mock.calls.map(c => c[0])).toEqual([picture(2), picture(3, 'work')])
  })

  it('names in the log what the storage would not delete', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.deleteObjectKey.mockRejectedValueOnce(new Error('denied'))
    expect(await eraseContact('c1', 'admin:a1')).toMatchObject({ images: 2 })
    expect(warn).toHaveBeenCalledWith(`[outreach] erase: ${picture(1)} was not removed:`, 'denied')
  })

  it('a public copy is remembered by its key alone, and an unused one is deleted without ever throwing', async () => {
    await rememberPublicCopy('c1', url(picture(1)), 's1')
    expect(h.query).toHaveBeenCalledWith('event', ['c1', 'picture_copied', { key: picture(1), site_id: 's1' }])
    h.deleteObjectKey.mockRejectedValueOnce(new Error('denied'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(dropPublicCopy(url(picture(1)))).resolves.toBeUndefined()
    await dropPublicCopy('https://elsewhere.example.com/logo.png')
    expect(h.deleteObjectKey.mock.calls).toEqual([[picture(1)]])
  })
})

describe('eraseContact: a paid site', () => {
  const PAID = new Date(Date.now() + 4 * 86400_000).toISOString()
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    h.isTest.mockResolvedValue(false)
    h.query.mockImplementation(async (sql: string) => {
      const s = sql.trimStart()
      if (s.startsWith('SELECT id, phone, showcase_site_id FROM outreach_contacts')) return { rows: [{ id: 'c1', phone: PHONE, showcase_site_id: 's1' }] }
      if (s.startsWith('SELECT id, paid_until')) return { rows: [{ id: 's1', paid_until: PAID, content: {}, page: null, theme: null, business: {} }] }
      return { rows: [], rowCount: 0 }
    })
  })

  it('stays for a real customer: refused, nothing deleted', async () => {
    await expect(eraseContact('c1', 'admin:a1')).rejects.toThrow(`The site is paid up to ${PAID.slice(0, 10)}. Cancel it in the customer's ecom account first.`)
    expect(h.isTest).toHaveBeenCalledWith(PHONE)
    expect(sqlCalls('DELETE FROM showcase_sites')).toEqual([])
    expect(sqlCalls('DELETE FROM outreach_contacts')).toEqual([])
    expect(sqlCalls('COMMIT')).toEqual([])
  })

  it('goes with a test number: the paid test site, its billing line and its entries are deleted', async () => {
    h.isTest.mockResolvedValue(true)
    const r = await eraseContact('c1', 'admin:a1')
    expect(r).toMatchObject({ siteDeleted: true })
    expect(sqlCalls('DELETE FROM showcase_sites')).toEqual([[expect.any(String), ['s1']]])
    expect(sqlCalls('UPDATE billing_lines')).toEqual([[expect.stringContaining("status = 'ended'"), ['s1']]])
    expect(sqlCalls('DELETE FROM showcase_leads')).toEqual([[expect.any(String), ['s1']]])
    expect(sqlCalls('DELETE FROM outreach_contacts')).toEqual([[expect.any(String), ['c1']]])
    expect(sqlCalls('COMMIT')).toHaveLength(1)
  })

  it('a test number\'s site on a custom domain is still refused', async () => {
    h.isTest.mockResolvedValue(true)
    const base = h.query.getMockImplementation()!
    h.query.mockImplementation(async (sql: string, args?: unknown[]) => (sql.trimStart().startsWith('SELECT domain FROM') ? { rows: [{ domain: 'shop.example.com' }], rowCount: 1 } : base(sql, args)))
    await expect(eraseContact('c1', 'admin:a1')).rejects.toThrow('custom domain shop.example.com')
    expect(sqlCalls('DELETE FROM showcase_sites')).toEqual([])
  })
})

describe('eraseContact: a test number\'s paid site, by who holds it', () => {
  const PAID = new Date(Date.now() + 4 * 86400_000).toISOString()
  const OTHER = '+919812345678'
  // owner: the site's holder; ownerPhone: that account's number; autopay: a subscription still charges for the site.
  const db = (o: { owner?: string | null; ownerPhone?: string; autopay?: boolean }) =>
    h.query.mockImplementation(async (sql: string) => {
      const s = sql.trimStart()
      if (s.startsWith('SELECT id, phone, showcase_site_id FROM outreach_contacts')) return { rows: [{ id: 'c1', phone: PHONE, showcase_site_id: 's1' }] }
      if (s.startsWith('SELECT id, paid_until')) return { rows: [{ id: 's1', paid_until: PAID, owner_id: o.owner ?? null, content: {}, page: null, theme: null, business: {} }] }
      if (s.startsWith('SELECT phone FROM owners')) return { rows: o.ownerPhone ? [{ phone: o.ownerPhone }] : [] }
      if (s.startsWith('SELECT l.tenant_id FROM billing_lines')) return { rows: o.autopay ? [{ tenant_id: 't9' }] : [] }
      if (s.startsWith('SELECT o.email, o.name FROM owner_tenants')) return { rows: [{ email: 'owner@example.com', name: 'Owner' }] }
      return { rows: [], rowCount: 0 }
    })
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.isTest.mockImplementation(async (p: string) => p === PHONE)
    h.removeLine.mockResolvedValue({ status: 'cancelled' })
  })

  it.each<[string, { owner: string; ownerPhone?: string }]>([
    ['the outreach owner', { owner: 'outreach-owner' }],
    ['an account on a test number', { owner: 'o2', ownerPhone: PHONE }],
    ['an account on the contact\'s own number, however written', { owner: 'o2', ownerPhone: '09000000017' }],
  ])('held by %s: deleted as before', async (_who, o) => {
    if (o.ownerPhone === '09000000017') h.isTest.mockImplementation(async (p: string) => p === PHONE)
    db(o)
    expect(await eraseContact('c1', 'admin:a1')).toMatchObject({ siteDeleted: true })
    expect(sqlCalls('DELETE FROM showcase_sites')).toHaveLength(1)
  })

  it('held by another account: one more confirmation, asked by the server too; then deleted', async () => {
    db({ owner: 'o2', ownerPhone: OTHER })
    const err = await eraseContact('c1', 'admin:a1').catch(e => e)
    expect(err).toBeInstanceOf(EraseConfirmNeededError)
    expect(err.message).toContain(`belongs to another account and is paid up to ${PAID.slice(0, 10)}`)
    expect(sqlCalls('DELETE')).toEqual([])
    expect(sqlCalls('COMMIT')).toEqual([])
    expect(await eraseContact('c1', 'admin:a1', { otherAccount: true })).toMatchObject({ siteDeleted: true })
    expect(sqlCalls('DELETE FROM showcase_sites')).toHaveLength(1)
  })

  it('a running autopay is ended the way billing ends a line, before any row goes', async () => {
    db({ owner: 'outreach-owner', autopay: true })
    h.removeLine.mockImplementation(async () => (expect(sqlCalls('BEGIN')).toEqual([]), { status: 'cancelled' }))
    expect(await eraseContact('c1', 'admin:a1')).toMatchObject({ siteDeleted: true })
    expect(h.removeLine).toHaveBeenCalledWith('t9', { kind: 'showcase_site', ref: 's1' }, { email: 'owner@example.com', name: 'Owner' })
  })

  it('an autopay that cannot be ended stops it all, in plain words, nothing deleted', async () => {
    db({ owner: 'outreach-owner', autopay: true })
    h.removeLine.mockRejectedValue(new Error('gateway down'))
    await expect(eraseContact('c1', 'admin:a1')).rejects.toThrow("The site's autopay could not be stopped, so nothing was deleted.")
    expect(sqlCalls('BEGIN')).toEqual([])
    expect(sqlCalls('DELETE')).toEqual([])
  })

  it('a contact that is not a test number is refused as before, whoever holds the site', async () => {
    h.isTest.mockResolvedValue(false)
    db({ owner: 'outreach-owner', autopay: true })
    await expect(eraseContact('c1', 'admin:a1', { otherAccount: true })).rejects.toThrow(`The site is paid up to ${PAID.slice(0, 10)}.`)
    expect(h.removeLine).not.toHaveBeenCalled()
    expect(sqlCalls('DELETE')).toEqual([])
  })
})

