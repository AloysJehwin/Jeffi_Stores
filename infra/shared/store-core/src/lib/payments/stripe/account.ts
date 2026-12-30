// Whether this store takes cards through its own Stripe account right now: the platform switch is on, the store is
// outside India, and it saved a restricted key of the switch's mode. Anything else and Stripe stays out of sight.
import 'server-only'
import { storedStripeCreds } from '@/lib/integrations/resolve'
import { credentialOwnerId, isPlatformOwner } from '@/lib/integrations/owner'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { keyUsable, stripeAllowedFor, stripeMode, type StripeMode } from './mode'

export interface StripeAccount {
  tenantId: string
  key: string
  webhookSecret: string | null
  mode: StripeMode
}

/** The store's saved account when its key works under the switch as it is now; null otherwise. */
export async function stripeAccountFor(tenantId: string): Promise<StripeAccount | null> {
  const mode = stripeMode()
  if (mode === 'off' || isPlatformOwner(tenantId)) return null
  const creds = await storedStripeCreds(tenantId).catch(() => null)
  if (!creds || !keyUsable(creds.restricted_key, mode)) return null
  return { tenantId, key: creds.restricted_key, webhookSecret: creds.webhook_secret ?? null, mode }
}

/** Stripe may be shown in this request's store at all (the switch, and a store abroad); says nothing of a saved key. */
export async function stripeOffered(): Promise<boolean> {
  if (stripeMode() === 'off') return false
  if (isPlatformOwner(await credentialOwnerId())) return false
  return stripeAllowedFor(await getStoreRegion())
}

/** This request's store can refund through its Stripe account now (the switch first, so it costs nothing while off). */
export async function stripeRefundsOn(): Promise<boolean> {
  if (stripeMode() === 'off') return false
  return !!(await stripeAccountFor(await credentialOwnerId()))
}

/** A Stripe account is connected for this store, with its webhook secret (the switch first). */
export async function stripeConnected(tenantId?: string | null): Promise<boolean> {
  if (stripeMode() === 'off') return false
  const account = await stripeAccountFor(tenantId ?? (await credentialOwnerId())).catch(() => null)
  return !!account?.webhookSecret
}

/** Abroad, any connected online payment method (Stripe or PayPal) lets digital products be offered. */
export { onlinePaymentAbroad } from '../online-abroad'

/** This request's store takes Stripe payments now: offered, connected with a usable key and a webhook secret. */
export async function currentStripeAccount(): Promise<StripeAccount | null> {
  if (!(await stripeOffered())) return null
  const account = await stripeAccountFor(await credentialOwnerId())
  return account?.webhookSecret ? account : null
}
