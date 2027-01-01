import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { getLoyaltySettings } from '@/lib/loyalty/settings'
import { reconcileLoyaltyUntilDone, type ReconcileResult } from '@/lib/loyalty/reconcile'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query } from '@/lib/shared/db'
import { pushStockAfterOrderEvent } from '@/lib/marketplace/stock'
import { invalidateDeliverySettingsCache } from '@/lib/shipping/delivery-settings'
import { DEFAULT_ORDER_STATUSES, getSiteControls, invalidateSiteControlsCache } from '@/lib/catalog/site-controls'
import type { MessagingLock, PushLock } from '@/lib/billing/messaging-locks'
import { stockFollowsInventory } from '@/lib/orders/placement'
import { enableStockSyncForAllProducts } from '@/lib/orders/inventory'
import { isGoogleTagSettingKey, validateGoogleTagSetting } from '@/lib/analytics/google-tag'
import { storeHasApp } from '@/lib/site/app-surface'
import { billingTenantId, resolveTenantId } from '@/lib/tenancy/tenant-context'
import { customerReach } from '@/lib/messaging/tenant-senders'
import { OPS_EMAIL_KEY, parseOpsEmailInput } from '@/lib/shared/ops-email-config'
import { STORE_SOCIAL_KEYS, STORE_SOCIAL_LABELS, STORE_SOCIAL_NETWORKS, STORE_WHATSAPP_KEY, socialUrl, whatsappDigits } from '@/lib/catalog/store-socials'
import { bankSettingsRefusal, type BankSettingsRefusal } from '@/lib/payments/bank-transfer/settings'
import { manualMethodsRefusal, type ManualMethodsRefusal } from '@/lib/payments/manual-methods/settings'
import { MAX_MANUAL_METHODS } from '@/lib/payments/manual-methods/catalog'
import { INDIA_ONLY_FLAGS } from '@/lib/region/country-policy'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { samplePhone } from '@/lib/shared/phone'

// All keys editable via this endpoint. Grouped for readability.
const EDITABLE_KEYS = [
  // Store rules
  'min_order_amount',
  // Delivery (already existed)
  'delivery_charges_enabled',
  'delivery_free_threshold',
  'delivery_rate_per_kg',
  'delivery_free_weight_ceiling_kg',
  // Store identity
  'business_name',
  'business_web',
  'business_logo_url',
  'business_favicon_url',
  'business_email_accent',
  'business_email',
  'business_phone',
  'business_hours',
  // WhatsApp and social profiles shown on the site (lib/catalog/store-socials.ts; normalised below)
  'business_whatsapp',
  'social_instagram',
  'social_facebook',
  'social_youtube',
  'social_x',
  'social_linkedin',
  'social_pinterest',
  // Invoice / legal / bank identity (previously DB-seeded, now editable)
  'business_gstin',
  // The letter of undertaking an Indian store exports under, and the financial year it holds for.
  'business_lut_number',
  'business_lut_year',
  // Outside India: what a European legal notice prints besides name and address (lib/legals/store-policies.ts)
  'business_vat_id',
  'business_representative',
  'business_register',
  'business_reg_number',
  'business_legal_name',
  'business_trade_name',
  'business_address',
  'business_city',
  'business_pincode',
  'business_state',
  'business_state_code',
  'business_seal_url',
  'bank_name',
  'bank_account',
  'bank_ifsc',
  'bank_branch',
  'bank_holder_name',
  'bank_transfer_instructions',
  'invoice_prefix',
  // Feature flags
  'feature_razorpay_enabled',
  'feature_upi_enabled',
  'feature_cod_enabled',
  'feature_bank_transfer_enabled',
  'feature_razorpay_bank_transfer_enabled',
  // Manual payment methods (PayPal, Wise…): the switch, and the methods as one JSON list.
  'feature_manual_payments_enabled',
  'manual_payment_methods',
  'feature_gst_enabled',
  'feature_inventory_validation_enabled',
  'feature_auto_awb_enabled',
  'feature_sms_enabled',
  'feature_whatsapp_enabled',
  'feature_push_enabled',
  'feature_marketing_push_enabled',
  'mobile_app_build_id',
  'feature_birthday_enabled',
  'feature_powered_by_enabled',
  'feature_page_tours_enabled',
  'feature_agent_dock_enabled',
  'feature_agent_whatsapp_enabled',
  'feature_reply_actions_enabled',
  'feature_reply_auto_apply',
  // Shared with Marketing > Referrals so the two switches can never disagree.
  'referral_enabled',
  'loyalty_enabled',
  'feature_ondevice_summary_enabled',
  'feature_ondevice_finetune_enabled',
  'feature_ondevice_summary_mobile_enabled',
  'feature_ondevice_summary_desktop_enabled',
  'feature_ondevice_finetune_mobile_enabled',
  'feature_ondevice_finetune_desktop_enabled',
  // Business values
  'cod_surcharge_flat',
  'cod_surcharge_pct',
  'shipping_min_charge',
  'shipping_max_charge',
  'order_auto_cancel_minutes',
  'max_cart_products',
  'order_default_status',
  'return_standard_charge',
  'delhivery_origin_pincode',
  'default_product_weight_g',
  'default_weight_g',
  'delhivery_pickup_location',
  'delhivery_seller_name',
  'delhivery_seller_address',
  'delhivery_seller_phone',
  // Storefront content
  'storefront_featured_limit',
  'storefront_new_arrivals_limit',
  'storefront_stats_json',
  'storefront_about_copy',
  'storefront_home_feed_enabled',
  'meta_tagline',
  // Google tag & Ads (validated below)
  'google_tag_id',
  'google_ads_conversion_id',
  'google_ads_conversion_label',
  'google_tag_manager_id',
  // Keyboard shortcuts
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
  // Daily ops email settings (JSON, validated below)
  OPS_EMAIL_KEY,
  // Product media limits (numbers)
  'media_max_per_scope',
  'media_image_mb',
  'media_video_mb',
  'media_video_seconds',
  'media_document_mb',
  'media_audio_mb',
  'media_audio_seconds',
  'media_model_mb',
  'media_spin_frames',
]

const EDITABLE_SET = new Set(EDITABLE_KEYS)
/** Keys whose change can start "orders go straight to processing with stock checks" (lib/orders/placement.ts). */
const STOCK_SYNC_KEYS = new Set(['order_default_status', 'feature_inventory_validation_enabled'])

// Different items per cart: a whole number of 1 or more, or blank for no limit.
function badCartLimit(updates: Array<{ key: string; value: unknown }>): boolean {
  return updates.some(u => u.key === 'max_cart_products' && !/^([1-9]\d{0,3})?$/.test(String(u.value ?? '')))
}

async function cartLimitRefusal() {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.settings.cartLimit') }, { status: 400 })
}

// Upsert a single key/value pair. site_settings has a UNIQUE(key) constraint.
// NOTE: updated_by is intentionally NOT written — its FK references users(id),
// but admin sessions expose the admins PK (adminId), not the linked user_id.
// The original settings route never set it either; the column stays nullable.
async function upsert(key: string, value: string) {
  await query(
    `INSERT INTO site_settings (key, value, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, String(value)]
  )
}

// Referral rewards are loyalty points, so the program can't be switched on without loyalty.
// Switching it off is always allowed.
async function referralNeedsLoyalty(updates: Array<{ key: string; value: unknown }>): Promise<boolean> {
  const enabling = updates.some(u => u.key === 'referral_enabled' && String(u.value) === 'true')
  return enabling && !(await getLoyaltySettings()).enabled
}
async function referralRefusal() {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.settings.referralNeedsLoyalty') }, { status: 400 })
}

// Customer reward programs (loyalty / refer & earn / birthday) are a Pro+ feature (campaigns scope),
// matching the Marketing > Customer Programs page. settings:write alone (which Basic/Growth hold) must
// not let a tenant switch these on by hitting the API directly — fail closed to the plan.
const CUSTOMER_PROGRAM_KEYS = new Set(['loyalty_enabled', 'referral_enabled', 'feature_birthday_enabled'])
async function programRefusal() {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.settings.rewardsNeedPro') }, { status: 403 })
}
// Block ENABLING a customer-program flag without the campaigns scope; turning a stale flag off (e.g.
// after a downgrade) is always allowed.
function enablesLockedProgram(updates: Array<{ key: string; value: unknown }>, hasCampaigns: boolean): boolean {
  if (hasCampaigns) return false
  return updates.some(u => CUSTOMER_PROGRAM_KEYS.has(u.key) && String(u.value) === 'true')
}

// SMS / WhatsApp can't be switched on while the add-on or the assigned number is missing (tenant stores).
async function lockedChannel(updates: Array<{ key: string; value: unknown }>): Promise<MessagingLock | null> {
  const want = (k: string) => updates.some(u => u.key === k && String(u.value) === 'true')
  const sms = want('feature_sms_enabled')
  const wa = want('feature_whatsapp_enabled')
  if (!sms && !wa) return null
  const { locks } = await getSiteControls()
  const lock = (sms && locks?.sms) || (wa && locks?.whatsapp)
  return lock || null
}

// Outside India these switches read off whatever is saved (maskIndiaOnlyFlags), so turning one on there is refused.
// Turning one off is always allowed. razorpayEnabled is saved as feature_razorpay_enabled.
const INDIA_ONLY_KEYS: ReadonlySet<string> = new Set(INDIA_ONLY_FLAGS.map(f => `feature_${f.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)}`))
const MESSAGING_KEYS = new Set(['feature_sms_enabled', 'feature_whatsapp_enabled', 'feature_agent_whatsapp_enabled'])
const PAYMENT_KEYS = new Set(['feature_razorpay_enabled', 'feature_upi_enabled', 'feature_cod_enabled', 'feature_bank_transfer_enabled', 'feature_razorpay_bank_transfer_enabled', 'feature_gst_enabled'])

const CHANNEL_OF: Record<string, 'sms' | 'whatsapp'> = { feature_sms_enabled: 'sms', feature_whatsapp_enabled: 'whatsapp' }

// The India-only switch this request turns on in a store outside India, or null. The region is read only then. SMS and
// WhatsApp may be turned on there once the store has a number of its own for them.
async function indiaOnlyKey(updates: Array<{ key: string; value: unknown }>): Promise<string | null> {
  const on = updates.filter(u => INDIA_ONLY_KEYS.has(u.key) && String(u.value) === 'true').map(u => u.key)
  if (!on.length || (await getStoreRegion().catch(() => INDIA_REGION)).isIndia) return null
  const reach = on.some(k => CHANNEL_OF[k]) ? await billingTenantId().then(customerReach).catch(() => null) : null
  return on.find(k => !reach?.[CHANNEL_OF[k]]?.length) ?? null
}

async function indiaOnlyRefusal(key: string) {
  const t = await getTranslations('admin.core')
  const error = MESSAGING_KEYS.has(key)
    ? t('siteControls.region.messaging')
    : PAYMENT_KEYS.has(key)
      ? t('siteControls.region.payments')
      : key === 'feature_auto_awb_enabled'
        ? t('siteControls.abroad.autoAwb')
        : t('api.settings.notEditableHere')
  return NextResponse.json({ error, code: 'india_only', key }, { status: 409 })
}

async function lockRefusal(lock: MessagingLock | PushLock) {
  const t = await getTranslations('admin.core')
  // i18n-keys: admin.core.api.settings.locks.*
  return NextResponse.json({ error: t(`api.settings.locks.${lock}`) }, { status: 409 })
}

const APP_BUILD_ID_KEY = 'mobile_app_build_id'
const APP_BUILD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{2,99}$/

// Trims the store app build ID in place ('' clears it); true when it is not a valid ID.
function normaliseAppBuildId(updates: Array<{ key: string; value: unknown }>): boolean {
  for (const u of updates) {
    if (u.key !== APP_BUILD_ID_KEY) continue
    const v = typeof u.value === 'string' ? u.value.trim() : ''
    if (typeof u.value !== 'string' || (v !== '' && !APP_BUILD_ID_RE.test(v))) return true
    u.value = v
  }
  return false
}

async function appBuildIdRefusal() {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.settings.appBuildId') }, { status: 400 })
}

// A tenant can't declare its own app: the build ID is set by the platform. Without an app, app push can't be
// switched on either. 403; null when the request is fine.
async function noAppDenial(updates: Array<{ key: string; value: unknown }>): Promise<NextResponse | null> {
  const wantsPush = updates.some(
    u => (u.key === 'feature_push_enabled' || u.key === 'feature_marketing_push_enabled') && String(u.value) === 'true'
  )
  const setsId = updates.some(u => u.key === APP_BUILD_ID_KEY)
  if (!wantsPush && !setsId) return null
  const isTenant = (await resolveTenantId().catch(() => null)) != null
  if (setsId && isTenant) return noAppRefusal()
  if (wantsPush && isTenant && !(await storeHasApp())) return noAppRefusal()
  return null
}

async function noAppRefusal() {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.settings.noApp') }, { status: 403 })
}

// App push can't be switched on while the store has no app build ID (counting one saved in this request).
async function lockedPush(updates: Array<{ key: string; value: unknown }>): Promise<PushLock | null> {
  const want = (k: string) => updates.some(u => u.key === k && String(u.value) === 'true')
  if (!want('feature_push_enabled') && !want('feature_marketing_push_enabled')) return null
  const saving = updates.find(u => u.key === APP_BUILD_ID_KEY)
  const hasApp = saving ? String(saving.value).trim() !== '' : !!(await getSiteControls()).mobileApp.buildId
  return hasApp ? null : 'app'
}

// The first time loyalty is switched on, past delivered orders are counted without emailing anyone,
// then the tier-upgrade email is switched on so members hear about the upgrades that follow. The
// silent pass stamps no upgrades, so this can't email anyone about tiers they already had.
async function loyaltyFirstPass(updates: Array<{ key: string; value: unknown }>): Promise<ReconcileResult | null> {
  if (!updates.some(u => u.key === 'loyalty_enabled' && String(u.value) === 'true')) return null
  const settings = await getLoyaltySettings()
  if (!settings.enabled || settings.launchedAt) return null
  const result = await reconcileLoyaltyUntilDone()
  await query(`UPDATE campaigns SET enabled = TRUE, updated_at = NOW() WHERE kind = 'loyalty_tier_upgrade'`)
  return result
}

// Normalises Google tag / Ads values in place; returns the first validation error.
function normaliseTagSettings(updates: Array<{ key: string; value: unknown }>): string | null {
  for (const u of updates) {
    if (!isGoogleTagSettingKey(u.key)) continue
    const r = validateGoogleTagSetting(u.key, u.value)
    if (!r.ok) return r.error
    u.value = r.value
  }
  return null
}

// Normalises the WhatsApp number (digits with the country code) and social links (absolute https URLs) in place;
// returns the first bad one (no network: the WhatsApp number). Empty clears the setting.
const SOCIAL_BY_KEY = new Map(STORE_SOCIAL_NETWORKS.map(n => [STORE_SOCIAL_KEYS[n], n]))
// Only a WhatsApp number needs the store's country: one typed without its code is a number there.
const linksCountry = async (updates: Array<{ key: string }>) =>
  updates.some(u => u.key === STORE_WHATSAPP_KEY) ? (await getStoreRegion().catch(() => INDIA_REGION)).country : undefined
function normaliseStoreLinks(updates: Array<{ key: string; value: unknown }>, country?: string): { network?: string } | null {
  for (const u of updates) {
    if (u.key === STORE_WHATSAPP_KEY) {
      const d = whatsappDigits(u.value, country)
      if (d === null) return {}
      u.value = d
      continue
    }
    const network = SOCIAL_BY_KEY.get(u.key)
    if (!network) continue
    const url = socialUrl(network, u.value)
    if (url === null) return { network: STORE_SOCIAL_LABELS[network] }
    u.value = url
  }
  return null
}

async function linkRefusal({ network }: { network?: string }) {
  const t = await getTranslations('admin.core')
  const country = network ? undefined : (await getStoreRegion().catch(() => INDIA_REGION)).country
  const error = network ? t('api.settings.profileLink', { network }) : t('api.settings.whatsappNumber', { example: samplePhone(country) })
  return NextResponse.json({ error }, { status: 400 })
}

async function bankRefusal(reason: BankSettingsRefusal) {
  const t = await getTranslations('admin.core')
  // i18n-keys: admin.core.api.settings.bank.*
  return NextResponse.json({ error: t(`api.settings.bank.${reason}`) }, { status: reason === 'owner' ? 403 : 400 })
}

async function manualRefusal(reason: ManualMethodsRefusal) {
  const t = await getTranslations('admin.core')
  // i18n-keys: admin.core.manualPay.errors.*
  return NextResponse.json({ error: t(`manualPay.errors.${reason}`, { max: MAX_MANUAL_METHODS }) }, { status: reason === 'owner' ? 403 : 400 })
}

async function orderStatusRefusal() {
  const t = await getTranslations('admin.core')
  return NextResponse.json({ error: t('api.settings.newOrderStatus') }, { status: 400 })
}

// Validates JSON settings in place and stamps who saved them; returns the first validation error.
function normaliseJsonSettings(updates: Array<{ key: string; value: unknown }>, adminId: string): string | null {
  for (const u of updates) {
    if (u.key !== OPS_EMAIL_KEY) continue
    const r = parseOpsEmailInput(u.value)
    if (!r.ok) return r.error
    u.value = JSON.stringify({ ...r.value, updatedBy: adminId })
  }
  return null
}

/** Stock validation decides whether the sales channels follow our inventory or their own numbers: they get them at once. */
const STOCK_MODE_KEY = 'feature_inventory_validation_enabled'

function invalidateFor(keys: string[]) {
  if (keys.some(k => k.startsWith('delivery_'))) invalidateDeliverySettingsCache()
  // Any non-delivery key may be part of site-controls; invalidate broadly (cheap).
  invalidateSiteControlsCache()
}

/** Looks at the storefront texts and policies before a write; call the result after. Never fails the save. */
async function trackStoreTexts(keys: string[]): Promise<() => Promise<void>> {
  const done = await import('@/lib/i18n/content/site-content').then(m => m.trackSettingTranslations(keys)).catch(() => null)
  return async () => {
    await done?.().catch(() => {})
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const admin = await authenticateAdmin(request)
    if (!admin) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.unauthorized') }, { status: 401 })
    }
    if (!hasScope(admin.role, admin.scopes, 'settings:write')) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.common.forbidden') }, { status: 403 })
    }

    const hasCampaigns = hasScope(admin.role, admin.scopes, 'campaigns:read')
    const body = await request.json()

    // Batch mode: { updates: [{ key, value }, ...] }
    if (Array.isArray(body?.updates)) {
      const updates = body.updates as Array<{ key: string; value: unknown }>
      const bad = updates.find(u => !EDITABLE_SET.has(u.key))
      if (bad) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.settings.notEditable', { key: bad.key }) }, { status: 400 })
      }
      const abroad = await indiaOnlyKey(updates)
      if (abroad) return indiaOnlyRefusal(abroad)
      if (badCartLimit(updates)) return cartLimitRefusal()
      if (enablesLockedProgram(updates, hasCampaigns)) return programRefusal()
      if (await referralNeedsLoyalty(updates)) return referralRefusal()
      const denied = await noAppDenial(updates)
      if (denied) return denied
      if (normaliseAppBuildId(updates)) return appBuildIdRefusal()
      const batchLock = (await lockedChannel(updates)) ?? (await lockedPush(updates))
      if (batchLock) return lockRefusal(batchLock)
      const tagError = normaliseTagSettings(updates) ?? normaliseJsonSettings(updates, admin.adminId)
      if (tagError) return NextResponse.json({ error: tagError }, { status: 400 })
      const badLink = normaliseStoreLinks(updates, await linksCountry(updates))
      if (badLink) return linkRefusal(badLink)
      const badStatus = updates.find(u => u.key === 'order_default_status' && !(DEFAULT_ORDER_STATUSES as string[]).includes(String(u.value)))
      if (badStatus) return orderStatusRefusal()
      const badBank = await bankSettingsRefusal(updates, admin)
      if (badBank) return bankRefusal(badBank)
      const badManual = await manualMethodsRefusal(updates, admin)
      if (badManual) return manualRefusal(badManual)
      const translations = await trackStoreTexts(updates.map(u => u.key))
      for (const u of updates) await upsert(u.key, String(u.value))
      invalidateFor(updates.map(u => u.key))
      await translations()
      const firstPass = await loyaltyFirstPass(updates)
      if (updates.some(u => u.key === STOCK_MODE_KEY)) pushStockAfterOrderEvent()
      const stockSync = updates.some(u => STOCK_SYNC_KEYS.has(u.key)) && (await stockFollowsInventory()) ? await enableStockSyncForAllProducts(admin) : undefined
      return NextResponse.json({ success: true, count: updates.length, firstPass, ...(stockSync ? { stockSync } : {}) })
    }

    // Single mode: { key, value }
    const { key } = body
    let { value } = body
    if (!EDITABLE_SET.has(key)) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.settings.notEditableHere') }, { status: 400 })
    }
    const abroadOne = await indiaOnlyKey([{ key, value }])
    if (abroadOne) return indiaOnlyRefusal(abroadOne)
    if (badCartLimit([{ key, value }])) return cartLimitRefusal()
    if (enablesLockedProgram([{ key, value }], hasCampaigns)) return programRefusal()
    if (await referralNeedsLoyalty([{ key, value }])) return referralRefusal()
    const deniedOne = await noAppDenial([{ key, value }])
    if (deniedOne) return deniedOne
    if (key === APP_BUILD_ID_KEY) {
      const single = [{ key, value }]
      if (normaliseAppBuildId(single)) return appBuildIdRefusal()
      value = single[0].value
    }
    const lock = (await lockedChannel([{ key, value }])) ?? (await lockedPush([{ key, value }]))
    if (lock) return lockRefusal(lock)
    if (isGoogleTagSettingKey(key)) {
      const r = validateGoogleTagSetting(key, value)
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 })
      value = r.value
    }
    if (key === OPS_EMAIL_KEY) {
      const single = [{ key, value }]
      const err = normaliseJsonSettings(single, admin.adminId)
      if (err) return NextResponse.json({ error: err }, { status: 400 })
      value = single[0].value
    }
    if (key === STORE_WHATSAPP_KEY || SOCIAL_BY_KEY.has(key)) {
      const single = [{ key, value }]
      const badLink = normaliseStoreLinks(single, await linksCountry(single))
      if (badLink) return linkRefusal(badLink)
      value = single[0].value
    }
    if (key === 'order_default_status' && !(DEFAULT_ORDER_STATUSES as string[]).includes(String(value))) return orderStatusRefusal()
    const bankUpdate = [{ key, value }]
    const badBankOne = await bankSettingsRefusal(bankUpdate, admin)
    if (badBankOne) return bankRefusal(badBankOne)
    const badManualOne = await manualMethodsRefusal(bankUpdate, admin)
    if (badManualOne) return manualRefusal(badManualOne)
    value = bankUpdate[0].value
    const translations = await trackStoreTexts([key])
    await upsert(key, String(value))
    invalidateFor([key])
    await translations()
    const firstPass = await loyaltyFirstPass([{ key, value }])
    if (key === STOCK_MODE_KEY) pushStockAfterOrderEvent()
    // Orders now go straight to processing with stock checks: every product's storefront stock must follow its units.
    const stockSync = STOCK_SYNC_KEYS.has(key) && (await stockFollowsInventory()) ? await enableStockSyncForAllProducts(admin) : undefined
    return NextResponse.json({ success: true, firstPass, ...(stockSync ? { stockSync } : {}) })
  } catch {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.settings.updateFailed') }, { status: 500 })
  }
}
