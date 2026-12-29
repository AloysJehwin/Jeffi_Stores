import 'server-only'
import { RUPEE, fromMinor } from '@jeffi/pricing'
import { countUnreadShowcaseLeads, listShowcasesByOwner, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { getOwnerTenants, hasService } from '@/lib/tenant-registry'
import { showcaseHost, showcasePreviewUrl, showcaseUrl } from '@/lib/showcase/host'
import type { ShowcaseStatus } from '@/lib/showcase/types'
import { showcaseBilling, showcaseLine, showcaseWalletTenant, type ShowcaseBilling } from './billing'
import { priceView, type PriceView } from './price-view'
import { requestLocale } from './request-locale'
import { shownPrices } from './shown-prices'
import { YEARLY_MULTIPLIER } from '@controller/lib/billing/lines'
import { rupeesOf } from '@controller/lib/billing/currency'
import { couponView, currentSubscription, getBillingSubscription, isPaying, type BillingSubscription, type LineCouponView } from '@controller/lib/billing/subscription'
import { planPricesFor } from '@controller/lib/region/plan-prices'
import { fromAmount } from '@controller/lib/region/plan-price-book'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { HOME_COUNTRY } from '@controller/lib/region/signup-countries'

/** What the console's Showcase page and its API show. */
export interface ShowcaseConsoleState extends ShowcaseBilling {
  /** A platform coupon making its hosting free. Absent without one. */
  coupon?: LineCouponView
  id: string
  slug: string
  name: string
  status: ShowcaseStatus
  pauseReason: 'owner' | 'unpaid' | null
  host: string
  url: string
  /** The address as the console opens it for the owner (their own look isn't counted as a visit). */
  previewUrl: string
  hasPage: boolean
  publishedAt: string | null
  paidUntil: string | null
  renew: boolean
  lastChargeError: string | null
  unreadLeads: number
  /** The workspace's subscription status (created, active, pending, halted, ...); null when it has none. */
  subscriptionStatus: string | null
  /** An authorised subscription charges for it (not one still waiting for approval, nor an ending line). */
  autopay: boolean
  /** Autopay the owner started but hasn't approved yet. */
  checkoutUrl: string | null
  /** What the subscription holding the site charges a month, the languages on it too: what the owner approves and pays.
   *  The site's own price while none holds it. In rupees, a bill in another currency at its stored rate: `monthly` is
   *  what it charges, in its currency. */
  monthlyInr: number
  monthly?: PriceView
  /** An ending line's last day (autopay turned off). */
  endsAt: string | null
  /** A halted subscription's or a wallet line's deadline. */
  graceUntil: string | null
}

export interface StorePlanOffer {
  slug: string
  name: string
  /** A month on the plan's smallest size, tax in it, as the pricing page asks it; in `currency`. */
  price: number
  currency: string
}

/** The store plans a Showcase owner can move up to, priced as the pricing page prices them for the workspace's country;
 *  null once they have (or asked for) a store. */
export async function storePlanPrices(ownerId: string, tenantId: string | null): Promise<StorePlanOffer[] | null> {
  const tenants = (await getOwnerTenants(ownerId).catch(() => [])).filter(t => t.status !== 'terminated')
  if (tenants.some(t => hasService(t, 'store') || t.store_request)) return null
  const country = tenantId ? (await readTenantRegion(tenantId).catch(() => null))?.country : null
  const book = await planPricesFor(country || HOME_COUNTRY, { tenantId }).catch(() => null)
  return (book?.plans ?? []).flatMap(p => {
    const from = fromAmount(p, 'monthly')
    return from ? [{ slug: p.slug, name: p.name, price: from.total, currency: book!.currency }] : []
  })
}

/** A subscription's month in its currency's smallest unit: its lines' share (a yearly one's too); one stored without lines, its amount. */
const monthMinor = (sub: BillingSubscription): number =>
  sub.lines.reduce((n, l) => n + (Number(l.amountPaise) || 0), 0) || (sub.interval === 'yearly' ? Math.round(sub.amountPaise / YEARLY_MULTIPLIER) : sub.amountPaise)

/** The sites the console lists: the owner's, newest first, whichever workspace pays (a site's pages check ownership). */
export const consoleShowcases = (ownerId: string): Promise<ShowcaseSiteRow[]> => listShowcasesByOwner(ownerId)

export async function showcaseConsoleState(site: ShowcaseSiteRow): Promise<ShowcaseConsoleState> {
  const [tenantId, locale] = await Promise.all([showcaseWalletTenant(site), requestLocale()])
  const [unreadLeads, line, sub, prices] = await Promise.all([
    countUnreadShowcaseLeads(site.id).catch(() => 0),
    showcaseLine(site),
    tenantId ? currentSubscription(tenantId).catch(() => null) : Promise.resolve(null),
    shownPrices({ tenantId }, locale),
  ])
  const lineSub = line?.subscriptionId ? (line.subscriptionId === sub?.id ? sub : await getBillingSubscription(line.subscriptionId).catch(() => null)) : null
  const coupon = couponView(line?.coupon, Date.now(), lineSub?.interval)
  // A coupon's free months run past the site's own trial: the line's end is when it pauses unless paid.
  const freeTo = coupon?.freeUntil && line?.status === 'trial' && line.trialEndsAt && (!site.trialEndsAt || Date.parse(line.trialEndsAt) > Date.parse(site.trialEndsAt)) ? line.trialEndsAt : null
  const billing = showcaseBilling(freeTo ? { ...site, trialEndsAt: freeTo } : site, line, Date.now(), prices.showcase_site)
  const holding = lineSub && (lineSub.status === 'created' || isPaying(lineSub)) ? lineSub : null
  return {
    ...(coupon ? { coupon } : {}),
    ...billing,
    monthlyInr: holding ? rupeesOf(monthMinor(holding), holding.currency, holding.inrRate) : billing.priceInr,
    monthly: holding ? priceView(fromMinor(monthMinor(holding), holding.currency || RUPEE), locale) : billing.price,
    subscriptionStatus: sub?.status ?? null,
    autopay: isPaying(lineSub) && line?.status !== 'ending',
    checkoutUrl: lineSub?.status === 'created' ? lineSub.checkoutUrl : null,
    endsAt: line?.endsAt ?? null,
    graceUntil: line?.graceUntil ?? sub?.graceUntil ?? null,
    id: site.id,
    slug: site.slug,
    name: site.business.name?.trim() || 'Your site',
    status: site.status,
    pauseReason: site.pauseReason,
    host: showcaseHost(site.slug),
    url: showcaseUrl(site.slug),
    previewUrl: showcasePreviewUrl(site.slug),
    hasPage: !!site.page,
    publishedAt: site.publishedAt,
    paidUntil: site.paidUntil,
    renew: site.renew,
    lastChargeError: site.lastChargeError,
    unreadLeads,
  }
}
