// Whether this store takes payments through its own PayPal account right now: the platform switch is on, the store is
// outside India, its currency is one PayPal takes, and it saved keys (tested, with a webhook) under the switch's mode.
import 'server-only'
import { storedPaypalCreds } from '@/lib/integrations/resolve'
import { credentialOwnerId, isPlatformOwner } from '@/lib/integrations/owner'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { paypalAllowedFor, paypalMode, paypalTakes, type PaypalMode } from './mode'
import type { PaypalCreds } from './client'

export interface PaypalAccount {
  tenantId: string
  creds: PaypalCreds
  webhookId: string | null
  mode: Exclude<PaypalMode, 'off'>
}

/** The store's saved account when it was saved under the switch's mode as it is now; null otherwise. */
export async function paypalAccountFor(tenantId: string): Promise<PaypalAccount | null> {
  const mode = paypalMode()
  if (mode === 'off' || isPlatformOwner(tenantId)) return null
  const c = await storedPaypalCreds(tenantId).catch(() => null)
  // Sandbox keys stop when the platform goes live: they would only ever be refused there.
  if (!c || c.mode !== mode) return null
  return { tenantId, creds: { clientId: c.client_id, secret: c.secret, mode }, webhookId: c.webhook_id ?? null, mode }
}

/** PayPal may be shown in this request's store at all (the switch, and a store abroad); says nothing of saved keys. */
export async function paypalOffered(): Promise<boolean> {
  if (paypalMode() === 'off') return false
  if (isPlatformOwner(await credentialOwnerId())) return false
  return paypalAllowedFor(await getStoreRegion())
}

/** This request's store takes PayPal now: offered, in a currency PayPal takes, connected with its webhook. */
export async function currentPaypalAccount(): Promise<PaypalAccount | null> {
  if (!(await paypalOffered())) return null
  if (!paypalTakes((await getStoreRegion()).currency)) return null
  const account = await paypalAccountFor(await credentialOwnerId())
  return account?.webhookId ? account : null
}

/** This request's store can refund through PayPal now (the switch first, so it costs nothing while off). */
export async function paypalRefundsOn(): Promise<boolean> {
  if (paypalMode() === 'off') return false
  return !!(await paypalAccountFor(await credentialOwnerId()))
}

/** The automatic PayPal is connected for this store and usable in its currency: it then hides the manual PayPal, and counts as an online payment. */
export async function paypalConnected(tenantId?: string | null): Promise<boolean> {
  if (paypalMode() === 'off') return false
  // In a currency PayPal doesn't take, checkout doesn't offer it: the manual PayPal stays.
  if (!paypalTakes((await getStoreRegion()).currency)) return false
  const account = await paypalAccountFor(tenantId ?? (await credentialOwnerId())).catch(() => null)
  return !!account?.webhookId
}
