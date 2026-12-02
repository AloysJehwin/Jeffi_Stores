import { controlPlanePool } from '@/lib/tenant-registry'
import { WALLET_PICKUP_MIN_FLOOR_INR } from '@/lib/payments/wallet'
import { outreachPool } from '../db'
import { createList, markSynced } from '../lists'
import type { OutreachList } from '../types'
import { OWNER_PROGRAM, upsertOwnerContact } from './contacts'

// An owners list: the stores that match a filter, each as its owner's outreach contact. Lists have no owners source
// (the table's source check only allows upload and google_sheet), so it is a list like an upload that this module fills.

export interface OwnerListFilter {
  plan?: string
  status?: string
  /** Stores with a plan trial ending within this many days (and not already over). */
  trialEndingDays?: number
  walletLow?: boolean
  kybPending?: boolean
}

export const MAX_STORES = 2000

/** The stores that match, newest first. Only stores (not API workspaces or the flagship). */
export async function findStores(f: OwnerListFilter, limit = MAX_STORES): Promise<string[]> {
  const where: string[] = [`t.kind = 'store'`]
  const params: unknown[] = []
  const add = (sql: string, v: unknown) => {
    params.push(v)
    where.push(sql.replace('?', `$${params.length}`))
  }
  if (f.plan) add('p.slug = ?', f.plan)
  if (f.status) add('t.status = ?', f.status)
  if (f.kybPending) where.push(`EXISTS (SELECT 1 FROM tenant_kyc k WHERE k.tenant_id = t.id AND k.status = 'pending')`)
  if (f.walletLow) {
    params.push(WALLET_PICKUP_MIN_FLOOR_INR)
    where.push(`w.tenant_id IS NOT NULL AND COALESCE(w.unlimited, false) = false AND w.balance < GREATEST(w.min_balance, $${params.length})`)
  }
  if (f.trialEndingDays != null && Number.isFinite(f.trialEndingDays)) {
    params.push(Math.min(Math.max(Math.floor(f.trialEndingDays), 0), 90))
    where.push(
      `EXISTS (SELECT 1 FROM billing_lines l WHERE l.tenant_id = t.id AND l.status = 'trial' AND l.trial_ends_at > now() AND l.trial_ends_at <= now() + make_interval(days => $${params.length}))`
    )
  }
  params.push(Math.min(Math.max(limit, 1), MAX_STORES))
  const r = await controlPlanePool().query(
    `SELECT t.id FROM tenants t LEFT JOIN plans p ON p.id = t.plan_id LEFT JOIN tenant_wallets w ON w.tenant_id = t.id
      WHERE ${where.join(' AND ')} ORDER BY t.created_at DESC LIMIT $${params.length}`,
    params
  )
  return (r.rows as { id: string }[]).map(x => x.id)
}

export interface OwnerListResult {
  list: OutreachList
  stores: number
  added: number
  /** Stores skipped (no owner with a verified phone, owner not linked). */
  skipped: number
}

/** Creates the list and puts every matching store's first owner in it as an owner contact. */
export async function buildOwnersList(input: { name: string; filter: OwnerListFilter; createdBy?: string | null }): Promise<OwnerListResult> {
  const ids = await findStores(input.filter)
  const list = await createList({ program: OWNER_PROGRAM, name: input.name.trim().slice(0, 100), source: 'upload', createdBy: input.createdBy ?? null })
  let added = 0
  for (const tenantId of ids) {
    const o = await controlPlanePool().query(`SELECT owner_id FROM owner_tenants WHERE tenant_id = $1 ORDER BY created_at LIMIT 1`, [tenantId])
    const ownerId = o.rows[0]?.owner_id as string | undefined
    const made = ownerId ? await upsertOwnerContact({ ownerId, tenantId }) : null
    if (!made?.ok) continue
    await outreachPool().query(`UPDATE outreach_contacts SET list_id = $2, updated_at = now() WHERE id = $1`, [made.contact.id, list.id])
    added++
  }
  await markSynced(list.id, added)
  return { list: { ...list, row_count: added }, stores: ids.length, added, skipped: ids.length - added }
}
