import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { isSystemOwnerEmail } from '@/lib/auth/system-owners'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { payoutAccounts } from '@/lib/payments/payout-account'
import { PLATFORM_TENANT_ID } from '@/lib/tenant-registry/purge-rule'
import { customerCards, inOneGroup } from './same'
import type { MergeBlocker, MergePreview, MergeRecord, MergeResult, UndoResult } from './types'

// Merging one customer (the other) into another (the main one): the other's businesses with their stores, sites,
// wallets and invoices, its conversations and leads and the rest of what points at it move to the main one. A row the
// main one already has its own of stays (one onboarding draft, one referral code …). The other's row stays, marked
// merged: its mail and phone sign in as the main one (lib/tenant-registry/owners.ts). customer_merges lists what moved,
// so Undo moves exactly that back. Bank details never move: where payouts go doesn't change, and merge and undo check
// it for every business of both before they commit. Both sign in again afterwards.

interface Move { table: string; col: string; key: string; free?: string }

/** Who points at a customer. key: the column naming a row for the way back; free: true when the row can move without a clash ($1 = main). */
export const MOVES: readonly Move[] = [
  { table: 'tenant_kyc', col: 'owner_id', key: 'id' },
  { table: 'showcase_sites', col: 'owner_id', key: 'id' },
  { table: 'showcase_site_revisions', col: 'owner_id', key: 'id' }, // who a design made for them is announced to
  { table: 'api_keys', col: 'owner_id', key: 'id' },
  { table: 'tenant_compliance_documents', col: 'owner_id', key: 'id' },
  { table: 'tenant_archives', col: 'owner_id', key: 'id' },
  { table: 'owner_support_conversations', col: 'owner_id', key: 'id' },
  { table: 'outreach_contacts', col: 'owner_id', key: 'id' },
  { table: 'outreach_contacts', col: 'claimed_owner_id', key: 'id' },
  { table: 'support_incident_reports', col: 'owner_id', key: 'id' },
  { table: 'support_incident_events', col: 'owner_id', key: 'id' },
  { table: 'partner_commissions', col: 'merchant_owner_id', key: 'id' },
  { table: 'owner_referrals', col: 'referrer_owner_id', key: 'referred_owner_id', free: 't.referred_owner_id <> $1' },
  { table: 'owner_referrals', col: 'referred_owner_id', key: 'referred_owner_id', free: 't.referrer_owner_id IS DISTINCT FROM $1 AND NOT EXISTS (SELECT 1 FROM owner_referrals x WHERE x.referred_owner_id = $1)' },
  { table: 'owner_referral_codes', col: 'owner_id', key: 'owner_id', free: 'NOT EXISTS (SELECT 1 FROM owner_referral_codes x WHERE x.owner_id = $1)' },
  { table: 'owner_attribution', col: 'owner_id', key: 'owner_id', free: 'NOT EXISTS (SELECT 1 FROM owner_attribution x WHERE x.owner_id = $1)' },
  { table: 'owner_conversion_uploads', col: 'owner_id', key: 'id', free: 'NOT EXISTS (SELECT 1 FROM owner_conversion_uploads x WHERE x.owner_id = $1 AND x.action = t.action)' },
  { table: 'platform_coupon_claims', col: 'owner_id', key: 'id', free: 'NOT EXISTS (SELECT 1 FROM platform_coupon_claims x WHERE x.owner_id = $1 AND x.coupon_id = t.coupon_id)' },
  { table: 'site_studio_sessions', col: 'owner_id', key: 'id', free: 'NOT EXISTS (SELECT 1 FROM site_studio_sessions x WHERE x.owner_id = $1 AND x.product = t.product AND x.site_id IS NOT DISTINCT FROM t.site_id)' },
  { table: 'onboarding_drafts', col: 'owner_id', key: 'id', free: 'NOT EXISTS (SELECT 1 FROM onboarding_drafts x WHERE x.owner_id = $1)' },
  { table: 'partners', col: 'owner_id', key: 'id', free: 'NOT EXISTS (SELECT 1 FROM partners x WHERE x.owner_id = $1)' },
]
const moveId = (m: Move) => `${m.table}.${m.col}`

const STAYS_SQL = MOVES.filter(m => m.free)
  .map(m => `(SELECT count(*) FROM ${m.table} t WHERE t.${m.col} = $2 AND NOT (${m.free}))`)
  .join(' + ')

interface OwnerRow { id: string; email: string; name: string | null; phone: string | null; phone_verified_at: string | null; merged_into: string | null }
interface Q { query(sql: string, params?: unknown[]): Promise<{ rows: any[]; rowCount?: number | null }> }

const BIZ_NAME = `COALESCE(NULLIF(btrim(k.business_name), ''), NULLIF(btrim(t.display_name), ''), t.slug)`

/** Every business of these customers, with the name the page shows. */
async function tenantsOf(db: Q, ownerIds: string[]): Promise<{ id: string; name: string }[]> {
  const r = await db.query(
    `SELECT DISTINCT t.id::text AS id, ${BIZ_NAME} AS name
       FROM owner_tenants ot JOIN tenants t ON t.id = ot.tenant_id LEFT JOIN tenant_kyc k ON k.tenant_id = t.id
      WHERE ot.owner_id = ANY($1::uuid[])`,
    [ownerIds]
  )
  return r.rows
}

/** The first business whose payout account is no longer the one in `before`; null when none moved. */
async function payoutMoved(db: Q, list: { id: string; name: string }[], before: Map<string, string | null>): Promise<string | null> {
  const after = await payoutAccounts(db, list.map(b => b.id))
  return list.find(b => (before.get(b.id) ?? null) !== (after.get(b.id) ?? null))?.name ?? null
}

/** Ends every owner session of these customers (they sign in again); the ids of the sessions ended. */
async function endSessions(db: Q, ownerIds: string[]): Promise<string[]> {
  const r = await db.query(
    `UPDATE auth_sessions SET revoked_at = now() WHERE principal_type = 'owner' AND principal_id = ANY($1::uuid[]) AND revoked_at IS NULL RETURNING id::text AS id`,
    [ownerIds]
  )
  return r.rows.map(x => x.id)
}

/** Tells open pages of those sessions at once; best effort, the ended row is what counts. */
const announceEnded = (ids: string[]) =>
  import('@/lib/auth/session-events')
    .then(({ publishSessionEvent }) => Promise.all(ids.map(id => publishSessionEvent(id, { type: 'logout', reason: 'revoked' }))))
    .catch(() => {})

async function owners(ids: string[]): Promise<Map<string, OwnerRow>> {
  const r = await controlPlanePool().query(
    `SELECT id::text AS id, email, name, phone, phone_verified_at, merged_into::text AS merged_into FROM owners WHERE id = ANY($1::uuid[])`,
    [ids]
  )
  return new Map((r.rows as OwnerRow[]).map(o => [o.id, o]))
}

/** What merging `otherId` into `mainId` would move; null when either is unknown. */
export async function mergePreview(mainId: string, otherId: string): Promise<MergePreview | null> {
  const rows = await owners([mainId, otherId])
  const [a, b] = [rows.get(mainId), rows.get(otherId)]
  if (!a || !b) return null
  const [main, other] = await customerCards([mainId, otherId])
  const mine = new Set(main.businesses.map(x => x.id))
  const businesses = other.businesses.filter(x => !mine.has(x.id))
  const shared = other.businesses.filter(x => mine.has(x.id))
  const pool = controlPlanePool()
  const moving = businesses.map(x => x.id)
  const [counts, sites, matched] = await Promise.all([
    pool.query(
      `SELECT (SELECT COALESCE(sum(balance), 0) FROM tenant_wallets WHERE tenant_id = ANY($3::uuid[]))::float8 AS wallet,
              (SELECT count(*) FROM platform_invoices WHERE tenant_id = ANY($3::uuid[]))::int AS invoices,
              (SELECT COALESCE(sum(total_inr), 0) FROM platform_invoices WHERE tenant_id = ANY($3::uuid[]))::float8 AS invoiced,
              (SELECT count(*) FROM owner_support_conversations WHERE owner_id = $2)::int AS conversations,
              (SELECT count(*) FROM outreach_contacts WHERE owner_id = $2 OR claimed_owner_id = $2)::int AS leads,
              (SELECT count(*) FROM tenant_bank_accounts WHERE owner_id = $2 AND tenant_id IS NULL)::int AS loose_bank,
              (${STAYS_SQL})::int AS stays,
              EXISTS (SELECT 1 FROM owner_tenants ot JOIN tenants t ON t.id = ot.tenant_id
                       WHERE ot.owner_id IN ($1, $2) AND (t.id = $4 OR t.kind = 'flagship')) AS platform,
              (SELECT ${BIZ_NAME} FROM owner_tenants ot JOIN tenants t ON t.id = ot.tenant_id LEFT JOIN tenant_kyc k ON k.tenant_id = t.id
                WHERE ot.owner_id IN ($1, $2) AND (t.status IN ('pending_approval', 'awaiting_payment', 'provisioning') OR t.store_request IS NOT NULL)
                ORDER BY t.created_at LIMIT 1) AS pending`,
      [mainId, otherId, moving, PLATFORM_TENANT_ID]
    ),
    pool.query(`SELECT slug, COALESCE(NULLIF(btrim(business->>'name'), ''), slug) AS name FROM showcase_sites WHERE owner_id = $1 ORDER BY created_at`, [otherId]),
    inOneGroup(mainId, otherId),
  ])
  const c = counts.rows[0]
  const blocker: MergeBlocker | null =
    mainId === otherId ? 'same'
    : a.merged_into || b.merged_into ? 'merged'
    : isSystemOwnerEmail(a.email) || isSystemOwnerEmail(b.email) ? 'system'
    : c.platform ? 'flagship'
    // A store between application and going live would be set up with the kept one's bank and details.
    : c.pending ? 'pending'
    // The other's bank details serve its businesses through it; with two or more they can't be pinned to one.
    : c.loose_bank > 0 && moving.length > 1 ? 'bank'
    : null
  return {
    main,
    other,
    blocker,
    blockedBy: blocker === 'pending' ? c.pending : null,
    matched,
    moves: { businesses, shared, sites: sites.rows, walletInr: Number(c.wallet), invoices: c.invoices, invoicedInr: Number(c.invoiced), conversations: c.conversations, leads: c.leads },
    stays: c.stays,
    phoneMoves: !a.phone && !!b.phone,
  }
}

export interface MergeActor { id: string | null; email: string | null }

/** Merge `otherId` into `mainId`, the main one keeping `name` (either one's). All or nothing. */
export async function mergeCustomers(mainId: string, otherId: string, opts: { name: string | null; actor: MergeActor; request?: Request | null }): Promise<MergeResult> {
  const preview = await mergePreview(mainId, otherId)
  if (!preview) return { ok: false, error: 'notFound' }
  if (preview.blocker) return { ok: false, error: preview.blocker, ...(preview.blockedBy ? { store: preview.blockedBy } : {}) }
  const names = [preview.main.name, preview.other.name]
  if (opts.name !== null && !names.includes(opts.name)) return { ok: false, error: 'nameInvalid' }
  const db = await controlPlanePool().connect()
  let mergeId: string
  try {
    await db.query('BEGIN')
    const locked = await db.query(`SELECT id::text AS id, name, phone, phone_verified_at, merged_into FROM owners WHERE id = ANY($1::uuid[]) FOR UPDATE`, [[mainId, otherId]])
    const now = new Map((locked.rows as OwnerRow[]).map(o => [o.id, o]))
    const [a, b] = [now.get(mainId), now.get(otherId)]
    if (!a || !b || a.merged_into || b.merged_into) {
      await db.query('ROLLBACK')
      return { ok: false, error: !a || !b ? 'notFound' : 'merged' }
    }
    const both = await tenantsOf(db, [mainId, otherId])
    const paid = await payoutAccounts(db, both.map(x => x.id))
    const before: Record<string, unknown> = {}
    // The other's own bank details keep serving its one business: pinned to it before the business moves.
    const bank = await db.query(
      `UPDATE tenant_bank_accounts b SET tenant_id = s.tenant_id, updated_at = now()
         FROM (SELECT ot.tenant_id FROM owner_tenants ot WHERE ot.owner_id = $2
                AND NOT EXISTS (SELECT 1 FROM owner_tenants x WHERE x.owner_id = $1 AND x.tenant_id = ot.tenant_id)) s
        WHERE b.owner_id = $2 AND b.tenant_id IS NULL RETURNING b.id::text AS id`,
      [mainId, otherId]
    )
    if (bank.rowCount) before.bank = bank.rows.map(r => r.id)
    const removed = await db.query(
      `DELETE FROM owner_tenants t WHERE t.owner_id = $2 AND EXISTS (SELECT 1 FROM owner_tenants x WHERE x.owner_id = $1 AND x.tenant_id = t.tenant_id)
       RETURNING id::text AS id, tenant_id::text AS tenant_id, role, created_at`,
      [mainId, otherId]
    )
    const moved: Record<string, string[]> = {}
    const links = await db.query(`UPDATE owner_tenants SET owner_id = $1 WHERE owner_id = $2 RETURNING id::text AS k`, [mainId, otherId])
    if (links.rowCount) moved['owner_tenants.owner_id'] = links.rows.map(r => r.k)
    for (const m of MOVES) {
      const r = await db.query(`UPDATE ${m.table} t SET ${m.col} = $1 WHERE t.${m.col} = $2${m.free ? ` AND ${m.free}` : ''} RETURNING t.${m.key}::text AS k`, [mainId, otherId])
      if (r.rowCount) moved[moveId(m)] = r.rows.map(x => x.k)
    }
    if (!a.phone && b.phone) {
      before.phone = { value: b.phone, verifiedAt: b.phone_verified_at }
      await db.query(`UPDATE owners SET phone = NULL, updated_at = now() WHERE id = $1`, [otherId])
      await db.query(`UPDATE owners SET phone = $2, phone_verified_at = $3, updated_at = now() WHERE id = $1 AND phone IS NULL`, [mainId, b.phone, b.phone_verified_at])
    }
    if (opts.name !== null && opts.name !== a.name) {
      before.name = { was: a.name, now: opts.name }
      await db.query(`UPDATE owners SET name = $2, updated_at = now() WHERE id = $1`, [mainId, opts.name])
    }
    await db.query(`UPDATE owners SET merged_into = $1, merged_at = now(), updated_at = now() WHERE id = $2`, [mainId, otherId])
    const shifted = await payoutMoved(db, both, paid)
    if (shifted) {
      await db.query('ROLLBACK')
      return { ok: false, error: 'payout', store: shifted }
    }
    const ended = await endSessions(db, [mainId, otherId])
    const m = preview.moves
    const summary = { businesses: m.businesses.length, sites: m.sites.length, walletInr: m.walletInr, invoices: m.invoices, conversations: m.conversations, leads: m.leads }
    const rec = await db.query(
      `INSERT INTO customer_merges (main_owner_id, merged_owner_id, moved, removed, before, summary, merged_by)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7) RETURNING id::text AS id`,
      [mainId, otherId, JSON.stringify(moved), JSON.stringify(removed.rows), JSON.stringify(before), JSON.stringify(summary), opts.actor.email]
    )
    mergeId = rec.rows[0].id
    await db.query('COMMIT')
    await controllerAudit({
      actorId: opts.actor.id, actorEmail: opts.actor.email, action: 'merge', entityType: 'owner', entityId: mainId,
      summary: `Merged ${preview.other.email} into ${preview.main.email}`, metadata: { mergeId, mergedOwnerId: otherId, ...summary }, request: opts.request ?? null,
    })
    await announceEnded(ended)
    return { ok: true, mergeId }
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    db.release()
  }
}

/** Move back what a merge moved. Rows the main one gained since stay with it. Refused while the main one is itself merged on. */
export async function undoMerge(mergeId: string, opts: { actor: MergeActor; request?: Request | null }): Promise<UndoResult> {
  const db = await controlPlanePool().connect()
  try {
    await db.query('BEGIN')
    const r = await db.query(`SELECT main_owner_id::text AS main, merged_owner_id::text AS merged, moved, removed, before, undone_at FROM customer_merges WHERE id = $1 FOR UPDATE`, [mergeId])
    const rec = r.rows[0] as { main: string; merged: string; moved: Record<string, string[]>; removed: { id: string; tenant_id: string; role: string; created_at: string }[]; before: Record<string, any>; undone_at: string | null } | undefined
    const fail = async (error: 'notFound' | 'undone' | 'laterMerge'): Promise<UndoResult> => (await db.query('ROLLBACK'), { ok: false, error })
    if (!rec) return fail('notFound')
    if (rec.undone_at) return fail('undone')
    const main = (await db.query(`SELECT merged_into FROM owners WHERE id = $1 FOR UPDATE`, [rec.main])).rows[0]
    if (main?.merged_into) return fail('laterMerge')
    const both = await tenantsOf(db, [rec.main, rec.merged])
    const paid = await payoutAccounts(db, both.map(x => x.id))
    const moves = [{ table: 'owner_tenants', col: 'owner_id', key: 'id' }, ...MOVES]
    for (const m of moves) {
      const keys = rec.moved[moveId(m)]
      if (keys?.length) await db.query(`UPDATE ${m.table} SET ${m.col} = $1 WHERE ${m.key}::text = ANY($3::text[]) AND ${m.col} = $2`, [rec.merged, rec.main, keys])
    }
    if (rec.removed.length) {
      await db.query(
        `INSERT INTO owner_tenants (id, owner_id, tenant_id, role, created_at)
         SELECT r.id, $1, r.tenant_id, r.role, r.created_at FROM jsonb_to_recordset($2::jsonb) AS r(id uuid, tenant_id uuid, role text, created_at timestamptz)
           JOIN tenants t ON t.id = r.tenant_id
         ON CONFLICT DO NOTHING`,
        [rec.merged, JSON.stringify(rec.removed)]
      )
    }
    if (rec.before.bank) await db.query(`UPDATE tenant_bank_accounts SET tenant_id = NULL, updated_at = now() WHERE id = ANY($1::uuid[]) AND owner_id = $2`, [rec.before.bank, rec.merged])
    if (rec.before.phone) {
      const { value, verifiedAt } = rec.before.phone
      await db.query(`UPDATE owners SET phone = NULL, phone_verified_at = NULL, updated_at = now() WHERE id = $1 AND phone = $2`, [rec.main, value])
      await db.query(
        `UPDATE owners SET phone = $2, phone_verified_at = $3, updated_at = now() WHERE id = $1 AND phone IS NULL AND NOT EXISTS (SELECT 1 FROM owners x WHERE x.phone = $2)`,
        [rec.merged, value, verifiedAt]
      )
    }
    // A name changed since stays.
    if (rec.before.name) await db.query(`UPDATE owners SET name = $2, updated_at = now() WHERE id = $1 AND name IS NOT DISTINCT FROM $3`, [rec.main, rec.before.name.was, rec.before.name.now])
    await db.query(`UPDATE owners SET merged_into = NULL, merged_at = NULL, updated_at = now() WHERE id = $1`, [rec.merged])
    const moved = await payoutMoved(db, both, paid)
    if (moved) {
      await db.query('ROLLBACK')
      return { ok: false, error: 'payout', store: moved }
    }
    const ended = await endSessions(db, [rec.main, rec.merged])
    await db.query(`UPDATE customer_merges SET undone_at = now(), undone_by = $2 WHERE id = $1`, [mergeId, opts.actor.email])
    await db.query('COMMIT')
    await controllerAudit({
      actorId: opts.actor.id, actorEmail: opts.actor.email, action: 'merge_undo', entityType: 'owner', entityId: rec.main,
      summary: 'Undid a customer merge', metadata: { mergeId, mergedOwnerId: rec.merged }, request: opts.request ?? null,
    })
    await announceEnded(ended)
    return { ok: true }
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    db.release()
  }
}

/** The latest merges, newest first. */
export async function recentMerges(limit = 20): Promise<MergeRecord[]> {
  const r = await controlPlanePool().query(
    `SELECT m.id::text AS id, m.created_at, m.undone_at, m.merged_by, m.summary,
            m.main_owner_id::text AS main_id, a.email AS main_email, a.name AS main_name,
            m.merged_owner_id::text AS merged_id, b.email AS merged_email, b.name AS merged_name
       FROM customer_merges m LEFT JOIN owners a ON a.id = m.main_owner_id LEFT JOIN owners b ON b.id = m.merged_owner_id
      ORDER BY m.created_at DESC LIMIT $1`,
    [limit]
  )
  return r.rows.map(x => ({
    id: x.id,
    main: { id: x.main_id, email: x.main_email, name: x.main_name },
    merged: { id: x.merged_id, email: x.merged_email, name: x.merged_name },
    businesses: Number(x.summary?.businesses ?? 0),
    mergedBy: x.merged_by,
    createdAt: new Date(x.created_at).toISOString(),
    undoneAt: x.undone_at ? new Date(x.undone_at).toISOString() : null,
  }))
}
