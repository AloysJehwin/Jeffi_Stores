import 'server-only'
import { resolveRequestTenant } from '@/lib/shared/db'
import { storedRazorpayKeys } from '@/lib/integrations/resolve'
import { controlPlanePool } from '@/lib/tenant-registry'
import { isCentralAccount, type RazorpayAccountKind } from '@/lib/payments/account-kind'
import { pinnedTenantSlug } from '@/lib/service-routing'

export { isCentralAccount } from '@/lib/payments/account-kind'
export type { RazorpayAccountKind }

/**
 * Which Razorpay account collects this store's payments:
 *  - central: Jeffi Stores (tenants.kind='flagship') owns the central account (its settlements include other
 *    stores' sales), so there is no Route transfer
 *  - own: a store with its own account and keys (its own settlements)
 *  - route: a store paid through the central account; it gets Route payouts, not settlements
 */
export interface RazorpayAccount {
  kind: RazorpayAccountKind
  tenantId: string | null
  slug: string | null
  /** Marked to collect on its own account; kind is 'own' only once its keys are set too. */
  ownFlag: boolean
}

/** What the account card shows (GET /api/admin/integrations/razorpay). */
export interface RazorpayAccountInfo {
  kind: RazorpayAccountKind
  ownFlag: boolean
  editable: boolean
  keyId: string | null
  mode: 'live' | 'test' | null
  webhookSecretSet: boolean
  webhookUrl: string | null
  events: string[]
  lastWebhookAt: string | null
}

export async function razorpayAccountFor(): Promise<RazorpayAccount> {
  const t = await resolveRequestTenant()
  // A store's own pod with no tenant resolved must not fall through to the platform account.
  if (!t && pinnedTenantSlug()) throw new Error(`Store ${pinnedTenantSlug()} could not be resolved`)
  if (!t || isCentralAccount(t.tenantId)) return { kind: 'central', tenantId: null, slug: null, ownFlag: false }
  const row = await controlPlanePool()
    .query(`SELECT own_razorpay FROM tenants WHERE id = $1`, [t.tenantId])
    .catch(() => null)
  const ownFlag = row?.rows[0]?.own_razorpay === true
  const keys = ownFlag ? await storedRazorpayKeys(t.tenantId).catch(() => null) : null
  return { kind: keys ? 'own' : 'route', tenantId: t.tenantId, slug: t.slug ?? null, ownFlag }
}
