// What only an Indian store gets, for now. Lists only: site controls, plan scopes and carriers apply them.
import { countryInfo } from '@jeffi/i18n'
import type { FeatureFlags } from '@/lib/catalog/site-controls'
import { INDIA_REGION, type StoreRegion } from './store-region'

// GST filings, Delhivery, the Indian marketplaces and their ads, and Razorpay subscriptions. delhivery:read stays out: it
// also opens the store's platform wallet (/admin/wallet, /admin/pay). E-invoice, e-way bill, Razorpay settlements and
// Shiprocket have no scope of their own.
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
])

// Built for India first and not yet ready elsewhere: Google and Meta ads (with the Conversions API) and Merchant Center feeds.
export const NOT_YET_INTL_SCOPES: readonly string[] = Object.freeze([
  'google_ads:read', 'google_ads:write', 'google_ads_campaigns:write',
  'meta_ads:read', 'meta_ads:write', 'meta_ads_campaigns:write',
  'merchant_sync:read', 'merchant_sync:write', 'merchant_sync:settings_write',
])

// Site Controls switches that read false outside India: Indian payment rails, GST, Delhivery AWBs, Razorpay
// subscriptions, and platform SMS and WhatsApp, which reach Indian numbers only.
export const INDIA_ONLY_FLAGS: readonly string[] = Object.freeze([
  'razorpayEnabled', 'upiEnabled', 'codEnabled', 'bankTransferEnabled', 'razorpayBankTransferEnabled',
  'gstEnabled', 'autoAwbEnabled', 'subscriptionsEnabled', 'smsEnabled', 'whatsappEnabled',
] satisfies (keyof FeatureFlags)[])

export const INDIA_ONLY_CARRIERS: readonly string[] = Object.freeze(['delhivery', 'shiprocket'])

/** Read as parseStoreRegion reads a country: none, or one it doesn't know, is India. */
export function isIndiaStore(region: Pick<StoreRegion, 'country'>): boolean {
  const code = typeof region?.country === 'string' ? region.country.trim().toUpperCase() : ''
  return code === INDIA_REGION.country || !countryInfo(code)
}
