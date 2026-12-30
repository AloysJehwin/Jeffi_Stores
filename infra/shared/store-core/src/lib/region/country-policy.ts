// What only an Indian store gets, for now: the lists, and the masks site controls, plan scopes, carriers, the setup
// guide and the admin nav apply them with. Client-safe.
import { countryInfo } from '@jeffi/i18n'
import type { FeatureFlags } from '@/lib/catalog/site-controls'
import { channelScopes, sharedRouteSpecs } from '../marketplace/channels'
import { INDIA_REGION, type StoreRegion } from './store-region'

type BooleanFlag = { [K in keyof FeatureFlags]: FeatureFlags[K] extends boolean ? K : never }[keyof FeatureFlags]

// GST filings, Delhivery, the Indian marketplaces and their ads, and Razorpay subscriptions. delhivery:read stays out: it
// also opens the store's platform wallet (/admin/wallet, /admin/pay). E-invoice and e-way bill sit under gst:*;
// Razorpay settlements and Shiprocket have no scope of their own. Enquiries: IndiaMART, TradeIndia and JustDial.
export const INDIA_ONLY_SCOPES: readonly string[] = Object.freeze([
  'gst:read', 'gst:write',
  'delhivery:write',
  'amazon:read', 'amazon:write', 'amazon_pricing:write', 'amazon_orders:write',
  'flipkart:read', 'flipkart:write', 'flipkart_orders:write',
  'myntra:read', 'myntra:write', 'myntra_orders:write',
  'ajio:read', 'ajio:write', 'ajio_orders:write',
  'amazon_ads:read', 'amazon_ads:write', 'flipkart_ads:read', 'flipkart_ads:write',
  'myntra_ads:read', 'myntra_ads:write', 'ajio_ads:read', 'ajio_ads:write',
  'subscriptions:read', 'subscriptions:write',
  'enquiries:read', 'enquiries:write',
  // Sales channels of the description offered in India only, after the first ones above.
  ...sharedRouteSpecs()
    .filter(c => c.countries === 'IN')
    .flatMap(c => Object.values(channelScopes(c.id))),
])

// Built for India first and not yet ready elsewhere. Google Ads: the admin's account form and campaign wizard still default
// to rupees, India's clock and Indian targeting. Meta ads: budgets go out in hundredths and against India's minimum, wrong
// for currencies Meta counts in whole units (yen, won). Merchant Center: the promotion form words a money-off title in
// rupees. The product feed needs none of these scopes and already follows the store's country and currency. WhatsApp: the
// inbox and its number are linked for Indian stores alone.
export const NOT_YET_INTL_SCOPES: readonly string[] = Object.freeze([
  'google_ads:read', 'google_ads:write', 'google_ads_campaigns:write',
  'meta_ads:read', 'meta_ads:write', 'meta_ads_campaigns:write',
  'merchant_sync:read', 'merchant_sync:write', 'merchant_sync:settings_write',
  'whatsapp:read', 'whatsapp:write',
])

// Site Controls switches that read false outside India: Indian payment rails, GST, Delhivery AWBs, Razorpay
// subscriptions, and platform SMS and WhatsApp (the admin assistant's included), which reach Indian numbers only (a
// number bound to a store abroad shows in `reach` instead). Digital products are unlocked by an online payment: abroad,
// the store's own Stripe or PayPal account (ONLINE_PAYMENT_FLAGS).
export const INDIA_ONLY_FLAGS: readonly string[] = Object.freeze([
  'razorpayEnabled', 'upiEnabled', 'codEnabled', 'bankTransferEnabled', 'razorpayBankTransferEnabled',
  'gstEnabled', 'autoAwbEnabled', 'subscriptionsEnabled', 'smsEnabled', 'whatsappEnabled', 'agentWhatsappEnabled',
  'digitalProductsEnabled',
] satisfies BooleanFlag[])

/** India-only switches a store abroad gets back once it takes an online payment (its connected Stripe or PayPal account). */
export const ONLINE_PAYMENT_FLAGS: readonly string[] = Object.freeze(['digitalProductsEnabled'] satisfies BooleanFlag[])

export const INDIA_ONLY_CARRIERS: readonly string[] = Object.freeze(['delhivery', 'shiprocket'])

// Setup guide steps for those switches, and the GSTIN. A step behind a masked scope drops with the scope.
export const INDIA_ONLY_SETUP_STEPS: readonly string[] = Object.freeze(['gstin', 'razorpay', 'delhivery', 'cod', 'sms', 'whatsapp'])

/** Read as parseStoreRegion reads a country: none, or one it doesn't know, is India. */
export function isIndiaStore(region: Pick<StoreRegion, 'country'>): boolean {
  const code = typeof region?.country === 'string' ? region.country.trim().toUpperCase() : ''
  return code === INDIA_REGION.country || !countryInfo(code)
}

const MASKED_SCOPES: ReadonlySet<string> = new Set([...INDIA_ONLY_SCOPES, ...NOT_YET_INTL_SCOPES])
const NO_SCOPES: ReadonlySet<string> = new Set()

/** The scopes a store in this country can't hold, whatever its plan sells: none in India. */
export function regionMaskedScopes(region: Pick<StoreRegion, 'country'>): ReadonlySet<string> {
  return isIndiaStore(region) ? NO_SCOPES : MASKED_SCOPES
}

/**
 * Outside India the India-only switches read false, whatever site_settings says; with an online payment (`onlinePayment`)
 * the ONLINE_PAYMENT_FLAGS keep their saved value. India gets its flags back untouched.
 */
export function maskIndiaOnlyFlags(flags: FeatureFlags, region: Pick<StoreRegion, 'country'>, opts: { onlinePayment?: boolean } = {}): FeatureFlags {
  if (isIndiaStore(region)) return flags
  const masked = { ...flags }
  for (const key of INDIA_ONLY_FLAGS as readonly BooleanFlag[]) {
    if (opts.onlinePayment && ONLINE_PAYMENT_FLAGS.includes(key)) continue
    masked[key] = false
  }
  return masked
}
