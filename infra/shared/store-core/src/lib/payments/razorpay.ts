import Razorpay from 'razorpay'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { resolveRazorpayCreds, type RazorpayCreds } from '@/lib/integrations/resolve'
import { centralRazorpay } from '@/lib/integrations/central'
import { guardRazorpay } from './razorpay-guard'

/** The central (platform) Razorpay account, from the platform secrets. */
export async function getCentralRazorpay(): Promise<Razorpay> {
  const c = await centralRazorpay()
  if (!c) throw new Error('The central Razorpay account is not set (controller > Central providers)')
  return guardRazorpay(new Razorpay({ key_id: c.key_id, key_secret: c.key_secret }))
}

/** Per-tenant Razorpay client: uses the tenant's own key_id/key_secret when they have connected
 * their account (own_razorpay), else the central account. Returns the resolved creds alongside
 * the instance so callers can surface `key_id` to the browser checkout and branch on `isOwn`.
 * `getCentralRazorpay()` is for central-account Route-lifecycle operations
 * (linked-account create/update/settlement) that must never run on a tenant's keys. */
export async function getRazorpayInstanceFor(tenantId?: string): Promise<{ instance: Razorpay; creds: RazorpayCreds }> {
  const creds = await resolveRazorpayCreds(tenantId)
  if (!creds.key_id || !creds.key_secret) {
    throw new Error('Razorpay keys must be set (the store\'s own, or the central account)')
  }
  return {
    instance: guardRazorpay(new Razorpay({ key_id: creds.key_id, key_secret: creds.key_secret })),
    creds,
  }
}

/**
 * Which Razorpay account took a payment: payments.gateway_account, else the ledger row's gateway
 * (razorpay_own / razorpay_route / razorpay_central). Null when neither says.
 */
async function collectingAccount(tenantId: string | null | undefined, paymentId: string | null | undefined): Promise<'own' | 'platform' | null> {
  if (!paymentId) return null
  const { queryOne } = await import('@/lib/shared/db')
  const p = await queryOne<{ gateway_account: string | null }>(`SELECT gateway_account FROM payments WHERE transaction_id = $1 LIMIT 1`, [paymentId]).catch(() => null)
  if (p?.gateway_account === 'own' || p?.gateway_account === 'platform') return p.gateway_account
  if (!tenantId) return null
  const { controlPlanePool } = await import('@/lib/tenant-registry')
  const t = await controlPlanePool()
    .query(`SELECT gateway FROM tenant_transactions WHERE tenant_id = $1 AND payment_id = $2 LIMIT 1`, [tenantId, paymentId])
    .catch(() => null)
  const g = t?.rows[0]?.gateway
  return g === 'razorpay_own' ? 'own' : g === 'razorpay_route' || g === 'razorpay_central' ? 'platform' : null
}

/**
 * The Razorpay client to refund a payment on: the account that collected it, not the tenant's current
 * mode (a store that switched account still refunds on the one that holds the money). When nothing
 * records the account it falls back to the tenant's current mode.
 */
export async function getRazorpayForPayment(opts: { tenantId?: string | null; paymentId?: string | null; account?: string | null }): Promise<Razorpay> {
  const account = opts.account === 'own' || opts.account === 'platform' ? opts.account : await collectingAccount(opts.tenantId, opts.paymentId)
  if (account === 'platform') return getCentralRazorpay()
  if (account === 'own') {
    const { storedRazorpayKeys } = await import('@/lib/integrations/resolve')
    const keys = opts.tenantId ? await storedRazorpayKeys(opts.tenantId) : null
    if (!keys) throw new Error("This payment was collected on the store's own Razorpay account, whose keys are no longer saved")
    return guardRazorpay(new Razorpay({ key_id: keys.key_id, key_secret: keys.key_secret }))
  }
  return (await getRazorpayInstanceFor(opts.tenantId ?? undefined)).instance
}

export async function isRazorpayEnabled(): Promise<boolean> {
  return (await getFeatureFlags()).razorpayEnabled
}

/**
 * Cancel the open payment artifacts tied to an order/invoice — the Razorpay payment link and QR
 * code — when the invoice is cancelled, so a buyer can no longer pay a voided invoice. Best-effort
 * and never throws: a cancel must not be blocked by a Razorpay hiccup, and an already
 * cancelled/paid/expired artifact is treated as success. Returns what it acted on for the audit log.
 * Uses the tenant's own keys when they collect on their own account.
 */
export async function cancelInvoicePaymentArtifacts(opts: {
  tenantId?: string | null
  paymentLinkId?: string | null
  paymentLinkStatus?: string | null
  qrId?: string | null
}): Promise<{ paymentLink: 'cancelled' | 'skipped' | 'error' | 'none'; qr: 'closed' | 'skipped' | 'error' | 'none' }> {
  const out = { paymentLink: 'none' as const, qr: 'none' as const } as {
    paymentLink: 'cancelled' | 'skipped' | 'error' | 'none'
    qr: 'closed' | 'skipped' | 'error' | 'none'
  }
  let instance: Razorpay
  try {
    ;({ instance } = await getRazorpayInstanceFor(opts.tenantId ?? undefined))
  } catch {
    // No keys configured — nothing to cancel at the gateway.
    return out
  }

  if (opts.paymentLinkId) {
    // Only an open link can be cancelled; paid/cancelled/expired already can't collect.
    if (opts.paymentLinkStatus && ['paid', 'cancelled', 'expired'].includes(opts.paymentLinkStatus)) {
      out.paymentLink = 'skipped'
    } else {
      try {
        await (instance.paymentLink as any).cancel(opts.paymentLinkId)
        out.paymentLink = 'cancelled'
      } catch (e: any) {
        // Razorpay rejects cancelling a non-cancellable link — benign for our purpose.
        out.paymentLink = /cannot be cancelled|already/i.test(e?.error?.description || e?.message || '') ? 'skipped' : 'error'
        if (out.paymentLink === 'error') console.error('[razorpay] payment link cancel failed', opts.paymentLinkId, e?.message)
      }
    }
  }

  if (opts.qrId) {
    try {
      await (instance.qrCode as any).close(opts.qrId)
      out.qr = 'closed'
    } catch (e: any) {
      out.qr = /already closed|closed/i.test(e?.error?.description || e?.message || '') ? 'skipped' : 'error'
      if (out.qr === 'error') console.error('[razorpay] qr close failed', opts.qrId, e?.message)
    }
  }

  return out
}
