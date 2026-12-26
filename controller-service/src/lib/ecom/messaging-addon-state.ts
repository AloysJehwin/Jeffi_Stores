import {
  getMessagingAddon,
  getMessagingAddonPricing,
  invalidateMessagingEntitlement,
  messagingEntitlement,
  type MessagingAddonStatus,
  type MessagingEntitlement,
} from '@/lib/billing/messaging-addon'
import { getRequestedAddons } from '@/lib/billing/requested-addons'
import { customerReach } from '@/lib/messaging/tenant-senders'
import type { AddonId } from '@/lib/billing/addons'
import { lineBillingState, type LineBillingState } from '@controller/lib/billing/subscription'

export interface MessagingAddonState extends MessagingAddonStatus, LineBillingState {
  /** Monthly fee for SMS & WhatsApp together. */
  priceInr: number
  entitlement: MessagingEntitlement
  /** Picked during signup and not yet added or declined. */
  requested: boolean
}

/** What the Billing page and its API return: add-on status, price, its line on the subscription and per-channel entitlement. */
export async function messagingAddonState(tenantId: string): Promise<MessagingAddonState> {
  invalidateMessagingEntitlement(tenantId)
  const [status, line, entitlement, pricing, requested] = await Promise.all([
    getMessagingAddon(tenantId),
    lineBillingState(tenantId, 'messaging_addon', 'both'),
    messagingEntitlement(tenantId),
    getMessagingAddonPricing(),
    getRequestedAddons(tenantId).catch(() => [] as AddonId[]),
  ])
  return { ...status, ...line, priceInr: pricing.priceInr, entitlement, requested: requested.includes('messaging') }
}

/**
 * The Billing page's card. Abroad only a number of the store's own reaches its shoppers (messaging-service/src/abroad.ts),
 * so the add-on is offered once staff have bound one; a store that has it already keeps the card.
 */
export async function messagingAddonOffer(tenantId: string, india: boolean): Promise<MessagingAddonState | null> {
  const state = await messagingAddonState(tenantId)
  if (india || state.active || state.lineStatus) return state
  const reach = await customerReach(tenantId)
  return reach.sms.length || reach.whatsapp.length ? state : null
}
