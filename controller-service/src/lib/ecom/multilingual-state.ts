import { SHOWCASE_MULTILINGUAL_PRICE_INR } from '@/lib/showcase/types'
import { showcaseMultilingualActive } from '@/lib/showcase/multilingual'
import { currentSubscription, isPaying, lineBillingState, type LineBillingState } from '@controller/lib/billing/subscription'
import { showcaseWalletTenant } from '@controller/lib/showcase/billing'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'

export interface MultilingualState extends LineBillingState {
  priceInr: number
  /** Paid and on a running autopay subscription: the footer and translation show on the site. */
  active: boolean
  /** The workspace has autopay running, so the add-on can be turned on. */
  canAdd: boolean
}

/** What the site page and its API show for the Multilingual add-on (a showcase_multilingual line, ref = the site). */
export async function multilingualState(site: Pick<ShowcaseSiteRow, 'id' | 'tenantId' | 'ownerId' | 'business'>): Promise<MultilingualState> {
  const tenantId = await showcaseWalletTenant(site)
  if (!tenantId) return { priceInr: SHOWCASE_MULTILINGUAL_PRICE_INR, lineStatus: null, endsAt: null, checkoutUrl: null, active: false, canAdd: false }
  const [line, sub, active] = await Promise.all([
    lineBillingState(tenantId, 'showcase_multilingual', site.id),
    currentSubscription(tenantId).catch(() => null),
    showcaseMultilingualActive({ id: site.id, tenantId }).catch(() => false),
  ])
  return { ...line, priceInr: SHOWCASE_MULTILINGUAL_PRICE_INR, active, canAdd: isPaying(sub) }
}
