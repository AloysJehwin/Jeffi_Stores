import { beforeEach, describe, expect, it, vi } from 'vitest'

const reg = vi.hoisted(() => ({ controlPlanePool: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => reg)
vi.mock('@/lib/auth/system-owners', () => ({
  outreachSystemEmail: () => 'outreach-system@shop.test',
  isSystemOwnerEmail: (e: string | null) => e === 'outreach-system@shop.test',
}))
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn() }))
vi.mock('@/lib/controller-auth/audit', () => audit)
const events = vi.hoisted(() => ({ publishSessionEvent: vi.fn(async () => {}) }))
vi.mock('@/lib/auth/session-events', () => events)

import { MOVES, mergeCustomers, mergePreview, recentMerges, undoMerge } from '@controller/lib/customers/merge'
import { PLATFORM_TENANT_ID } from '@/lib/tenant-registry/purge-rule'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const actor = { id: '33333333-3333-4333-8333-333333333333', email: 'ops@example.test' }

type Person = { id: string; email: string; name: string | null; phone: string | null; phone_verified_at: string | null; merged_into: string | null; created_at: string }
const person = (id: string, over: Partial<Person> = {}): Person => ({
  id, email: `${id.slice(0, 4)}@example.test`, name: null, phone: null, phone_verified_at: null, merged_into: null, created_at: '2026-01-01T00:00:00.000Z', ...over,
})
type Biz = { owner_id: string; id: string; slug: string; name: string; services: string[]; status: string }
const biz = (owner_id: string, id: string, services = ['store']): Biz => ({ owner_id, id, slug: id, name: `Business ${id}`, services, status: 'active' })

interface World {
  people: Person[]
  businesses?: Biz[]
  counts?: Record<string, unknown>
  same?: { reason: string; owners: string[] }[]
  /** Payout accounts by business, one map per read (before the moves, after them). */
  paid?: Record<string, string | null>[]
  sessions?: string[]
  sites?: { slug: string; name: string }[]
  locked?: Person[]
  moved?: Record<string, string[]>
  removed?: Record<string, unknown>[]
  bank?: string[]
  merge?: Record<string, unknown> | null
  mainNow?: { merged_into: string | null }
  fail?: RegExp
}

/** The pool the preview reads and the client the transaction writes through; every client statement is recorded. */
function world(w: World) {
  const counts = { wallet: 0, invoices: 0, invoiced: 0, conversations: 0, leads: 0, loose_bank: 0, stays: 0, ...w.counts }
  const query = vi.fn(async (sql: string, args: unknown[] = []) => {
    if (/WITH live AS/.test(sql)) return { rows: w.same ?? [] }
    if (/merged_into::text AS merged_into FROM owners/.test(sql)) return { rows: w.people.filter(p => (args[0] as string[]).includes(p.id)) }
    if (/FROM owners WHERE id = ANY/.test(sql)) return { rows: w.people.filter(p => (args[0] as string[]).includes(p.id)) }
    if (/AS wallet/.test(sql)) return { rows: [counts] }
    if (/FROM owner_tenants ot JOIN tenants t/.test(sql)) return { rows: (w.businesses ?? []).filter(b => (args[0] as string[]).includes(b.owner_id)) }
    if (/FROM showcase_sites WHERE owner_id = \$1/.test(sql)) return { rows: w.sites ?? [] }
    if (/FROM customer_merges m/.test(sql)) return { rows: [] }
    return { rows: [] }
  })
  let reads = 0
  const client = vi.fn(async (sql: string, args: unknown[] = []) => {
    if (w.fail?.test(sql)) throw new Error('deadlock detected')
    if (/FOR UPDATE/.test(sql) && /FROM owners WHERE id = ANY/.test(sql)) return { rows: w.locked ?? w.people }
    if (/^SELECT DISTINCT t\.id::text AS id/.test(sql)) {
      const mine = (w.businesses ?? []).filter(b => (args[0] as string[]).includes(b.owner_id))
      return { rows: [...new Map(mine.map(b => [b.id, { id: b.id, name: b.name }])).values()] }
    }
    if (/AS linked_account_id FROM tenants t WHERE t\.id = ANY/.test(sql)) {
      const at = w.paid?.[reads++] ?? w.paid?.at(-1) ?? {}
      return { rows: (args[0] as string[]).map(id => ({ id, linked_account_id: at[id] ?? null })) }
    }
    if (/^UPDATE auth_sessions SET revoked_at/.test(sql)) return { rows: (w.sessions ?? []).map(id => ({ id })), rowCount: (w.sessions ?? []).length }
    if (/^UPDATE tenant_bank_accounts b SET tenant_id = s\.tenant_id/.test(sql)) return { rows: (w.bank ?? []).map(id => ({ id })), rowCount: (w.bank ?? []).length }
    if (/^DELETE FROM owner_tenants/.test(sql)) return { rows: w.removed ?? [], rowCount: (w.removed ?? []).length }
    if (/^UPDATE owner_tenants SET owner_id = \$1 WHERE owner_id = \$2/.test(sql)) return rowsOf(w.moved?.['owner_tenants.owner_id'])
    const move = sql.match(/^UPDATE (\w+) t SET (\w+) = \$1/)
    if (move) return rowsOf(w.moved?.[`${move[1]}.${move[2]}`])
    if (/^INSERT INTO customer_merges/.test(sql)) return { rows: [{ id: 'merge-1' }] }
    if (/FROM customer_merges WHERE id = \$1 FOR UPDATE/.test(sql)) return { rows: w.merge ? [w.merge] : [] }
    if (/^SELECT merged_into FROM owners WHERE id = \$1 FOR UPDATE/.test(sql)) return { rows: [w.mainNow ?? { merged_into: null }] }
    return { rows: [], rowCount: 1 }
  })
  const release = vi.fn()
  const connect = vi.fn(async () => ({ query: client, release }))
  reg.controlPlanePool.mockReturnValue({ query, connect })
  const sent = () => client.mock.calls.map(c => String(c[0]))
  const call = (re: RegExp) => client.mock.calls.find(c => re.test(String(c[0])))
  return { query, client, connect, release, sent, call }
}
const rowsOf = (keys?: string[]) => ({ rows: (keys ?? []).map(k => ({ k })), rowCount: (keys ?? []).length })

beforeEach(() => vi.clearAllMocks())

describe('mergePreview', () => {
  it('is null when either customer is unknown', async () => {
    world({ people: [person(A)] })
    await expect(mergePreview(A, B)).resolves.toBeNull()
  })

  it('lists the businesses, sites, money, conversations and leads that move', async () => {
    const w = world({
      people: [person(A, { name: 'Asha', created_at: '2026-01-01T00:00:00.000Z' }), person(B, { name: 'Asha K', phone: '+919800000002', created_at: '2026-03-01T00:00:00.000Z' })],
      businesses: [biz(A, 't-shared', ['store']), biz(B, 't-store', ['store']), biz(B, 't-shared', ['store'])],
      counts: { wallet: 1250.5, invoices: 3, invoiced: 4720, conversations: 2, leads: 1, stays: 1 },
      sites: [{ slug: 'asha-studio', name: 'Asha Studio' }],
    })
    const p = await mergePreview(A, B)
    expect(p?.blocker).toBeNull()
    expect(p?.moves.businesses.map(b => b.id)).toEqual(['t-store'])
    expect(p?.moves.shared.map(b => b.id)).toEqual(['t-shared'])
    expect(p?.moves).toMatchObject({ walletInr: 1250.5, invoices: 3, invoicedInr: 4720, conversations: 2, leads: 1, sites: [{ slug: 'asha-studio', name: 'Asha Studio' }] })
    expect(p?.stays).toBe(1)
    expect(p?.phoneMoves).toBe(true)
    // Wallet and invoices are counted only for the businesses that change hands.
    const counted = w.query.mock.calls.find(c => /AS wallet/.test(String(c[0])))
    expect(counted?.[1]).toEqual([A, B, ['t-store'], PLATFORM_TENANT_ID])
  })

  it('refuses the same customer twice, a merged one and the outreach system', async () => {
    world({ people: [person(A)] })
    await expect(mergePreview(A, A)).resolves.toMatchObject({ blocker: 'same' })
    world({ people: [person(A), person(B, { merged_into: A })] })
    await expect(mergePreview(A, B)).resolves.toMatchObject({ blocker: 'merged' })
    world({ people: [person(A, { email: 'outreach-system@shop.test' }), person(B)] })
    await expect(mergePreview(A, B)).resolves.toMatchObject({ blocker: 'system' })
  })

  it('refuses the platform\u2019s own workspace and a store between application and going live, naming it', async () => {
    world({ people: [person(A), person(B)], counts: { platform: true } })
    await expect(mergePreview(A, B)).resolves.toMatchObject({ blocker: 'flagship', blockedBy: null })
    const w = world({ people: [person(A), person(B)], counts: { pending: 'Asha Studio' } })
    await expect(mergePreview(A, B)).resolves.toMatchObject({ blocker: 'pending', blockedBy: 'Asha Studio' })
    const counted = w.query.mock.calls.find(c => /AS wallet/.test(String(c[0])))
    expect(String(counted?.[0])).toMatch(/t\.id = \$4 OR t\.kind = 'flagship'/)
    expect(String(counted?.[0])).toMatch(/t\.status IN \('pending_approval', 'awaiting_payment', 'provisioning'\) OR t\.store_request IS NOT NULL/)
    expect(counted?.[1]).toEqual([A, B, [], PLATFORM_TENANT_ID])
  })

  it('says whether the "same customer?" list links the two', async () => {
    world({ people: [person(A), person(B)], same: [{ reason: 'phone', owners: [A, B] }] })
    await expect(mergePreview(A, B)).resolves.toMatchObject({ matched: true })
    world({ people: [person(A), person(B)], same: [{ reason: 'mail', owners: [A, '44444444-4444-4444-8444-444444444444'] }] })
    await expect(mergePreview(A, B)).resolves.toMatchObject({ matched: false })
  })

  it('refuses when the other has bank details of its own and more than one business to move', async () => {
    world({ people: [person(A), person(B)], businesses: [biz(B, 't-1'), biz(B, 't-2')], counts: { loose_bank: 1 } })
    await expect(mergePreview(A, B)).resolves.toMatchObject({ blocker: 'bank' })
    world({ people: [person(A), person(B)], businesses: [biz(B, 't-1')], counts: { loose_bank: 1 } })
    await expect(mergePreview(A, B)).resolves.toMatchObject({ blocker: null })
  })
})

describe('mergeCustomers', () => {
  const pair = () => [person(A, { name: 'Asha' }), person(B, { name: 'Asha K', phone: '+919800000002', phone_verified_at: '2026-02-02T00:00:00.000Z' })]

  it('refuses a name neither customer has, and a blocked pair, before writing anything', async () => {
    const w = world({ people: pair() })
    await expect(mergeCustomers(A, B, { name: 'Someone else', actor })).resolves.toEqual({ ok: false, error: 'nameInvalid' })
    world({ people: [person(A), person(B, { merged_into: A })] })
    await expect(mergeCustomers(A, B, { name: null, actor })).resolves.toEqual({ ok: false, error: 'merged' })
    world({ people: [person(A), person(B)], counts: { pending: 'Asha Studio' } })
    await expect(mergeCustomers(A, B, { name: null, actor })).resolves.toEqual({ ok: false, error: 'pending', store: 'Asha Studio' })
    expect(w.connect).not.toHaveBeenCalled()
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('moves everything in one transaction, records it for the way back and logs it', async () => {
    const w = world({
      people: pair(),
      businesses: [biz(A, 't-shared'), biz(B, 't-store'), biz(B, 't-shared')],
      removed: [{ id: 'ot-dup', tenant_id: 't-shared', role: 'owner', created_at: '2026-01-05T00:00:00.000Z' }],
      moved: { 'owner_tenants.owner_id': ['ot-1'], 'showcase_sites.owner_id': ['s-1'], 'outreach_contacts.claimed_owner_id': ['c-9'], 'onboarding_drafts.owner_id': [] },
      bank: ['bank-1'],
    })
    await expect(mergeCustomers(A, B, { name: 'Asha K', actor })).resolves.toEqual({ ok: true, mergeId: 'merge-1' })
    const sent = w.sent()
    expect(sent[0]).toBe('BEGIN')
    expect(sent[sent.length - 1]).toBe('COMMIT')
    // Every table that points at a customer is asked, and a row the main one has already stays.
    expect(sent.filter(s => / t SET \w+ = \$1 WHERE t\.\w+ = \$2/.test(s))).toHaveLength(MOVES.length)
    expect(w.call(/^UPDATE onboarding_drafts t/)?.[0]).toMatch(/NOT EXISTS \(SELECT 1 FROM onboarding_drafts x WHERE x\.owner_id = \$1\)/)
    // The phone moves only because the main one has none; the chosen name is kept.
    expect(w.call(/SET phone = \$2, phone_verified_at = \$3/)?.[1]).toEqual([A, '+919800000002', '2026-02-02T00:00:00.000Z'])
    expect(w.call(/SET name = \$2/)?.[1]).toEqual([A, 'Asha K'])
    expect(w.call(/SET merged_into = \$1, merged_at = now\(\)/)?.[1]).toEqual([A, B])
    const rec = w.call(/^INSERT INTO customer_merges/)?.[1] as unknown[]
    expect(JSON.parse(rec[2] as string)).toEqual({ 'owner_tenants.owner_id': ['ot-1'], 'showcase_sites.owner_id': ['s-1'], 'outreach_contacts.claimed_owner_id': ['c-9'] })
    expect(JSON.parse(rec[3] as string)).toEqual([{ id: 'ot-dup', tenant_id: 't-shared', role: 'owner', created_at: '2026-01-05T00:00:00.000Z' }])
    expect(JSON.parse(rec[4] as string)).toEqual({ bank: ['bank-1'], phone: { value: '+919800000002', verifiedAt: '2026-02-02T00:00:00.000Z' }, name: { was: 'Asha', now: 'Asha K' } })
    expect(rec[6]).toBe('ops@example.test')
    expect(audit.controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'merge', entityType: 'owner', entityId: A, metadata: expect.objectContaining({ mergeId: 'merge-1', mergedOwnerId: B, businesses: 1 }) }))
    expect(w.release).toHaveBeenCalledTimes(1)
  })

  it('signs both out in the same transaction', async () => {
    const w = world({ people: pair(), sessions: ['sess-a', 'sess-b'] })
    await expect(mergeCustomers(A, B, { name: null, actor })).resolves.toMatchObject({ ok: true })
    const sent = w.sent()
    const ended = sent.findIndex(s => /^UPDATE auth_sessions SET revoked_at = now\(\)/.test(s))
    expect(ended).toBeGreaterThan(0)
    expect(ended).toBeLessThan(sent.indexOf('COMMIT'))
    expect(sent[ended]).toMatch(/principal_type = 'owner' AND principal_id = ANY\(\$1::uuid\[\]\) AND revoked_at IS NULL/)
    expect(w.call(/^UPDATE auth_sessions/)?.[1]).toEqual([[A, B]])
    expect(events.publishSessionEvent.mock.calls).toEqual([['sess-a', { type: 'logout', reason: 'revoked' }], ['sess-b', { type: 'logout', reason: 'revoked' }]])
  })

  it('merges nothing when a business would be paid into another account, and names it', async () => {
    const w = world({
      people: pair(),
      businesses: [biz(A, 't-main'), biz(B, 't-store')],
      paid: [{ 't-main': 'acc_main', 't-store': 'acc_other' }, { 't-main': 'acc_main', 't-store': 'acc_main' }],
    })
    await expect(mergeCustomers(A, B, { name: null, actor })).resolves.toEqual({ ok: false, error: 'payout', store: 'Business t-store' })
    const sent = w.sent()
    expect(sent.at(-1)).toBe('ROLLBACK')
    expect(sent).not.toContain('COMMIT')
    expect(w.call(/^INSERT INTO customer_merges/)).toBeUndefined()
    expect(w.call(/^UPDATE auth_sessions/)).toBeUndefined()
    expect(audit.controllerAudit).not.toHaveBeenCalled()
    // Every business of both is read before the first move and after the last.
    const reads = sent.flatMap((s, i) => (/AS linked_account_id FROM tenants t/.test(s) ? [i] : []))
    expect(reads).toHaveLength(2)
    expect(reads[0]).toBeLessThan(sent.findIndex(s => /^UPDATE tenant_bank_accounts b SET tenant_id/.test(s)))
    expect(reads[1]).toBeGreaterThan(sent.findIndex(s => /SET merged_into = \$1, merged_at = now\(\)/.test(s)))
    expect(w.client.mock.calls[reads[0]][1]).toEqual([['t-main', 't-store']])
  })

  it('keeps the main one’s name and phone when it has them', async () => {
    const w = world({ people: [person(A, { name: 'Asha', phone: '+919800000001' }), person(B, { name: 'Asha K', phone: '+919800000002' })] })
    await expect(mergeCustomers(A, B, { name: null, actor })).resolves.toMatchObject({ ok: true })
    expect(w.call(/SET phone = \$2/)).toBeUndefined()
    expect(w.call(/SET name = \$2/)).toBeUndefined()
    const rec = w.call(/^INSERT INTO customer_merges/)?.[1] as unknown[]
    expect(JSON.parse(rec[4] as string)).toEqual({})
  })

  it('stops when the other was merged meanwhile', async () => {
    const w = world({ people: pair(), locked: [person(A), person(B, { merged_into: '44444444-4444-4444-8444-444444444444' })] })
    await expect(mergeCustomers(A, B, { name: null, actor })).resolves.toEqual({ ok: false, error: 'merged' })
    expect(w.sent()).toContain('ROLLBACK')
    expect(w.call(/^INSERT INTO customer_merges/)).toBeUndefined()
    expect(w.release).toHaveBeenCalled()
  })

  it('rolls everything back when a step fails', async () => {
    const w = world({ people: pair(), fail: /^UPDATE showcase_sites t/ })
    await expect(mergeCustomers(A, B, { name: null, actor })).rejects.toThrow('deadlock detected')
    expect(w.sent()).toContain('ROLLBACK')
    expect(w.sent()).not.toContain('COMMIT')
    expect(audit.controllerAudit).not.toHaveBeenCalled()
    expect(w.release).toHaveBeenCalled()
  })
})

describe('undoMerge', () => {
  const record = (over: Record<string, unknown> = {}) => ({
    main: A, merged: B, undone_at: null,
    moved: { 'owner_tenants.owner_id': ['ot-1'], 'showcase_sites.owner_id': ['s-1', 's-2'] },
    removed: [{ id: 'ot-dup', tenant_id: 't-shared', role: 'owner', created_at: '2026-01-05T00:00:00.000Z' }],
    before: { bank: ['bank-1'], phone: { value: '+919800000002', verifiedAt: null }, name: { was: 'Asha', now: 'Asha K' } },
    ...over,
  })

  it('refuses an unknown merge, one already undone and one the main customer was merged on from', async () => {
    let w = world({ people: [], merge: null })
    await expect(undoMerge('merge-1', { actor })).resolves.toEqual({ ok: false, error: 'notFound' })
    expect(w.sent()).toContain('ROLLBACK')
    w = world({ people: [], merge: record({ undone_at: '2026-12-01T00:00:00.000Z' }) })
    await expect(undoMerge('merge-1', { actor })).resolves.toEqual({ ok: false, error: 'undone' })
    w = world({ people: [], merge: record(), mainNow: { merged_into: '44444444-4444-4444-8444-444444444444' } })
    await expect(undoMerge('merge-1', { actor })).resolves.toEqual({ ok: false, error: 'laterMerge' })
    expect(w.sent()).not.toContain('COMMIT')
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('moves back exactly what moved and restores the rest', async () => {
    const w = world({ people: [], merge: record(), sessions: ['sess-1'] })
    await expect(undoMerge('merge-1', { actor })).resolves.toEqual({ ok: true })
    expect(w.call(/^UPDATE owner_tenants SET owner_id = \$1 WHERE id::text = ANY/)?.[1]).toEqual([B, A, ['ot-1']])
    expect(w.call(/^UPDATE showcase_sites SET owner_id = \$1/)?.[1]).toEqual([B, A, ['s-1', 's-2']])
    expect(w.call(/^UPDATE outreach_contacts/)).toBeUndefined()
    expect(w.call(/^INSERT INTO owner_tenants/)?.[1]).toEqual([B, JSON.stringify(record().removed)])
    // A link comes back only to a business that still exists.
    expect(w.call(/^INSERT INTO owner_tenants/)?.[0]).toMatch(/JOIN tenants t ON t\.id = r\.tenant_id/)
    expect(w.call(/SET tenant_id = NULL/)?.[1]).toEqual([['bank-1'], B])
    expect(w.call(/SET phone = \$2, phone_verified_at = \$3/)?.[1]).toEqual([B, '+919800000002', null])
    // A name changed since the merge stays.
    expect(w.call(/SET name = \$2/)?.[0]).toMatch(/name IS NOT DISTINCT FROM \$3/)
    expect(w.call(/SET merged_into = NULL/)?.[1]).toEqual([B])
    expect(w.call(/SET undone_at = now\(\)/)?.[1]).toEqual(['merge-1', 'ops@example.test'])
    expect(w.call(/^UPDATE auth_sessions/)?.[1]).toEqual([[A, B]])
    expect(events.publishSessionEvent).toHaveBeenCalledWith('sess-1', { type: 'logout', reason: 'revoked' })
    expect(w.sent().at(-1)).toBe('COMMIT')
    expect(audit.controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'merge_undo', entityId: A, metadata: { mergeId: 'merge-1', mergedOwnerId: B } }))
  })

  it('changes nothing when a business would be paid into another account', async () => {
    const w = world({
      people: [], merge: record(), businesses: [biz(A, 't-shared'), biz(B, 't-store')],
      paid: [{ 't-shared': 'acc_a', 't-store': 'acc_b' }, { 't-shared': 'acc_a', 't-store': 'acc_a' }],
    })
    await expect(undoMerge('merge-1', { actor })).resolves.toEqual({ ok: false, error: 'payout', store: 'Business t-store' })
    expect(w.sent().at(-1)).toBe('ROLLBACK')
    expect(w.call(/SET undone_at = now\(\)/)).toBeUndefined()
    expect(w.call(/^UPDATE auth_sessions/)).toBeUndefined()
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })
})

describe('recentMerges', () => {
  it('names both customers and counts the businesses that moved', async () => {
    const query = vi.fn(async () => ({
      rows: [{
        id: 'merge-1', created_at: '2026-12-20T10:00:00.000Z', undone_at: null, merged_by: 'ops@example.test', summary: { businesses: 2 },
        main_id: A, main_email: 'asha@example.test', main_name: 'Asha', merged_id: B, merged_email: 'asha.k@example.test', merged_name: null,
      }],
    }))
    reg.controlPlanePool.mockReturnValue({ query })
    await expect(recentMerges(5)).resolves.toEqual([{
      id: 'merge-1',
      main: { id: A, email: 'asha@example.test', name: 'Asha' },
      merged: { id: B, email: 'asha.k@example.test', name: null },
      businesses: 2, mergedBy: 'ops@example.test', createdAt: '2026-12-20T10:00:00.000Z', undoneAt: null,
    }])
    expect((query.mock.calls[0] as unknown[])[1]).toEqual([5])
  })
})
