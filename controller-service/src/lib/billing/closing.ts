import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { DAY_MS, STORE_ONLY, listLines, type BillingLine } from './lines'
import { notifyBilling } from './notify'
import { closeStoreLines, type Payer } from './subscription'

// Closing a store whose payment is Optional. No plan line ends for it, so the day stands on the store itself
// (tenants.closes_at): the billing sweep closes it then, and until then its owner can keep it.

/** How long an Optional store stays open once its owner asked to close it. */
export const CLOSING_DAYS = 7

export interface Closing {
  closesAt: string
  /** Showcase sites stay on the subscription: the owner approves its lower amount here. */
  checkoutUrl: string | null
}

const isAddon = (l: BillingLine) => STORE_ONLY.includes(l.kind) && l.status !== 'legacy_wallet'

/** Null when there is no open Optional store to close. Asking again keeps the first day. */
export async function scheduleClosing(tenantId: string, payer: Payer): Promise<Closing | null> {
  const pool = controlPlanePool()
  const store = (
    await pool.query<{ closes_at: Date | null }>(
      `SELECT closes_at FROM tenants WHERE id = $1 AND kind = 'store' AND NOT payment_required AND status IN ('active', 'suspended')`,
      [tenantId]
    )
  ).rows[0]
  if (!store) return null
  if (store.closes_at) return { closesAt: new Date(store.closes_at).toISOString(), checkoutUrl: null }

  // Its add-ons end with their paid cycle, and the store stays open as long as they are paid for.
  const addons = (await listLines(tenantId)).filter(isAddon)
  const ended = addons.some(l => l.status !== 'ending') ? await closeStoreLines(tenantId, payer) : null
  const left = addons.length ? (await listLines(tenantId)).filter(isAddon) : []
  const paidUntil = left.map(l => (l.endsAt ? Date.parse(l.endsAt) : 0))
  const closesAt = new Date(Math.max(Date.now() + CLOSING_DAYS * DAY_MS, ...paidUntil)).toISOString()

  await pool.query(`UPDATE tenants SET closes_at = $2, updated_at = now() WHERE id = $1`, [tenantId, closesAt])
  await notifyBilling(tenantId, { kind: 'store_closing', closesAt }).catch(() => {})
  return { closesAt, checkoutUrl: ended?.status === 'scheduled' ? ended.checkoutUrl : null }
}

/** The owner keeps the store after all. False once it is closed, or when it wasn't closing. */
export async function keepStore(tenantId: string): Promise<boolean> {
  const r = await controlPlanePool().query(
    `UPDATE tenants SET closes_at = NULL, updated_at = now() WHERE id = $1 AND closes_at IS NOT NULL AND status <> 'terminated'`,
    [tenantId]
  )
  return !!r.rowCount
}
