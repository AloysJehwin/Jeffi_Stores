import { showcaseMultilingualActive } from '@/lib/showcase/multilingual'
import { currentSubscription, isPaying, lineBillingState, type LineBillingState } from '@controller/lib/billing/subscription'
import { showcaseWalletTenant } from '@controller/lib/showcase/billing'
import { inrField, listedPrice, type PriceView } from '@controller/lib/showcase/price-view'
import { shownPrices } from '@controller/lib/showcase/shown-prices'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'

export interface MultilingualState extends LineBillingState {
  /** A month in rupees: India's price where the workspace pays in another currency. What is shown is `price`. */
  priceInr: number
  price?: PriceView
  /** Paid and on a running autopay subscription: the footer and translation show on the site. */
  active: boolean
  /** The workspace has autopay running, so the add-on can be turned on. */
  canAdd: boolean
}

/** What the site page and its API show for the Multilingual add-on (a showcase_multilingual line, ref = the site). */
export async function multilingualState(site: Pick<ShowcaseSiteRow, 'id' | 'tenantId' | 'ownerId' | 'business'>): Promise<MultilingualState> {
  const tenantId = await showcaseWalletTenant(site)
  if (!tenantId) {
    const price = listedPrice('showcase_multilingual')
    return { priceInr: price.amount, price, lineStatus: null, endsAt: null, checkoutUrl: null, active: false, canAdd: false }
  }
  const [line, sub, active, { showcase_multilingual: price }] = await Promise.all([
    lineBillingState(tenantId, 'showcase_multilingual', site.id),
    currentSubscription(tenantId).catch(() => null),
    showcaseMultilingualActive({ id: site.id, tenantId }).catch(() => false),
    shownPrices({ tenantId }),
  ])
  return { ...line, priceInr: inrField('showcase_multilingual', price), price, active, canAdd: isPaying(sub) }
}
