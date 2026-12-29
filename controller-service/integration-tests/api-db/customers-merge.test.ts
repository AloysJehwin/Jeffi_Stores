// @vitest-environment node
//
// Merging customers against a real database: where each business is paid (the one payout rule, compared with the query
// it replaced), merge and undo refusing to move a business's payouts, both customers signed out, the incident rows
// moving and coming back, links to removed businesses on the way back, the payouts page working on the chosen store,
// and every column that points at a customer either moving or named with the reason it stays. Made-up data; Route and
// the session pub/sub are stubbed.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeOwnerSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

let ownerSidCookie: string | undefined
vi.mock('next/headers', () => ({
  cookies: vi.fn().mockResolvedValue({ get: (name: string) => (name === 'owner_sid' && ownerSidCookie ? { value: ownerSidCookie } : undefined) }),
  headers: vi.fn().mockResolvedValue(new Headers()),
}))
const route = vi.hoisted(() => ({ configureRouteSettlement: vi.fn(async () => ({ ok: true })) }))
vi.mock('@/lib/payments/razorpay-route', () => route)
vi.mock('@/lib/auth/session-events', () => ({ publishSessionEvent: vi.fn(async () => {}) }))
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: vi.fn(async () => {}) }))

// The query resolvePayoutTarget and the subscription checkout used before the shared rule.
const OLD = `SELECT t.id::text AS id, COALESCE(
  (SELECT b.linked_account_id FROM tenant_bank_accounts b JOIN owner_tenants ot ON ot.owner_id = b.owner_id
    WHERE ot.tenant_id = t.id AND b.linked_account_id IS NOT NULL ORDER BY b.created_at DESC LIMIT 1),
  t.razorpay_linked_account_id) AS linked_account_id FROM tenants t WHERE t.id = ANY($1::uuid[])`

// Columns pointing at a customer that a merge leaves where they are, and why.
const KEPT: Record<string, string> = {
  'owner_tenants.owner_id': 'moved by its own step: a business both run keeps one link, the dropped one is recorded for the way back',
  'tenant_bank_accounts.owner_id': 'bank details never move: the other’s row is pinned to the business it brings',
  'customer_merges.main_owner_id': 'the merge record names both',
  'customer_merges.merged_owner_id': 'the merge record names both',
  'onboarding_reminders.owner_id': 'reminders sent to that customer’s own mail; the cap of two stays with it',
  'site_studio_corrections.owner_id': 'a weekly count of free AI changes; the kept one keeps its own count',
  'store_previews.taken_by': 'who signed up from a preview: history',
  'analytics_dashboards.owner_id': 'a store admin’s dashboards: owner_id is the admin user, not a customer',
}

describe.skipIf(!API_DB_ENABLED)('merging customers (real DB)', () => {
  let cp: any
  let merge: typeof import('@controller/lib/customers/merge')
  let payout: typeof import('@/lib/payments/payout-account')
  let settlement: typeof import('@/lib/payments/route-settlement')
  let ownerSession: typeof import('@/lib/auth/owner-session')
  let bankVerifyR: any, bankUpiR: any
  const tag = crypto.randomBytes(3).toString('hex')
  const owners: string[] = []
  const tenants: string[] = []
  const incidents: string[] = []
  const actor = { id: null, email: 'ops@jeffi.test' }
  let stamp = 0

  const person = async (name: string) => {
    const id = crypto.randomUUID()
    await cp.query(`INSERT INTO owners (id, email, name) VALUES ($1, $2, $3)`, [id, `cm-${tag}-${name}@jeffi.test`, name])
    owners.push(id)
    return id
  }
  const store = async (name: string, of: string[], linked: string | null = null, status = 'active') => {
    const id = crypto.randomUUID()
    await cp.query(
      `INSERT INTO tenants (id, slug, display_name, status, service_types, razorpay_linked_account_id) VALUES ($1, $2, $3, $4, '{store}'::text[], $5)`,
      [id, `cm-${tag}-${name.toLowerCase().replace(/\W+/g, '-')}`, name, status, linked]
    )
    for (const o of of) await cp.query(`INSERT INTO owner_tenants (owner_id, tenant_id) VALUES ($1, $2)`, [o, id])
    tenants.push(id)
    return id
  }
  // Rows made later are newer: the rules read the newest row first.
  const bank = (ownerId: string, linked: string | null) =>
    cp.query(
      `INSERT INTO tenant_bank_accounts (owner_id, account_number, ifsc, holder_name, verification_status, linked_account_id, created_at)
       VALUES ($1, '111122223333', 'HDFC0001234', 'Test', 'verified', $2, now() - make_interval(days => $3))`,
      [ownerId, linked, 100 - ++stamp]
    )
  const session = async (ownerId: string) =>
    (await cp.query(`INSERT INTO auth_sessions (principal_type, principal_id, expires_at) VALUES ('owner', $1, now() + interval '1 day') RETURNING id::text AS id`, [ownerId])).rows[0].id as string
  const accounts = async (ids: string[]) => Object.fromEntries(await payout.payoutAccounts(cp, ids))
  const old = async (ids: string[]) => Object.fromEntries((await cp.query(OLD, [ids])).rows.map((r: any) => [r.id, r.linked_account_id]))

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    merge = await import('@controller/lib/customers/merge')
    payout = await import('@/lib/payments/payout-account')
    settlement = await import('@/lib/payments/route-settlement')
    ownerSession = await import('@/lib/auth/owner-session')
    bankVerifyR = await import('@controller/app/api/(ecom)/ecom/bank/verify/route')
    bankUpiR = await import('@controller/app/api/(ecom)/ecom/bank/upi/route')
  })

  afterAll(async () => {
    const q = (sql: string, p: unknown[]) => cp.query(sql, p).catch(() => {})
    await q(`DELETE FROM support_incidents WHERE id = ANY($1::uuid[])`, [incidents])
    await q(`DELETE FROM linked_account_settlements WHERE id LIKE $1`, [`setl_${tag}%`])
    await q(`DELETE FROM customer_merges WHERE main_owner_id = ANY($1::uuid[]) OR merged_owner_id = ANY($1::uuid[])`, [owners])
    await q(`DELETE FROM auth_sessions WHERE principal_type = 'owner' AND principal_id = ANY($1::uuid[])`, [owners])
    await q(`DELETE FROM tenant_bank_accounts WHERE owner_id = ANY($1::uuid[])`, [owners])
    await q(`DELETE FROM owner_tenants WHERE owner_id = ANY($1::uuid[]) OR tenant_id = ANY($2::uuid[])`, [owners, tenants])
    await q(`DELETE FROM tenants WHERE id = ANY($1::uuid[])`, [tenants])
    await q(`UPDATE owners SET merged_into = NULL WHERE id = ANY($1::uuid[])`, [owners])
    await q(`DELETE FROM owners WHERE id = ANY($1::uuid[])`, [owners])
    await endPool()
  })

  it('pays every business of a customer never merged where the old query did', async () => {
    const [o1, o2, o3, o4, o5, o6, o7] = await Promise.all(['one', 'two', 'three', 'four', 'five', 'six', 'seven'].map(person))
    const own = await store('Own Account', [o1], 'acc_t1')
    await bank(o1, 'acc_o1')
    const twoA = await store('Two A', [o2], 'acc_t2a')
    const twoB = await store('Two B', [o2])
    await bank(o2, 'acc_o2')
    // Re-provisioned: the account stands only on the owner's row.
    const again = await store('Again', [o3])
    await bank(o3, 'acc_o3')
    const noBank = await store('No Bank', [o4], 'acc_t4')
    const notLinked = await store('Not Linked', [o5], 'acc_t5')
    await bank(o5, null)
    const shared = await store('Shared', [o6, o7])
    await bank(o6, 'acc_o6')
    await bank(o7, 'acc_o7')
    const ids = [own, twoA, twoB, again, noBank, notLinked, shared]
    expect(await accounts(ids)).toEqual(await old(ids))
    expect(await accounts(ids)).toEqual({ [own]: 'acc_o1', [twoA]: 'acc_o2', [twoB]: 'acc_o2', [again]: 'acc_o3', [noBank]: 'acc_t4', [notLinked]: 'acc_t5', [shared]: 'acc_o7' })
    expect(await payout.payoutAccount(cp, again)).toBe('acc_o3')
  })

  it('keeps paying the moved business into its own account after a merge, and the way back', async () => {
    const a = await person('kept')
    const b = await person('merged')
    const ta = await store('Kept Shop', [a], 'acc_a')
    await bank(a, 'acc_a')
    const tb = await store('Moved Shop', [b], 'acc_b')
    await bank(b, 'acc_b')
    const incident = (await cp.query(`INSERT INTO support_incidents (title) VALUES ('Checkout slow') RETURNING id::text AS id`)).rows[0].id
    incidents.push(incident)
    await cp.query(`INSERT INTO support_incident_reports (incident_id, source, conversation_id, owner_id, channel) VALUES ($1, 'owner', $2, $3, 'chat')`, [incident, crypto.randomUUID(), b])
    await cp.query(`INSERT INTO support_incident_events (incident_id, kind, owner_id) VALUES ($1, 'owner_note', $2)`, [incident, b])
    const sessions = [await session(a), await session(b)]

    const done = await merge.mergeCustomers(a, b, { name: null, actor })
    expect(done).toMatchObject({ ok: true })
    expect(await accounts([ta, tb])).toEqual({ [ta]: 'acc_a', [tb]: 'acc_b' })
    // What the old query would have done: the moved business paid into the kept one's account.
    expect((await old([tb]))[tb]).toBe('acc_a')
    expect((await settlement.resolvePayoutTarget(tb))?.linkedAccountId).toBe('acc_b')
    const ended = await cp.query(`SELECT count(*)::int AS n FROM auth_sessions WHERE id = ANY($1::uuid[]) AND revoked_at IS NOT NULL`, [sessions])
    expect(ended.rows[0].n).toBe(2)
    const incidentOwners = async () =>
      (await cp.query(`SELECT owner_id::text AS o FROM support_incident_reports WHERE incident_id = $1 UNION ALL SELECT owner_id::text FROM support_incident_events WHERE incident_id = $1`, [incident])).rows.map((r: any) => r.o)
    expect(await incidentOwners()).toEqual([a, a])

    const again = [await session(a), await session(b)]
    await expect(merge.undoMerge((done as { mergeId: string }).mergeId, { actor })).resolves.toEqual({ ok: true })
    expect(await accounts([ta, tb])).toEqual({ [ta]: 'acc_a', [tb]: 'acc_b' })
    expect((await cp.query(`SELECT owner_id::text AS o FROM owner_tenants WHERE tenant_id = $1`, [tb])).rows).toEqual([{ o: b }])
    expect((await cp.query(`SELECT tenant_id FROM tenant_bank_accounts WHERE owner_id = $1`, [b])).rows).toEqual([{ tenant_id: null }])
    expect(await incidentOwners()).toEqual([b, b])
    const endedAgain = await cp.query(`SELECT count(*)::int AS n FROM auth_sessions WHERE id = ANY($1::uuid[]) AND revoked_at IS NOT NULL`, [again])
    expect(endedAgain.rows[0].n).toBe(2)
  })

  it('files a settlement and a new linked account under the business they belong to', async () => {
    const m = await person('files')
    const n = await person('filed')
    // Both accounts stand only on the bank rows.
    const tm = await store('Files Shop', [m])
    await bank(m, 'acc_m')
    const tn = await store('Filed Shop', [n])
    await bank(n, 'acc_n')
    expect(await merge.mergeCustomers(m, n, { name: null, actor })).toMatchObject({ ok: true })
    const file = async (id: string, linked: string) => {
      expect(await settlement.recordLinkedSettlement({ settlement: { id, amount: 10000, status: 'processed' }, linkedAccountId: linked })).toBe(true)
      return (await cp.query(`SELECT tenant_id::text AS t FROM linked_account_settlements WHERE id = $1`, [id])).rows[0]?.t
    }
    expect(await file(`setl_${tag}_n`, 'acc_n')).toBe(tn)
    expect(await file(`setl_${tag}_m`, 'acc_m')).toBe(tm)
    const reg = await import('@/lib/tenant-registry')
    const linked = async (o: string) => (await cp.query(`SELECT linked_account_id FROM tenant_bank_accounts WHERE owner_id = $1`, [o])).rows[0].linked_account_id
    await reg.persistLinkedAccountToOwnerBank(m, 'acc_n2', tn)
    expect([await linked(m), await linked(n)]).toEqual(['acc_m', 'acc_n2'])
    await reg.persistLinkedAccountToOwnerBank(m, 'acc_m2', tm)
    expect([await linked(m), await linked(n)]).toEqual(['acc_m2', 'acc_n2'])
    expect(await accounts([tm, tn])).toEqual({ [tm]: 'acc_m2', [tn]: 'acc_n2' })
  })

  it('merges nothing when a business would be paid into another account, and names it', async () => {
    const c = await person('first')
    const d = await person('second')
    // Both run the shared shop; it is paid into d's newer account until d is merged.
    const shop = await store('Shared Corner', [c, d])
    const own = await store('Second Own', [d], 'acc_d')
    await bank(c, 'acc_c')
    await bank(d, 'acc_d')
    await expect(merge.mergeCustomers(c, d, { name: null, actor })).resolves.toEqual({ ok: false, error: 'payout', store: 'Shared Corner' })
    expect((await cp.query(`SELECT merged_into FROM owners WHERE id = $1`, [d])).rows[0].merged_into).toBeNull()
    expect((await cp.query(`SELECT tenant_id FROM tenant_bank_accounts WHERE owner_id = $1`, [d])).rows).toEqual([{ tenant_id: null }])
    const links = await cp.query(`SELECT tenant_id::text AS t FROM owner_tenants WHERE owner_id = $1 ORDER BY tenant_id`, [d])
    expect(links.rows.map((r: any) => r.t)).toEqual([shop, own].sort())
    expect((await cp.query(`SELECT count(*)::int AS n FROM customer_merges WHERE merged_owner_id = $1`, [d])).rows[0].n).toBe(0)
  })

  it('undoes a merge whose shared business was removed since', async () => {
    const e = await person('stays')
    const f = await person('goes')
    const shared = await store('Closed Later', [e, f], 'acc_shared')
    const own = await store('Goes Own', [f], 'acc_f')
    const done = await merge.mergeCustomers(e, f, { name: null, actor })
    expect(done).toMatchObject({ ok: true })
    await cp.query(`DELETE FROM owner_tenants WHERE tenant_id = $1`, [shared])
    await cp.query(`DELETE FROM tenants WHERE id = $1`, [shared])
    await expect(merge.undoMerge((done as { mergeId: string }).mergeId, { actor })).resolves.toEqual({ ok: true })
    expect((await cp.query(`SELECT tenant_id::text AS t FROM owner_tenants WHERE owner_id = $1`, [f])).rows).toEqual([{ t: own }])
  })

  it('names a store between application and going live', async () => {
    const g = await person('applies')
    const h = await person('other')
    await store('Waiting Shop', [h], null, 'pending_approval')
    await expect(merge.mergePreview(g, h)).resolves.toMatchObject({ blocker: 'pending', blockedBy: 'Waiting Shop' })
    await expect(merge.mergeCustomers(g, h, { name: null, actor })).resolves.toEqual({ ok: false, error: 'pending', store: 'Waiting Shop' })
  })

  it('shows and corrects the chosen store’s own bank details, and its account is the one told', async () => {
    const j = await person('portal')
    const k = await person('joined')
    await store('Portal Shop', [j], 'acc_j')
    await bank(j, 'acc_j')
    const tk = await store('Joined Shop', [k], 'acc_k')
    await bank(k, 'acc_k')
    expect(await merge.mergeCustomers(j, k, { name: null, actor })).toMatchObject({ ok: true })
    ownerSidCookie = (await makeOwnerSession(ownerSession, `cm-${tag}-portal@jeffi.test`)).sid
    const slug = (await cp.query(`SELECT slug FROM tenants WHERE id = $1`, [tk])).rows[0].slug
    const body = { accountNumber: '999988887777', ifsc: 'ICIC0000001', holderName: 'Joined Shop' }
    const row = async (o: string) => (await cp.query(`SELECT account_number, upi_id, verification_status FROM tenant_bank_accounts WHERE owner_id = $1`, [o])).rows[0]

    const res = await bankVerifyR.POST(await apiRequest('POST', `http://localhost/api/ecom/bank/verify?tenant=${slug}`, { body }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ status: 'verified', pushedToRoute: true })
    expect(route.configureRouteSettlement).toHaveBeenLastCalledWith('acc_k', { accountNumber: '999988887777', ifsc: 'ICIC0000001', beneficiaryName: 'Joined Shop' })
    expect(await row(k)).toMatchObject({ account_number: '999988887777', verification_status: 'verified' })
    expect((await row(j)).account_number).toBe('111122223333')

    const upi = await bankUpiR.PATCH(await apiRequest('PATCH', `http://localhost/api/ecom/bank/upi?tenant=${slug}`, { body: { upiId: 'joined@okaxis' } }))
    expect(upi.status).toBe(200)
    expect((await row(k)).upi_id).toBe('joined@okaxis')
    expect((await row(j)).upi_id).toBeNull()

    // Without a store named (onboarding), the owner's own row as before.
    const mine = await bankVerifyR.POST(await apiRequest('POST', `http://localhost/api/ecom/bank/verify`, { body: { ...body, accountNumber: '555566667777' } }))
    expect(mine.status).toBe(200)
    expect(route.configureRouteSettlement).toHaveBeenLastCalledWith('acc_j', expect.objectContaining({ accountNumber: '555566667777' }))
    expect((await row(j)).account_number).toBe('555566667777')
    expect((await row(k)).account_number).toBe('999988887777')
    ownerSidCookie = undefined
  })

  it('moves or names with a reason every column that points at a customer', async () => {
    const r = await cp.query(`
      SELECT c.relname || '.' || a.attname AS col
        FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY(k.conkey)
       WHERE k.contype = 'f' AND k.confrelid = 'public.owners'::regclass AND c.relname <> 'owners'
      UNION
      SELECT table_name || '.' || column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND data_type = 'uuid' AND (column_name = 'owner_id' OR column_name LIKE '%\\_owner\\_id')`)
    const moves = new Set(merge.MOVES.map(m => `${m.table}.${m.col}`))
    const unlisted = r.rows.map((x: { col: string }) => x.col).filter((c: string) => !moves.has(c) && !KEPT[c]).sort()
    expect(unlisted, 'add each to MOVES in lib/customers/merge.ts, or to KEPT here with the reason it stays').toEqual([])
  })
})
