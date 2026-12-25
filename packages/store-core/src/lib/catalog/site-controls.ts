import { queryMany } from '@/lib/shared/db'
import { getCurrentTenant } from '@/lib/tenancy/tenant-context'
import type { MessagingLocks } from '@/lib/billing/messaging-locks'
import { DEFAULT_MEDIA_LIMITS, type MediaLimits } from './product-media-shared'
import { STORE_SOCIAL_KEYS, STORE_SOCIAL_NETWORKS, STORE_WHATSAPP_KEY, socialUrl, savedWhatsapp, type StoreSocials } from './store-socials'
import { listenForInvalidations, onInvalidate, tagDomain } from '@/lib/cache'
import { MANUAL_METHODS_KEY, MANUAL_PAYMENTS_SWITCH, parseManualMethods, shopperManualMethods, usableManualMethods, type ManualMethod, type ManualMethodType } from '@/lib/payments/manual-methods/catalog'
import { INDIA_REGION, REGION_KEYS, parseStoreRegion, type StoreRegion } from '@/lib/region/store-region'
import { isIndiaStore, maskIndiaOnlyFlags } from '@/lib/region/country-policy'
import { stripeMode } from '@/lib/payments/stripe/mode'
import { paypalMode } from '@/lib/payments/paypal/mode'

// Centralized reader for all admin-controlled store settings, backed by the
// site_settings key/value table. Mirrors the cache pattern in delivery-settings.ts:
// one batched query, 30s in-memory cache, typed defaults, never throws.
//
// GUIDING PRINCIPLE: every DEFAULT here equals the value that was previously
// hardcoded or read from an env var. With an empty site_settings table the store
// behaves byte-identically to before this feature existed.

export interface StoreIdentity {
  name: string
  email: string
  phone: string
  web: string
  logoUrl: string // '' means "no logo" — render the store name as text
  faviconUrl: string // browser-tab icon; '' falls back to logoUrl
  emailAccent: string // '#rrggbb' for email buttons and links; '' keeps the default blue
  whatsapp: string // digits with the country code ('919876543210'); '' when not set
  address?: string // as the support page shows it; '' when not set
  socials: StoreSocials // profile links (absolute https URLs), only the networks set
}

export interface FeatureFlags {
  razorpayEnabled: boolean
  // UPI section at checkout (PhonePe or the store's UPI ID); which one is tenants.upi_mode.
  upiEnabled: boolean
  // Site-level Cash-on-Delivery gate. COD is offered only when this is on AND every cart
  // product's own is_cod_allowed is true (two-place validation).
  codEnabled: boolean
  // Transfer to the store's own bank account, checked by an admin. On only with holder, account and IFSC saved.
  bankTransferEnabled: boolean
  // Razorpay Smart Collect on Checkout (Razorpay has to activate it on the account first).
  razorpayBankTransferEnabled: boolean
  // Manual methods (PayPal, Wise, Zelle…; lib/payments/manual-methods): on only with a method that is on and complete.
  manualPaymentsEnabled: boolean
  gstEnabled: boolean
  // When false, confirmed→processing order status change skips inventory validation.
  // Basic plan tenants have no inventory module so this defaults to false for them.
  // Can be toggled per-tenant from the site settings page.
  inventoryValidationEnabled: boolean
  // Register the Delhivery shipment (AWB) as soon as an order reaches processing (lib/orders/placement.ts).
  autoAwbEnabled: boolean
  // SMS and WhatsApp notification channels — Growth+ only.
  // When off, these channels are hidden from the storefront signin/signup page.
  smsEnabled: boolean
  whatsappEnabled: boolean
  // Which messaging provider sends each channel (per-tenant), for the gradual Twilio→AWS migration.
  // 'twilio' (default) or 'aws' (stub until onboarded). Independent per channel.
  smsProvider: 'twilio' | 'aws'
  whatsappProvider: 'twilio' | 'aws'
  // App push (FCM). Off stops every push; marketing off stops offers / price alerts only.
  // Either way the customer's in-app inbox still gets the notification.
  pushEnabled: boolean
  marketingPushEnabled: boolean
  // Master on/off for each on-device AI feature.
  ondeviceSummaryEnabled: boolean
  ondeviceFinetuneEnabled: boolean
  // Per-platform gates: where on-device is allowed to run. Effective = master && platform.
  // Mobile defaults to false (phones fall back to the server Ollama path instead of
  // downloading the ~417MB model). Desktop mirrors the master default.
  ondeviceSummaryMobileEnabled: boolean
  ondeviceSummaryDesktopEnabled: boolean
  ondeviceFinetuneMobileEnabled: boolean
  ondeviceFinetuneDesktopEnabled: boolean
  // Birthday feature: the "add your birthday" prompt, the /birthday link page and the Birthday /
  // Birthday Collection campaigns. On by default so existing stores keep their behaviour.
  birthdayEnabled: boolean
  // Digital products + the authenticated vault. On by default (ships on every plan incl. Basic).
  digitalProductsEnabled: boolean
  // Store-wide master switch for vault file downloads. Effective download = this && the product's
  // own `downloadable` flag. Off by default: stream/read only until the store opts in.
  vaultDownloadsEnabled: boolean
  // The admin assistant's floating button on every admin page. Off hides only the button; the
  // header icon still opens the assistant.
  agentDockEnabled: boolean
  // Admins with a verified mobile can use the assistant by WhatsApp. Off by default.
  agentWhatsappEnabled: boolean
  // Customer replies (WhatsApp / email) to a question the store asked are read by the AI and acted on.
  replyActionsEnabled: boolean
  // Clear, low-risk answers are applied straight away; off = an admin approves every one.
  replyAutoApply: boolean
  // Customer subscriptions (Razorpay recurring). On by default; available on every plan.
  subscriptionsEnabled: boolean
  // The 'Made with Jeffi Commerce' footer link. On by default; only Growth and above can turn it off (lib/branding).
  poweredByEnabled: boolean
  // Page tours start by themselves for new admins in a new store (lib/admin/tours). Off = only the Page tour button.
  pageToursEnabled: boolean
}

export type DefaultOrderStatus = 'pending' | 'confirmed' | 'processing'
export const DEFAULT_ORDER_STATUSES: DefaultOrderStatus[] = ['pending', 'confirmed', 'processing']

export interface BusinessValues {
  codSurchargeFlat: number
  codSurchargePct: number
  shippingMinCharge: number
  shippingMaxCharge: number
  orderAutoCancelMinutes: number
  // How many different items one cart may hold (each variant and sub-variant counts); null = no limit.
  maxCartProducts: number | null
  // The status a placed (paid or COD) online order starts in. 'confirmed' is the long-standing behaviour.
  defaultOrderStatus: DefaultOrderStatus
  returnStandardCharge: number
  delhiveryOriginPincode: string
  businessStateCode: string
  defaultProductWeightG: number
  // Fallback shipping weight used when a product's own weight is missing OR very low (<= 50g),
  // so under-weighed items still price against a realistic parcel weight.
  defaultWeightG: number
  pickupLocation: string
  sellerName: string
  sellerAddress: string
  sellerPhone: string
  // Site Controls > Delivery estimate, JSON parsed by parseEddSettings ('' = defaults).
  eddSettingsJson: string
}

export interface StorefrontContent {
  featuredLimit: number
  newArrivalsLimit: number
  statsJson: string // JSON string of [{label,value}] or ''
  aboutCopy: string
  /** Appended after the store name in the browser tab, e.g. "Industrial Hardware & Tools". */
  metaTagline: string
  /** <meta name="description">. Empty falls back to a generic line built from the store name. */
  metaDescription: string
  /** Support-page hours, one "Label: value" per line. Flagship default only. */
  businessHours: string
  /** After the homepage's own sections, keep loading showcase rows as the shopper scrolls. */
  homeFeedEnabled: boolean
}

export interface KeyboardShortcuts {
  newProduct: string
  cashSale: string
  quotation: string
  newPo: string
  orders: string
  packingSlips: string
  returns: string
  gst: string
  labels: string
  inventory: string
  coupons: string
  campaign: string
  financial: string
  customers: string
  crm: string
  reviews: string
  aiAgent: string
  customShortcuts: string // JSON: [{id,label,path,combo}]
}

/** Per-store Google tag and Ads conversion ids (validated on save; see lib/analytics/google-tag). */
export interface MarketingTags {
  googleTagId: string
  googleAdsConversionId: string
  googleAdsConversionLabel: string
  googleTagManagerId: string
}

export interface SiteControls {
  identity: StoreIdentity
  flags: FeatureFlags
  values: BusinessValues
  storefront: StorefrontContent
  shortcuts: KeyboardShortcuts
  marketing: MarketingTags
  // The store's mobile app (EAS project ID). null = no app: every push send and push UI is off.
  mobileApp: { buildId: string | null }
  // Whether COD cash remits to the tenant's own carrier account (Delhivery or Shiprocket), or the tenant that owns the
  // central account. Drives the COD gate and the admin COD-toggle lock.
  ownDelhivery: boolean
  // Why SMS / WhatsApp is locked on a tenant store: 'addon' = not bought (ecom portal, Billing),
  // 'number' = bought, waiting for Jeffi to assign the sender. push: 'app' = no store app build ID.
  // {} when nothing is locked.
  locks: MessagingLocks
  // Outside India, where flags.smsEnabled and whatsappEnabled read false: the countries this store's own numbers send
  // order updates, codes and answers to, none for a channel that is off. Not set in India.
  reach?: Record<'sms' | 'whatsapp', readonly string[]>
  // Product media: per-kind size/duration caps and the per-scope item count.
  media: MediaLimits
  // Every saved manual payment method, on or off, in the owner's order.
  manualMethods?: ManualMethod[]
  // Manual types shoppers don't see while an automatic one stands in for them (PayPal, when its account is connected).
  hiddenManualTypes?: ManualMethodType[]
}

// No `export … from` in this file: Turbopack dev then wraps it in a sync facade, and every
// `await import()` of it (async through pg) reads undefined exports.

// Defaults equal the pre-existing hardcoded / env-var values.
const envBool = (v: string | undefined) => v === 'true'
const envNum = (v: string | undefined, def: number) => {
  const n = parseFloat(v ?? '')
  return Number.isFinite(n) ? n : def
}

// The flagship app's EAS project (mobile-service/client/app.json expo.extra.eas.projectId).
export const FLAGSHIP_APP_BUILD_ID = '821b6f4c-8f52-4bbe-88f6-fcf69366efaa'

const DEFAULTS: SiteControls = {
  identity: {
    name: 'Jeffi Stores',
    email: 'jeffistoress@gmail.com',
    phone: '+91 96853 54099',
    web: 'jeffistores.in',
    logoUrl: '',
    faviconUrl: '',
    emailAccent: '',
    whatsapp: '',
    socials: {},
  },
  flags: {
    // Preserve current env-driven behavior when the DB key is unset.
    razorpayEnabled: envBool(process.env.ENABLE_RAZORPAY),
    upiEnabled: envBool(process.env.ENABLE_UPI),
    codEnabled: true,
    bankTransferEnabled: false,
    razorpayBankTransferEnabled: false,
    manualPaymentsEnabled: false,
    gstEnabled: envBool(process.env.ENABLE_GST),
    inventoryValidationEnabled: true,
    autoAwbEnabled: false,
    smsEnabled: process.env.SMS_DISABLED !== 'true',
    whatsappEnabled: process.env.WHATSAPP_DISABLED !== 'true',
    smsProvider: 'twilio',
    whatsappProvider: 'twilio',
    pushEnabled: true,
    marketingPushEnabled: true,
    birthdayEnabled: true,
    digitalProductsEnabled: true,
    vaultDownloadsEnabled: false,
    subscriptionsEnabled: true,
    poweredByEnabled: true,
    pageToursEnabled: true,
    agentDockEnabled: true,
    agentWhatsappEnabled: false,
    replyActionsEnabled: true,
    replyAutoApply: true,
    ondeviceSummaryEnabled:
      envBool(process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_SUMMARY) ||
      process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_SUMMARY === '1',
    ondeviceFinetuneEnabled:
      envBool(process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_FINETUNE) ||
      process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_FINETUNE === '1',
    // Desktop mirrors the master default; mobile is off by default (server fallback).
    ondeviceSummaryDesktopEnabled:
      envBool(process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_SUMMARY_DESKTOP) ||
      process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_SUMMARY_DESKTOP === '1' ||
      envBool(process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_SUMMARY) ||
      process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_SUMMARY === '1',
    ondeviceSummaryMobileEnabled:
      envBool(process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_SUMMARY_MOBILE) ||
      process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_SUMMARY_MOBILE === '1',
    ondeviceFinetuneDesktopEnabled:
      envBool(process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_FINETUNE_DESKTOP) ||
      process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_FINETUNE_DESKTOP === '1' ||
      envBool(process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_FINETUNE) ||
      process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_FINETUNE === '1',
    ondeviceFinetuneMobileEnabled:
      envBool(process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_FINETUNE_MOBILE) ||
      process.env.NEXT_PUBLIC_ENABLE_ONDEVICE_FINETUNE_MOBILE === '1',
  },
  values: {
    codSurchargeFlat: envNum(process.env.COD_SURCHARGE_FLAT, 40),
    codSurchargePct: envNum(process.env.COD_SURCHARGE_PCT, 2),
    shippingMinCharge: envNum(process.env.SHIPPING_MIN_CHARGE, 0),
    shippingMaxCharge: envNum(process.env.SHIPPING_MAX_CHARGE, 200),
    orderAutoCancelMinutes: 10,
    maxCartProducts: null,
    defaultOrderStatus: 'confirmed',
    returnStandardCharge: envNum(process.env.RETURN_STANDARD_CHARGE, 100),
    delhiveryOriginPincode: process.env.DELHIVERY_ORIGIN_PINCODE || '492001',
    businessStateCode: process.env.BUSINESS_STATE_CODE || '22',
    defaultProductWeightG: 500,
    defaultWeightG: 50,
    pickupLocation: process.env.DELHIVERY_PICKUP_LOCATION || 'Jeffi Stores',
    sellerName: process.env.DELHIVERY_SELLER_NAME || 'Jeffi Stores',
    sellerAddress:
      process.env.DELHIVERY_SELLER_ADDRESS || 'Near Arihant Complex, Sanjay Gandhi Chowk, Station Road, Raipur',
    sellerPhone: process.env.DELHIVERY_SELLER_PHONE || '07713585374',
    eddSettingsJson: '',
  },
  storefront: {
    featuredLimit: 8,
    newArrivalsLimit: 4,
    statsJson: '',
    // The flagship's own description. Scoped like the tagline below: a tenant selling
    // something else must not inherit a hardware shop's copy on its homepage.
    aboutCopy:
      'Jeffi Stores is built for industry — offering machinery parts, fasteners, tools, and electrical components for manufacturing, construction, and industrial repairs.',
    // The flagship's trade. A tenant inherits neither — its own values come from its DB, and
    // an unset tagline simply drops from the title rather than advertising someone else's trade.
    metaTagline: 'Industrial Hardware & Tools',
    metaDescription: 'Your trusted hardware partner for industrial machinery parts, tools, and equipment',
    businessHours: 'Mon – Fri: 9 AM – 7 PM\nSaturday: 9 AM – 6 PM\nSunday: Closed',
    homeFeedEnabled: true,
  },
  shortcuts: {
    newProduct: 'mod+shift+p',
    cashSale: 'mod+shift+s',
    quotation: 'mod+shift+q',
    newPo: 'mod+shift+o',
    orders: 'mod+shift+r',
    packingSlips: 'mod+shift+k',
    returns: 'mod+shift+u',
    gst: 'mod+shift+g',
    labels: 'mod+shift+l',
    inventory: 'mod+shift+i',
    coupons: 'mod+shift+c',
    campaign: 'mod+shift+m',
    financial: 'mod+shift+f',
    customers: 'mod+shift+e',
    crm: 'mod+shift+x',
    reviews: 'mod+shift+v',
    aiAgent: 'mod+shift+a',
    customShortcuts: '[]',
  },
  marketing: { googleTagId: '', googleAdsConversionId: '', googleAdsConversionLabel: '', googleTagManagerId: '' },
  mobileApp: { buildId: FLAGSHIP_APP_BUILD_ID },
  ownDelhivery: true,
  locks: {},
  media: DEFAULT_MEDIA_LIMITS,
}

// Outside India the rupee-sized amounts and Delhivery's Raipur seller details start at zero or empty; the store sets its own.
const FOREIGN_VALUE_DEFAULTS: BusinessValues = {
  ...DEFAULTS.values,
  codSurchargeFlat: 0,
  codSurchargePct: 0,
  shippingMinCharge: 0,
  shippingMaxCharge: 0,
  returnStandardCharge: 0,
  delhiveryOriginPincode: '',
  businessStateCode: '',
  pickupLocation: '',
  sellerName: '',
  sellerAddress: '',
  sellerPhone: '',
}
const valueDefaults = (region: Pick<StoreRegion, 'country'>): BusinessValues =>
  isIndiaStore(region) ? DEFAULTS.values : FOREIGN_VALUE_DEFAULTS

export const MEDIA_LIMIT_KEYS: Record<keyof MediaLimits, string> = {
  maxPerScope: 'media_max_per_scope',
  imageMb: 'media_image_mb',
  videoMb: 'media_video_mb',
  videoSeconds: 'media_video_seconds',
  documentMb: 'media_document_mb',
  audioMb: 'media_audio_mb',
  audioSeconds: 'media_audio_seconds',
  modelMb: 'media_model_mb',
  spinFrames: 'media_spin_frames',
}

const KEYS = [
  ...Object.values(MEDIA_LIMIT_KEYS),
  'business_name',
  'business_email',
  'business_phone',
  'business_web',
  'business_address',
  'business_logo_url',
  'business_favicon_url',
  'business_email_accent',
  STORE_WHATSAPP_KEY,
  ...Object.values(STORE_SOCIAL_KEYS),
  'business_hours',
  'feature_razorpay_enabled',
  'feature_upi_enabled',
  'feature_cod_enabled',
  'feature_bank_transfer_enabled',
  'feature_razorpay_bank_transfer_enabled',
  'bank_holder_name',
  'bank_account',
  'bank_ifsc',
  MANUAL_PAYMENTS_SWITCH,
  MANUAL_METHODS_KEY,
  'feature_gst_enabled',
  'feature_inventory_validation_enabled',
  'feature_auto_awb_enabled',
  'feature_sms_enabled',
  'feature_whatsapp_enabled',
  'feature_sms_provider',
  'feature_whatsapp_provider',
  'feature_push_enabled',
  'feature_marketing_push_enabled',
  'feature_birthday_enabled',
  'feature_digital_products_enabled',
  'feature_vault_downloads_enabled',
  'feature_subscriptions_enabled',
  'feature_powered_by_enabled',
  'feature_page_tours_enabled',
  'feature_agent_dock_enabled',
  'feature_agent_whatsapp_enabled',
  'feature_reply_actions_enabled',
  'feature_reply_auto_apply',
  'feature_ondevice_summary_enabled',
  'feature_ondevice_finetune_enabled',
  'feature_ondevice_summary_mobile_enabled',
  'feature_ondevice_summary_desktop_enabled',
  'feature_ondevice_finetune_mobile_enabled',
  'feature_ondevice_finetune_desktop_enabled',
  'cod_surcharge_flat',
  'cod_surcharge_pct',
  'shipping_min_charge',
  'shipping_max_charge',
  'order_auto_cancel_minutes',
  'order_default_status',
  'delhivery_origin_pincode',
  'business_state_code',
  'return_standard_charge',
  'default_product_weight_g',
  'default_weight_g',
  'delhivery_pickup_location',
  'delhivery_seller_name',
  'delhivery_seller_address',
  'delhivery_seller_phone',
  'edd_settings',
  'storefront_featured_limit',
  'storefront_new_arrivals_limit',
  'storefront_stats_json',
  'storefront_about_copy',
  'storefront_home_feed_enabled',
  'shortcut_new_product',
  'shortcut_cash_sale',
  'shortcut_quotation',
  'shortcut_new_po',
  'shortcut_orders',
  'shortcut_packing_slips',
  'shortcut_returns',
  'shortcut_gst',
  'shortcut_labels',
  'shortcut_inventory',
  'shortcut_coupons',
  'shortcut_campaign',
  'shortcut_financial',
  'shortcut_customers',
  'shortcut_crm',
  'shortcut_reviews',
  'shortcut_ai_agent',
  'shortcut_custom',
  'meta_tagline',
  'meta_description',
  'google_tag_id',
  'google_ads_conversion_id',
  'google_ads_conversion_label',
  'google_tag_manager_id',
  'mobile_app_build_id',
  'max_cart_products',
  ...Object.values(REGION_KEYS),
]

/**
 * Cached PER TENANT, not globally.
 *
 * site_settings is read through queryMany, which routes to the tenant's own database — so the
 * VALUES were always tenant-correct. The cache was not: a single module-level entry meant
 * whichever request populated it first served its identity to everyone else for the TTL. A
 * tenant storefront could render the platform's name, logo, email and phone (or another
 * tenant's), which is both a wrong-brand bug and cross-tenant leakage in the most visible place
 * on the page.
 */
const cache = new Map<string, { value: SiteControls; expiresAt: number }>()
const TTL_MS = 30 * 1000
// The store's country at the last read that worked, for the failure path.
const lastCountry = new Map<string, string>()

/**
 * Cache key: the tenant whose database this read will actually hit.
 *
 * Must not rely on the AsyncLocalStorage context alone. That context is established lazily, by
 * the first database query of the request — and getSiteControls() computes its key BEFORE it
 * queries, so on a tenant host the key was still 'platform'. Every tenant then shared the
 * platform's cache entry: a pool box answering one request without a tenant slug cached
 * "Jeffi Stores" under that key, and every tenant storefront rendered it until the TTL expired.
 *
 * The x-tenant-slug header is set by middleware and is available before any query, so it gives
 * the right key on the first call. Falls back to the ALS context for non-request work (jobs),
 * where headers() throws.
 */
async function cacheKey(): Promise<string> {
  const t = getCurrentTenant()
  if (t) return t.tenantId
  const slug = await tenantSlugFromHeaders()
  return slug ? `slug:${slug}` : 'platform'
}

/** The request's tenant slug, or null outside a request scope / on the platform host. */
async function tenantSlugFromHeaders(): Promise<string | null> {
  try {
    const { headers } = await import('next/headers')
    return (await headers()).get('x-tenant-slug')
  } catch {
    return null
  }
}

/**
 * Identity fallbacks for a store with nothing configured yet.
 *
 * DEFAULTS carries the PLATFORM's name, email and phone. A freshly provisioned tenant has no
 * site_settings rows, so every unset field fell back to those and the tenant's storefront
 * rendered "Jeffi Stores" with the platform's contact details — the single biggest reason the
 * platform name still showed up on tenant stores.
 *
 * On a tenant we can honestly supply a name and web address from the tenant record. We cannot
 * invent a support email or phone, and showing the platform's would be worse than showing
 * none, so those stay empty until the owner sets them.
 */
async function identityDefaults(): Promise<StoreIdentity> {
  const t = getCurrentTenant()
  const slug = t?.slug ?? (await tenantSlugFromHeaders())
  if (!slug) return DEFAULTS.identity
  const domain = process.env.PLATFORM_DOMAIN || 'jeffistores.in'
  // The ALS context is established lazily by the first DB query, so on a page that has not
  // queried yet (the login screen) it is empty and only the header slug is known. Resolving
  // the tenant by slug recovers its real name — otherwise the store is shown its own URL
  // slug, "aloys-jehwin Store", instead of the business name it registered.
  let displayName = t?.displayName?.trim()
  if (!displayName) {
    const { lookupTenantContextBySlug } = await import('@/lib/tenant-registry')
    displayName = (await lookupTenantContextBySlug(slug).catch(() => null))?.displayName?.trim() || ''
  }
  return {
    name: displayName || `${slug} Store`,
    email: '',
    phone: '',
    web: `${slug}.${domain}`,
    logoUrl: '',
    faviconUrl: '',
    emailAccent: '',
    whatsapp: '',
    socials: {},
  }
}

// A settings write on any replica drops that store's entry. Entries keyed by slug can't be matched
// to a tenant id, so those all go.
onInvalidate(tag => {
  if (tag === '*') return cache.clear()
  if (tagDomain(tag) !== 'settings') return
  const scope = tag.split(':')[1]
  for (const key of cache.keys()) if (key === scope || key.startsWith('slug:')) cache.delete(key)
})

export async function getSiteControls(): Promise<SiteControls> {
  listenForInvalidations()
  const key = await cacheKey()
  const hit = cache.get(key)
  if (hit && Date.now() < hit.expiresAt) return hit.value

  try {
    const rows = await queryMany<{ key: string; value: string }>(
      `SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`,
      [KEYS]
    )
    const m = new Map(rows.map(r => [r.key, r.value]))
    const region = parseStoreRegion(Object.fromEntries(m))
    lastCountry.set(key, region.country)
    const dv = valueDefaults(region)

    const str = (k: string, def: string) => {
      const v = m.get(k)
      return v != null && v !== '' ? v : def
    }
    const num = (k: string, def: number) => {
      const v = m.get(k)
      if (v == null || v === '') return def
      const n = parseFloat(v)
      return Number.isFinite(n) ? n : def
    }
    const bool = (k: string, def: boolean) => {
      const v = m.get(k)
      if (v == null || v === '') return def
      return v.toLowerCase() === 'true'
    }

    const d = DEFAULTS
    // Identity falls back to the tenant's own record on a tenant host, never the platform's.
    const id = await identityDefaults()
    // Header-aware like identityDefaults: the ALS may be empty on a page that hasn't queried yet,
    // but the x-tenant-slug header still marks a tenant host — otherwise the flagship's tagline,
    // about copy and meta description leak onto a tenant store that hasn't set its own.
    const tenantScoped = getCurrentTenant() != null || (await tenantSlugFromHeaders()) != null
    const manualMethods = parseManualMethods(m.get(MANUAL_METHODS_KEY))
    const result: SiteControls = {
      identity: {
        name: str('business_name', id.name),
        email: str('business_email', id.email),
        address: str('business_address', ''),
        phone: str('business_phone', id.phone),
        web: str('business_web', id.web),
        logoUrl: str('business_logo_url', id.logoUrl),
        faviconUrl: str('business_favicon_url', str('business_logo_url', id.logoUrl)),
        emailAccent: str('business_email_accent', id.emailAccent),
        whatsapp: savedWhatsapp(str(STORE_WHATSAPP_KEY, id.whatsapp), region.country),
        socials: Object.fromEntries(
          STORE_SOCIAL_NETWORKS.map(n => [n, socialUrl(n, str(STORE_SOCIAL_KEYS[n], '')) || '']).filter(([, url]) => url)
        ) as StoreSocials,
      },
      flags: {
        razorpayEnabled: bool('feature_razorpay_enabled', d.flags.razorpayEnabled),
        upiEnabled: bool('feature_upi_enabled', d.flags.upiEnabled),
        codEnabled: bool('feature_cod_enabled', d.flags.codEnabled),
        bankTransferEnabled:
          bool('feature_bank_transfer_enabled', d.flags.bankTransferEnabled) &&
          ['bank_holder_name', 'bank_account', 'bank_ifsc'].every(k => str(k, '').trim() !== ''),
        razorpayBankTransferEnabled:
          bool('feature_razorpay_bank_transfer_enabled', d.flags.razorpayBankTransferEnabled) &&
          bool('feature_razorpay_enabled', d.flags.razorpayEnabled),
        manualPaymentsEnabled: bool(MANUAL_PAYMENTS_SWITCH, d.flags.manualPaymentsEnabled) && usableManualMethods(manualMethods).length > 0,
        gstEnabled: bool('feature_gst_enabled', d.flags.gstEnabled),
        inventoryValidationEnabled: bool('feature_inventory_validation_enabled', d.flags.inventoryValidationEnabled),
        autoAwbEnabled: bool('feature_auto_awb_enabled', d.flags.autoAwbEnabled),
        smsEnabled: bool('feature_sms_enabled', d.flags.smsEnabled),
        whatsappEnabled: bool('feature_whatsapp_enabled', d.flags.whatsappEnabled),
        smsProvider: str('feature_sms_provider', d.flags.smsProvider) === 'aws' ? 'aws' : 'twilio',
        whatsappProvider: str('feature_whatsapp_provider', d.flags.whatsappProvider) === 'aws' ? 'aws' : 'twilio',
        pushEnabled: bool('feature_push_enabled', d.flags.pushEnabled),
        marketingPushEnabled: bool('feature_marketing_push_enabled', d.flags.marketingPushEnabled),
        birthdayEnabled: bool('feature_birthday_enabled', d.flags.birthdayEnabled),
        digitalProductsEnabled: bool('feature_digital_products_enabled', d.flags.digitalProductsEnabled),
        vaultDownloadsEnabled: bool('feature_vault_downloads_enabled', d.flags.vaultDownloadsEnabled),
        subscriptionsEnabled: bool('feature_subscriptions_enabled', d.flags.subscriptionsEnabled),
        poweredByEnabled: bool('feature_powered_by_enabled', d.flags.poweredByEnabled),
        pageToursEnabled: bool('feature_page_tours_enabled', d.flags.pageToursEnabled),
        agentDockEnabled: bool('feature_agent_dock_enabled', d.flags.agentDockEnabled),
        agentWhatsappEnabled: bool('feature_agent_whatsapp_enabled', d.flags.agentWhatsappEnabled),
        replyActionsEnabled: bool('feature_reply_actions_enabled', d.flags.replyActionsEnabled),
        replyAutoApply: bool('feature_reply_auto_apply', d.flags.replyAutoApply),
        ondeviceSummaryEnabled: bool('feature_ondevice_summary_enabled', d.flags.ondeviceSummaryEnabled),
        ondeviceFinetuneEnabled: bool('feature_ondevice_finetune_enabled', d.flags.ondeviceFinetuneEnabled),
        ondeviceSummaryMobileEnabled: bool(
          'feature_ondevice_summary_mobile_enabled',
          d.flags.ondeviceSummaryMobileEnabled
        ),
        ondeviceSummaryDesktopEnabled: bool(
          'feature_ondevice_summary_desktop_enabled',
          d.flags.ondeviceSummaryDesktopEnabled
        ),
        ondeviceFinetuneMobileEnabled: bool(
          'feature_ondevice_finetune_mobile_enabled',
          d.flags.ondeviceFinetuneMobileEnabled
        ),
        ondeviceFinetuneDesktopEnabled: bool(
          'feature_ondevice_finetune_desktop_enabled',
          d.flags.ondeviceFinetuneDesktopEnabled
        ),
      },
      values: {
        codSurchargeFlat: Math.max(0, num('cod_surcharge_flat', dv.codSurchargeFlat)),
        codSurchargePct: Math.max(0, num('cod_surcharge_pct', dv.codSurchargePct)),
        shippingMinCharge: Math.max(0, num('shipping_min_charge', dv.shippingMinCharge)),
        shippingMaxCharge: Math.max(0, num('shipping_max_charge', dv.shippingMaxCharge)),
        orderAutoCancelMinutes: Math.max(1, num('order_auto_cancel_minutes', d.values.orderAutoCancelMinutes)),
        maxCartProducts: Math.max(0, Math.floor(num('max_cart_products', 0))) || null,
        defaultOrderStatus: (DEFAULT_ORDER_STATUSES as string[]).includes(str('order_default_status', '')) ? (str('order_default_status', '') as DefaultOrderStatus) : d.values.defaultOrderStatus,
        returnStandardCharge: Math.max(0, num('return_standard_charge', dv.returnStandardCharge)),
        delhiveryOriginPincode: str('delhivery_origin_pincode', dv.delhiveryOriginPincode),
        businessStateCode: str('business_state_code', dv.businessStateCode),
        defaultProductWeightG: Math.max(1, num('default_product_weight_g', d.values.defaultProductWeightG)),
        defaultWeightG: Math.max(1, num('default_weight_g', d.values.defaultWeightG)),
        pickupLocation: str('delhivery_pickup_location', dv.pickupLocation),
        sellerName: str('delhivery_seller_name', dv.sellerName),
        sellerAddress: str('delhivery_seller_address', dv.sellerAddress),
        sellerPhone: str('delhivery_seller_phone', dv.sellerPhone),
        eddSettingsJson: str('edd_settings', d.values.eddSettingsJson),
      },
      storefront: {
        featuredLimit: Math.max(1, Math.round(num('storefront_featured_limit', d.storefront.featuredLimit))),
        newArrivalsLimit: Math.max(1, Math.round(num('storefront_new_arrivals_limit', d.storefront.newArrivalsLimit))),
        statsJson: str('storefront_stats_json', d.storefront.statsJson),
        aboutCopy: str('storefront_about_copy', tenantScoped ? '' : d.storefront.aboutCopy),
        metaTagline: str('meta_tagline', tenantScoped ? '' : d.storefront.metaTagline),
        metaDescription: str('meta_description', tenantScoped ? '' : d.storefront.metaDescription),
        businessHours: str('business_hours', tenantScoped ? '' : d.storefront.businessHours),
        homeFeedEnabled: bool('storefront_home_feed_enabled', d.storefront.homeFeedEnabled),
      },
      shortcuts: {
        newProduct: str('shortcut_new_product', d.shortcuts.newProduct),
        cashSale: str('shortcut_cash_sale', d.shortcuts.cashSale),
        quotation: str('shortcut_quotation', d.shortcuts.quotation),
        newPo: str('shortcut_new_po', d.shortcuts.newPo),
        orders: str('shortcut_orders', d.shortcuts.orders),
        packingSlips: str('shortcut_packing_slips', d.shortcuts.packingSlips),
        returns: str('shortcut_returns', d.shortcuts.returns),
        gst: str('shortcut_gst', d.shortcuts.gst),
        labels: str('shortcut_labels', d.shortcuts.labels),
        inventory: str('shortcut_inventory', d.shortcuts.inventory),
        coupons: str('shortcut_coupons', d.shortcuts.coupons),
        campaign: str('shortcut_campaign', d.shortcuts.campaign),
        financial: str('shortcut_financial', d.shortcuts.financial),
        customers: str('shortcut_customers', d.shortcuts.customers),
        crm: str('shortcut_crm', d.shortcuts.crm),
        reviews: str('shortcut_reviews', d.shortcuts.reviews),
        aiAgent: str('shortcut_ai_agent', d.shortcuts.aiAgent),
        customShortcuts: str('shortcut_custom', d.shortcuts.customShortcuts),
      },
      marketing: {
        googleTagId: str('google_tag_id', ''),
        googleAdsConversionId: str('google_ads_conversion_id', ''),
        googleAdsConversionLabel: str('google_ads_conversion_label', ''),
        googleTagManagerId: str('google_tag_manager_id', ''),
      },
      // Missing row: the flagship has its app, a tenant has none. A saved '' clears it.
      mobileApp: {
        buildId: m.has('mobile_app_build_id')
          ? (m.get('mobile_app_build_id') ?? '').trim() || null
          : tenantScoped
            ? null
            : FLAGSHIP_APP_BUILD_ID,
      },
      ownDelhivery: d.ownDelhivery,
      locks: {},
      media: Object.fromEntries(
        Object.entries(MEDIA_LIMIT_KEYS).map(([k, key]) => [k, num(key, d.media[k as keyof MediaLimits])])
      ) as unknown as MediaLimits,
      manualMethods,
    }

    // COD is offered only when its cash remits to the tenant's own carrier account: a store in own mode for any carrier, or
    // the tenant that owns the central account (tenants.kind = 'flagship'). A platform-mode store's shipping
    // cost is fronted by the platform and reconciled post-pickup against the prepaid wallet, so COD (no upfront
    // collection) would leave that charge unrecoverable. Gate it here at the single source that flows to the
    // buyer UI, getFeatureFlags, and the order create/create-direct server checks.
    try {
      const { billingTenantId } = await import('@/lib/tenancy/tenant-context')
      const tenantId = await billingTenantId()
      const { controlPlanePool } = await import('@/lib/tenant-registry')
      const cp = await controlPlanePool().query(`SELECT own_delhivery, own_shiprocket, kind FROM tenants WHERE id = $1`, [tenantId])
      const row = cp.rows[0]
      // Any own carrier account (not only Delhivery): COD cash remits to the account that ships it.
      result.ownDelhivery = !!row && (row.own_delhivery === true || row.own_shiprocket === true || row.kind === 'flagship')
      if (!result.ownDelhivery) result.flags.codEnabled = false
    } catch {
      // Control-plane hiccup: fail closed on COD (and the toggle lock) so a platform-Delhivery tenant
      // can't collect COD it can't reconcile.
      result.ownDelhivery = false
      result.flags.codEnabled = false
    }

    // Plan-gated feature flags: the site-controls UI locks these toggles off when the plan lacks the
    // scope, but the stored/default flag is otherwise true — so force them off here at the source,
    // matching the UI, so no consumer enforces a feature the tenant's plan does not include.
    //   • Stock validation → inventory:read (Growth+)
    //   • Birthday rewards  → campaigns:read (Pro+); loyalty/referral are gated in their own getters.
    if (result.flags.inventoryValidationEnabled || result.flags.birthdayEnabled) {
      try {
        const { resolveTenantId } = await import('@/lib/tenancy/tenant-context')
        const tenantId = await resolveTenantId()
        if (tenantId) {
          const { getTenantPlan } = await import('@/lib/auth/plan-gate')
          const { scopes } = await getTenantPlan(tenantId)
          if (!scopes.has('inventory:read')) result.flags.inventoryValidationEnabled = false
          if (!scopes.has('campaigns:read')) result.flags.birthdayEnabled = false
        }
      } catch {
        // Control-plane hiccup: leave the stored flags as-is (the UI lock remains the backstop).
      }
    }

    // SMS & WhatsApp add-on: a tenant store sends on a channel only once it has bought the add-on and
    // Jeffi has assigned its sender. Forced off here so every consumer (flags API, login channels,
    // composer, campaigns, sms.ts / whatsapp.ts / sendByTemplate) hides and refuses a locked channel.
    // Read from the tenant's own row, Jeffi Stores' included. A lookup that fails locks both channels.
    try {
      const { billingTenantId } = await import('@/lib/tenancy/tenant-context')
      const tenantId = await billingTenantId()
      const { messagingEntitlement } = await import('@/lib/billing/messaging-addon')
      // Fresher than its own 60 s cache, so with this 30 s cache a purchase shows within a minute.
      const e = await messagingEntitlement(tenantId, { maxAgeMs: TTL_MS })
      if (e.sms !== 'ok') {
        result.locks.sms = e.sms
        result.flags.smsEnabled = false
      }
      if (e.whatsapp !== 'ok') {
        result.locks.whatsapp = e.whatsapp
        result.flags.whatsappEnabled = false
      }
      if (!isIndiaStore(region)) {
        const { customerReach } = await import('@/lib/messaging/tenant-senders')
        const reach = await customerReach(tenantId)
        result.reach = { sms: result.flags.smsEnabled ? reach.sms : [], whatsapp: result.flags.whatsappEnabled ? reach.whatsapp : [] }
      }
    } catch {
      result.locks.sms = 'addon'
      result.locks.whatsapp = 'addon'
      result.flags.smsEnabled = false
      result.flags.whatsappEnabled = false
    }

    // No store app, no push: forced off so every sender (notifyPush, broadcasts, campaign push) and
    // every push UI is off until a build ID is set.
    if (!result.mobileApp.buildId) {
      result.locks.push = 'app'
      result.flags.pushEnabled = false
      result.flags.marketingPushEnabled = false
    }

    // Last, so nothing above can turn an India-only switch back on. Abroad, a connected Stripe or PayPal account is an
    // online payment; a connected PayPal account also hides the manual PayPal. Both switches off: nothing is asked.
    const online =
      !isIndiaStore(region) && (stripeMode() !== 'off' || paypalMode() !== 'off')
        ? await import('@/lib/payments/online-abroad').then(m => m.onlineMethodsAbroad(getCurrentTenant()?.tenantId)).catch(() => null)
        : null
    result.flags = maskIndiaOnlyFlags(result.flags, region, { onlinePayment: !!(online?.stripe || online?.paypal) })
    if (online?.paypal) {
      result.hiddenManualTypes = ['paypal']
      result.flags.manualPaymentsEnabled = result.flags.manualPaymentsEnabled && shopperManualMethods(result).length > 0
    }

    cache.set(key, { value: result, expiresAt: Date.now() + TTL_MS })
    return result
  } catch {
    // Even the failure path must not hand a tenant the platform's identity.
    const identity = await identityDefaults()
    const tenant = getCurrentTenant() != null || (await tenantSlugFromHeaders()) != null
    if (!tenant) return { ...DEFAULTS, identity, locks: {} }
    // A tenant has no app unless its own settings say so, and those could not be read. Its country still comes from its
    // tenants row or, on a plain request, from the last read that worked.
    const region = { country: getCurrentTenant()?.country ?? lastCountry.get(key) ?? INDIA_REGION.country }
    return {
      ...DEFAULTS,
      identity,
      flags: maskIndiaOnlyFlags({ ...DEFAULTS.flags, pushEnabled: false, marketingPushEnabled: false }, region),
      values: valueDefaults(region),
      mobileApp: { buildId: null },
      locks: { push: 'app' },
    }
  }
}

// Focused helpers so call sites read exactly what they need.
export async function getStoreIdentity(): Promise<StoreIdentity> {
  return (await getSiteControls()).identity
}
export async function getFeatureFlags(): Promise<FeatureFlags> {
  return (await getSiteControls()).flags
}
export async function getBusinessValues(): Promise<BusinessValues> {
  return (await getSiteControls()).values
}
export async function getStorefrontContent(): Promise<StorefrontContent> {
  return (await getSiteControls()).storefront
}

/** Clear the current tenant's entry, or every entry when called without a tenant in scope. */
export function invalidateSiteControlsCache() {
  const t = getCurrentTenant()
  if (t) cache.delete(t.tenantId)
  else cache.clear()
}

export { DEFAULTS as SITE_CONTROLS_DEFAULTS }
export { cacheKey as tenantCacheKey }
