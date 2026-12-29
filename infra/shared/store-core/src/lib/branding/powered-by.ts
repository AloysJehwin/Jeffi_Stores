import { ecomOrigin } from '@/lib/google-ads/ecom-presets'

// The "Made with Jeffi Commerce" link on merchant stores, Showcase sites and order emails. The UTM tags and
// ?ref=<slug> are shared with the Traffic report and the referral programme: do not change their shape.
// nofollow: Google counts footer links repeated across many sites as link spam; the clicks are what we want.

export type PoweredBySurface = 'store' | 'showcase' | 'email' | 'invoice'

/** utm_source per surface. */
export const POWERED_BY_SOURCE: Record<PoweredBySurface, string> = {
  store: 'jeffi_store',
  showcase: 'jeffi_showcase',
  email: 'jeffi_email',
  invoice: 'jeffi_invoice',
}

/**
 * The ecom landing URL for one merchant. `origin` is for client components, where ecomOrigin() cannot read the
 * server's env; the server passes it down.
 */
export function poweredByHref({ surface, slug, locale, origin }: { surface: PoweredBySurface; slug: string; locale?: string | null; origin?: string }): string {
  const prefix = locale && locale !== 'en' ? `/${locale}` : ''
  const s = encodeURIComponent(slug)
  return `${origin ?? ecomOrigin()}${prefix}/?ref=${s}&utm_source=${POWERED_BY_SOURCE[surface]}&utm_medium=powered_by&utm_campaign=${s}`
}

/** Basic (or no plan) always shows the link; every paid plan shows it unless the merchant turned it off. */
export function showPoweredBy({ plan, hidden }: { plan?: string | null; hidden?: boolean }): boolean {
  if (!plan || plan === 'basic') return true
  return !hidden
}
