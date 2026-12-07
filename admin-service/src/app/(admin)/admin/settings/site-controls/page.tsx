import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { queryOne, queryMany, query } from '@/lib/shared/db'
import { getSiteControls, SITE_CONTROLS_DEFAULTS, invalidateSiteControlsCache } from '@/lib/catalog/site-controls'
import { getDeliverySettings } from '@/lib/shipping/delivery-settings'
import { storedAdminScopes } from '@/lib/auth/stored-scopes'
import { hasScope, isPlatformOwner } from '@/lib/auth/scopes'
import { hasPlanScope } from '@/lib/auth/plan-gate'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import {
  SectionCard,
  TextControl,
  TextAreaControl,
  NumberControl,
  ToggleControl,
  FullSpan,
  KeyboardShortcutControl,
} from '@/components/admin/site-controls/controls'
import LogoUploader from '@/components/admin/site-controls/LogoUploader'
import CustomShortcutsCard, { CustomShortcut } from '@/components/admin/site-controls/CustomShortcutsCard'
import OrderFlowControls from '@/components/admin/site-controls/OrderFlowControls'
import { countProductsWithoutStockSync } from '@/lib/orders/inventory'
import { countRestorableStockSync } from '@/lib/catalog/stock-controls'
import DeliverySettingsForm from '@/components/admin/DeliverySettingsForm'
import CustomerTagDefinitionsCard from '@/components/admin/CustomerTagDefinitionsCard'
import TemplateVariablesPanel from '@/components/admin/site-controls/TemplateVariablesPanel'
import DeliveryEstimateCard from '@/components/admin/site-controls/DeliveryEstimateCard'
import GoogleTagCard from '@/components/admin/site-controls/GoogleTagCard'
import SignInMethodsCard from '@/components/admin/site-controls/SignInMethodsCard'
import { listSignInMethodsAdmin } from '@/lib/auth/social/config'
import { signInHosts, signInRedirectUris } from '@/lib/auth/social/hosts'
import { credentialOwnerId } from '@/lib/integrations/owner'
import UpiCollectionCard from '@/components/admin/UpiCollectionCard'
import OpsEmailCard, { type OpsEmailAdmin } from '@/components/admin/site-controls/OpsEmailCard'
import { loadOpsEmail } from '@/lib/shared/ops-email'
import { OPS_ATTACHMENTS, OPS_SECTIONS, OPS_SECTION_IDS } from '@/lib/shared/ops-email-config'
import { planGate } from '@/lib/auth/plan-gate'
import SiteControlsTabs from '@/components/admin/site-controls/SiteControlsTabs'
import { Suspense } from 'react'
import RecordTabs from '@/components/admin/translations/RecordTabs'
import SiteTranslationsCard from '@/components/admin/translations/SiteTranslationsCard'
import { resolveTenant, resolveTenantId } from '@/lib/tenancy/tenant-context'
import { BUILTIN_SHORTCUT_SCOPES } from '@/lib/auth/shortcut-scopes'
import { getLoyaltySettings } from '@/lib/loyalty/settings'
import { getProviderPolicy } from '@/lib/providers/policy'
import { getReferralSettings } from '@/lib/referrals/settings'
import { PageHeader } from '@/components/admin/kit/layout'

const providerLabel = (p: string) => (p === 'aws' ? 'AWS' : 'Twilio')

export const dynamic = 'force-dynamic'
export const revalidate = 0

const BUILTIN_SHORTCUT_KEYS: Record<string, string> = {
  shortcut_new_product: SITE_CONTROLS_DEFAULTS.shortcuts.newProduct,
  shortcut_cash_sale: SITE_CONTROLS_DEFAULTS.shortcuts.cashSale,
  shortcut_quotation: SITE_CONTROLS_DEFAULTS.shortcuts.quotation,
  shortcut_new_po: SITE_CONTROLS_DEFAULTS.shortcuts.newPo,
  shortcut_orders: SITE_CONTROLS_DEFAULTS.shortcuts.orders,
  shortcut_packing_slips: SITE_CONTROLS_DEFAULTS.shortcuts.packingSlips,
  shortcut_returns: SITE_CONTROLS_DEFAULTS.shortcuts.returns,
  shortcut_gst: SITE_CONTROLS_DEFAULTS.shortcuts.gst,
  shortcut_labels: SITE_CONTROLS_DEFAULTS.shortcuts.labels,
  shortcut_inventory: SITE_CONTROLS_DEFAULTS.shortcuts.inventory,
  shortcut_coupons: SITE_CONTROLS_DEFAULTS.shortcuts.coupons,
  shortcut_campaign: SITE_CONTROLS_DEFAULTS.shortcuts.campaign,
  shortcut_financial: SITE_CONTROLS_DEFAULTS.shortcuts.financial,
  shortcut_customers: SITE_CONTROLS_DEFAULTS.shortcuts.customers,
  shortcut_crm: SITE_CONTROLS_DEFAULTS.shortcuts.crm,
  shortcut_reviews: SITE_CONTROLS_DEFAULTS.shortcuts.reviews,
  shortcut_ai_agent: SITE_CONTROLS_DEFAULTS.shortcuts.aiAgent,
}

async function seedBuiltinShortcuts() {
  const rows = await queryMany<{ key: string; value: string }>(
    `SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`,
    [Object.keys(BUILTIN_SHORTCUT_KEYS)]
  )
  const existing = new Map(rows.map(r => [r.key, r.value]))
  let changed = false

  for (const [k, def] of Object.entries(BUILTIN_SHORTCUT_KEYS)) {
    const current = existing.get(k)
    // Insert if missing.
    if (current === undefined) {
      await query(
        `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO NOTHING`,
        [k, def]
      )
      changed = true
      continue
    }
    // Migrate rows still on the superseded plain "mod+<letter>" default to the
    // new "mod+shift+<letter>" default (Chrome reserves plain Ctrl/⌘ combos).
    if (def.startsWith('mod+shift+') && current === def.replace('mod+shift+', 'mod+')) {
      await query(`UPDATE site_settings SET value = $2, updated_at = NOW() WHERE key = $1`, [k, def])
      changed = true
    }
  }

  if (changed) invalidateSiteControlsCache()
}

// The daily email card: its settings, the admins it can go to, and what the plan leaves locked (with the plan that has it).
async function loadOpsEmailCard() {
  const [{ cfg, planHas }, admins, tenantId] = await Promise.all([
    loadOpsEmail(),
    queryMany<OpsEmailAdmin>(
      `SELECT a.id::text, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS name, u.email, a.role
         FROM admins a JOIN users u ON u.id = a.user_id
        WHERE a.is_active = TRUE AND u.email IS NOT NULL ORDER BY u.first_name, u.email`
    ),
    resolveTenantId().catch(() => null),
  ])
  const t = await getTranslations('admin.core')
  const lockLabel = async (scope: string | null | undefined) => {
    if (!scope || planHas(scope) || !tenantId) return null
    const plan = (await planGate(tenantId, scope)).upgradeRequired
    return plan ? t('siteControls.dailyEmail.planLock', { plan: `${plan[0].toUpperCase()}${plan.slice(1)}` }) : t('siteControls.dailyEmail.notInPlan')
  }
  const lockedSections: Record<string, string> = {}
  for (const id of OPS_SECTION_IDS) {
    const l = await lockLabel((OPS_SECTIONS[id] as { scope?: string }).scope)
    if (l) lockedSections[id] = l
  }
  const lockedAttachments: Record<string, string> = {}
  for (const k of Object.keys(OPS_ATTACHMENTS) as Array<keyof typeof OPS_ATTACHMENTS>) {
    const l = await lockLabel(OPS_ATTACHMENTS[k].scope)
    if (l) lockedAttachments[k] = l
  }
  return { cfg, admins, lockedSections, lockedAttachments }
}

async function loadInvoiceKeys(): Promise<Record<string, string>> {
  const rows = await queryMany<{ key: string; value: string }>(
    `SELECT key, value FROM site_settings WHERE key LIKE 'business_%' OR key LIKE 'bank_%' OR key IN ('invoice_prefix', 'min_order_amount')`
  )
  const m: Record<string, string> = {}
  for (const r of rows) m[r.key] = r.value ?? ''
  return m
}

export default async function SiteControlsPage() {
  const headersList = await headers()
  const adminId = headersList.get('x-user-id') || ''
  const host = await getHost()

  const admin = await queryOne<{ role: string; scopes: string[] }>(`SELECT role, scopes FROM admins WHERE id = $1`, [
    adminId,
  ])
  const adminScopes = admin ? await storedAdminScopes(admin.role, admin.scopes) : []
  if (!admin || !hasScope(admin.role, adminScopes, 'settings:write')) {
    redirect(ap('/admin/settings', host))
  }

  await seedBuiltinShortcuts()
  const [c, loyalty, referral, providerPolicy] = await Promise.all([
    getSiteControls(),
    getLoyaltySettings(),
    getReferralSettings(),
    getProviderPolicy(),
  ])
  const inv = await loadInvoiceKeys()
  const opsEmail = await loadOpsEmailCard()
  const [signInMethods, signInUris] = await Promise.all([
    listSignInMethodsAdmin(await credentialOwnerId()).catch(() => []),
    signInHosts().then(signInRedirectUris),
  ])
  const delivery = await getDeliverySettings()
  const withoutSync = await countProductsWithoutStockSync().catch(() => 0)
  const restorable = await countRestorableStockSync().catch(() => 0)
  const isTenant = (await resolveTenant().catch(() => null)) != null
  const hasCrm = hasScope(admin.role, adminScopes, 'crm:read')
  const hasInventory = hasScope(admin.role, adminScopes, 'inventory:read')
  // Customer reward programs (loyalty / refer & earn / birthday) ship on the campaigns scope — Pro+
  // only. Gate on the PLAN, not the admin's role scopes: a tenant super_admin's stored scopes are a
  // full set, so hasScope alone would never lock them. hasPlanScope folds in getTenantPlan (and
  // returns true for the flagship, which has no plan limit).
  const hasCustomerPrograms = await hasPlanScope(admin.role, adminScopes, 'campaigns:read')
  const hasAgentWrite = await hasPlanScope(admin.role, adminScopes, 'agent:write')

  let customShortcuts: CustomShortcut[] = []
  try {
    customShortcuts = JSON.parse(c.shortcuts.customShortcuts || '[]')
  } catch {
    /* ignore */
  }
  // A shortcut is only offered if the admin can reach its destination — same scope map the
  // runtime handler binds against, so the editor never lists an action the session can't use.
  const canShortcut = (field: keyof typeof BUILTIN_SHORTCUT_SCOPES) =>
    hasScope(admin.role, adminScopes, BUILTIN_SHORTCUT_SCOPES[field].scope)
  const uaHeader = headersList.get('user-agent') || ''
  const isMac = /mac/i.test(uaHeader) && !/iphone|ipad/i.test(uaHeader)
  // i18n-keys: admin.core.siteControls.messagingLocks.*
  const t = await getTranslations('admin.core')

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <PageHeader
        title={t('siteControls.title')}
        description={t('siteControls.description')}
      />

      <Suspense fallback={null}>
        <SiteControlsTabs
          tabs={[
            {
              id: 'store',
              label: t('siteControls.tabs.store'),
              content: (
                <>
                  <div>
                    <SectionCard
                      title={t('siteControls.identity.title')}
                      description={t('siteControls.identity.description')}
                      columns
                    >
                      <FullSpan>
                        <LogoUploader initialUrl={c.identity.logoUrl} storeName={c.identity.name} />
                      </FullSpan>
                      <FullSpan>
                        <div className="flex items-center gap-3">
                          {inv.business_favicon_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={inv.business_favicon_url}
                              alt={t('siteControls.identity.faviconAlt')}
                              className="h-8 w-8 shrink-0 rounded border border-border-default object-contain"
                            />
                          ) : null}
                          <div className="flex-1 min-w-0">
                            <TextControl
                              settingKey="business_favicon_url"
                              label={t('siteControls.identity.favicon')}
                              hint={t('siteControls.identity.faviconHint')}
                              initial={inv.business_favicon_url || ''}
                              // i18n-ignore
                              placeholder="https://…/favicon.png"
                            />
                          </div>
                        </div>
                      </FullSpan>
                      <TextControl
                        settingKey="business_name"
                        label={t('siteControls.identity.name')}
                        hint={t('siteControls.identity.nameHint')}
                        initial={c.identity.name}
                        placeholder={t('siteControls.identity.namePlaceholder')}
                      />
                      <TextControl
                        settingKey="business_email"
                        label={t('siteControls.identity.email')}
                        type="email"
                        initial={c.identity.email}
                        // i18n-ignore
                        placeholder="hello@jeffistores.in"
                      />
                      <TextControl
                        settingKey="business_phone"
                        label={t('siteControls.identity.phone')}
                        initial={c.identity.phone}
                        placeholder="+91 96853 54099"
                      />
                      <TextControl
                        settingKey="business_web"
                        label={t('siteControls.identity.web')}
                        hint={t('siteControls.identity.webHint')}
                        initial={c.identity.web}
                        // i18n-ignore
                        placeholder="jeffistores.in"
                      />
                      <TextControl
                        settingKey="business_email_accent"
                        label={t('siteControls.identity.accent')}
                        hint={t('siteControls.identity.accentHint')}
                        type="color"
                        initial={c.identity.emailAccent || '#2563eb'}
                      />
                      <TextControl
                        settingKey="meta_tagline"
                        label={t('siteControls.identity.tagline')}
                        hint={t('siteControls.identity.taglineHint')}
                        initial={c.storefront.metaTagline}
                        placeholder={t('siteControls.identity.taglinePlaceholder')}
                      />
                      <FullSpan>
                        <TextAreaControl
                          settingKey="business_hours"
                          label={t('siteControls.identity.hours')}
                          hint={t('siteControls.identity.hoursHint')}
                          initial={inv.business_hours ?? c.storefront.businessHours}
                          rows={3}
                        />
                      </FullSpan>
                    </SectionCard>
                  </div>
                  <div>
                    <SectionCard
                      title={t('siteControls.social.title')}
                      description={t('siteControls.social.description')}
                      columns
                    >
                      <TextControl
                        settingKey="business_whatsapp"
                        label={t('siteControls.social.whatsapp')}
                        hint={t('siteControls.social.whatsappHint')}
                        initial={c.identity.whatsapp ? `+${c.identity.whatsapp}` : ''}
                        placeholder="+91 98765 43210"
                      />
                      <TextControl settingKey="social_instagram" label="Instagram" initial={c.identity.socials.instagram ?? ''} placeholder="@yourstore" /> {/* i18n-ignore */}
                      <TextControl settingKey="social_facebook" label="Facebook" initial={c.identity.socials.facebook ?? ''} placeholder="facebook.com/yourstore" /> {/* i18n-ignore */}
                      <TextControl settingKey="social_youtube" label="YouTube" initial={c.identity.socials.youtube ?? ''} placeholder="@yourstore" /> {/* i18n-ignore */}
                      <TextControl settingKey="social_x" label="X" initial={c.identity.socials.x ?? ''} placeholder="@yourstore" /> {/* i18n-ignore */}
                      <TextControl settingKey="social_linkedin" label="LinkedIn" initial={c.identity.socials.linkedin ?? ''} placeholder="linkedin.com/company/yourstore" /> {/* i18n-ignore */}
                      <TextControl settingKey="social_pinterest" label="Pinterest" initial={c.identity.socials.pinterest ?? ''} placeholder="pinterest.com/yourstore" /> {/* i18n-ignore */}
                    </SectionCard>
                  </div>
                  <div>
                    <SectionCard
                      title={t('siteControls.legal.title')}
                      description={t('siteControls.legal.description')}
                      columns
                    >
                      <TextControl
                        settingKey="business_legal_name"
                        label={t('siteControls.legal.legalName')}
                        initial={inv.business_legal_name || ''}
                      />
                      <TextControl
                        settingKey="business_trade_name"
                        label={t('siteControls.legal.tradeName')}
                        initial={inv.business_trade_name || ''}
                      />
                      <TextControl settingKey="business_gstin" label="GSTIN" initial={inv.business_gstin || ''} />
                      <FullSpan>
                        <TextAreaControl
                          settingKey="business_address"
                          label={t('siteControls.legal.address')}
                          initial={inv.business_address || ''}
                          rows={3}
                        />
                      </FullSpan>
                      <TextControl settingKey="business_city" label={t('siteControls.legal.city')} initial={inv.business_city || ''} />
                      <TextControl settingKey="business_pincode" label={t('siteControls.legal.pincode')} initial={inv.business_pincode || ''} />
                      <TextControl settingKey="business_state" label={t('siteControls.legal.state')} initial={inv.business_state || ''} />
                      <TextControl
                        settingKey="business_state_code"
                        label={t('siteControls.legal.stateCode')}
                        hint={t('siteControls.legal.stateCodeHint')}
                        initial={inv.business_state_code || c.values.businessStateCode}
                      />
                      <TextControl
                        settingKey="invoice_prefix"
                        label={t('siteControls.legal.invoicePrefix')}
                        initial={inv.invoice_prefix || 'JS'}
                      />
                      <FullSpan>
                        <div className="flex items-center gap-3">
                          {inv.business_seal_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={inv.business_seal_url}
                              alt={t('siteControls.legal.sealAlt')}
                              className="h-12 w-12 shrink-0 rounded border border-border-default object-contain"
                            />
                          ) : null}
                          <div className="flex-1 min-w-0">
                            <TextControl
                              settingKey="business_seal_url"
                              label={t('siteControls.legal.seal')}
                              hint={t('siteControls.legal.sealHint')}
                              initial={inv.business_seal_url || ''}
                              // i18n-ignore
                              placeholder="https://…/seal.png"
                            />
                          </div>
                        </div>
                      </FullSpan>
                      <FullSpan>
                        <div className="pt-2 border-t border-border-default" />
                      </FullSpan>
                      <FullSpan>
                        <p className="text-xs text-foreground-muted">{t('siteControls.legal.bankInPayments')}</p>
                      </FullSpan>
                    </SectionCard>
                  </div>
                  <div>
                    <TemplateVariablesPanel />
                  </div>
                </>
              ),
            },
            {
              id: 'payments',
              label: t('siteControls.tabs.payments'),
              content: (
                <>
                  <div>
                    <SectionCard
                      title={t('siteControls.payments.title')}
                      description={t('siteControls.payments.description')}
                      columns
                    >
                      <FullSpan>
                        <ToggleControl
                          settingKey="feature_razorpay_enabled"
                          label={t('siteControls.payments.razorpay')}
                          hint={t('siteControls.payments.razorpayHint')}
                          initial={c.flags.razorpayEnabled}
                          refreshOnSave
                        />
                      </FullSpan>
                      <FullSpan>
                        <ToggleControl
                          settingKey="feature_upi_enabled"
                          label={t('siteControls.payments.upi')}
                          hint={t('siteControls.payments.upiHint')}
                          initial={c.flags.upiEnabled}
                        />
                      </FullSpan>
                      <FullSpan>
                        <ToggleControl
                          settingKey="feature_cod_enabled"
                          label={t('siteControls.payments.cod')}
                          hint={t('siteControls.payments.codHint')}
                          initial={c.flags.codEnabled}
                          locked={!c.ownDelhivery}
                          lockedHint={t('siteControls.payments.codLock')}
                        />
                      </FullSpan>
                      <FullSpan>
                        <ToggleControl
                          settingKey="feature_gst_enabled"
                          label={t('siteControls.payments.gst')}
                          hint={t('siteControls.payments.gstHint')}
                          initial={c.flags.gstEnabled}
                        />
                      </FullSpan>
                      <NumberControl
                        settingKey="cod_surcharge_flat"
                        label={t('siteControls.payments.surchargeFlat')}
                        prefix="₹"
                        initial={c.values.codSurchargeFlat}
                      />
                      <NumberControl
                        settingKey="cod_surcharge_pct"
                        label={t('siteControls.payments.surchargePct')}
                        suffix="%"
                        step={0.5}
                        initial={c.values.codSurchargePct}
                      />
                    </SectionCard>
                  </div>
                  <div>
                    <UpiCollectionCard />
                  </div>
                  <div>
                    <SectionCard
                      title={t('siteControls.bankTransfer.title')}
                      description={t('siteControls.bankTransfer.description')}
                      columns
                    >
                      <FullSpan>
                        <ToggleControl
                          settingKey="feature_bank_transfer_enabled"
                          label={t('siteControls.bankTransfer.enabled')}
                          hint={t('siteControls.bankTransfer.enabledHint')}
                          initial={c.flags.bankTransferEnabled}
                        />
                      </FullSpan>
                      <TextControl
                        settingKey="bank_holder_name"
                        label={t('siteControls.legal.accountHolder')}
                        initial={inv.bank_holder_name || ''}
                      />
                      <TextControl settingKey="bank_name" label={t('siteControls.legal.bankName')} initial={inv.bank_name || ''} />
                      <TextControl settingKey="bank_account" label={t('siteControls.legal.accountNumber')} initial={inv.bank_account || ''} />
                      <TextControl settingKey="bank_ifsc" label={t('siteControls.legal.ifsc')} initial={inv.bank_ifsc || ''} />
                      <TextControl settingKey="bank_branch" label={t('siteControls.legal.branch')} initial={inv.bank_branch || ''} />
                      <FullSpan>
                        <TextAreaControl
                          settingKey="bank_transfer_instructions"
                          label={t('siteControls.bankTransfer.instructions')}
                          hint={t('siteControls.bankTransfer.instructionsHint')}
                          initial={inv.bank_transfer_instructions || ''}
                          rows={3}
                        />
                      </FullSpan>
                      <FullSpan>
                        <ToggleControl
                          settingKey="feature_razorpay_bank_transfer_enabled"
                          label={t('siteControls.bankTransfer.razorpay')}
                          hint={t('siteControls.bankTransfer.razorpayHint')}
                          initial={c.flags.razorpayBankTransferEnabled}
                          locked={!c.flags.razorpayEnabled}
                          lockedHint={t('siteControls.bankTransfer.razorpayLock')}
                        />
                      </FullSpan>
                    </SectionCard>
                  </div>
                </>
              ),
            },
            {
              id: 'orders',
              label: t('siteControls.tabs.orders'),
              content: (
                <>
                  <div>
                    <SectionCard title={t('siteControls.orders.title')} description={t('siteControls.orders.description')} columns>
                      <NumberControl
                        settingKey="min_order_amount"
                        label={t('siteControls.orders.minAmount')}
                        hint={t('siteControls.orders.minAmountHint')}
                        prefix="₹"
                        initial={parseFloat(inv.min_order_amount || '0') || 0}
                      />
                      <NumberControl
                        settingKey="order_auto_cancel_minutes"
                        label={t('siteControls.orders.autoCancel')}
                        suffix={t('siteControls.orders.minutes')}
                        min={1}
                        initial={c.values.orderAutoCancelMinutes}
                      />
                      <NumberControl
                        settingKey="max_cart_products"
                        label={t('siteControls.orders.maxCartProducts')}
                        hint={t('siteControls.orders.maxCartProductsHint')}
                        min={1}
                        allowEmpty
                        initial={c.values.maxCartProducts}
                      />
                      <NumberControl
                        settingKey="return_standard_charge"
                        label={t('siteControls.orders.returnCharge')}
                        hint={t('siteControls.orders.returnChargeHint')}
                        prefix="₹"
                        initial={c.values.returnStandardCharge}
                      />
                      <FullSpan>
                        <OrderFlowControls
                          initialStatus={c.values.defaultOrderStatus}
                          initialValidation={hasInventory ? c.flags.inventoryValidationEnabled : false}
                          validationLocked={!hasInventory}
                          validationLockedHint={t('siteControls.orders.validationLock')}
                          initialAutoAwb={c.flags.autoAwbEnabled}
                          withoutSync={withoutSync}
                          restorable={restorable}
                        />
                      </FullSpan>
                    </SectionCard>
                  </div>
                  <div>
                    <SectionCard
                      title={t('siteControls.delivery.title')}
                      description={t('siteControls.delivery.description')}
                      columns
                    >
                      <FullSpan>
                        <DeliverySettingsForm initial={delivery} />
                      </FullSpan>
                      <FullSpan>
                        <div className="pt-2 border-t border-border-default" />
                      </FullSpan>
                      <NumberControl
                        settingKey="delivery_rate_per_kg"
                        label={t('siteControls.delivery.ratePerKg')}
                        hint={t('siteControls.delivery.ratePerKgHint')}
                        prefix="₹"
                        initial={delivery.ratePerKg}
                      />
                      <NumberControl
                        settingKey="delivery_free_weight_ceiling_kg"
                        label={t('siteControls.delivery.freeCeiling')}
                        hint={t('siteControls.delivery.freeCeilingHint')}
                        suffix="kg"
                        min={0}
                        step={0.5}
                        initial={delivery.freeWeightCeilingKg}
                      />
                      <FullSpan>
                        <div className="pt-2 border-t border-border-default" />
                      </FullSpan>
                      <NumberControl
                        settingKey="shipping_min_charge"
                        label={t('siteControls.delivery.minCharge')}
                        hint={t('siteControls.delivery.minChargeHint')}
                        prefix="₹"
                        initial={c.values.shippingMinCharge}
                      />
                      <NumberControl
                        settingKey="shipping_max_charge"
                        label={t('siteControls.delivery.maxCharge')}
                        hint={t('siteControls.delivery.maxChargeHint')}
                        prefix="₹"
                        initial={c.values.shippingMaxCharge}
                      />
                      <NumberControl
                        settingKey="default_product_weight_g"
                        label={t('siteControls.delivery.productWeight')}
                        hint={t('siteControls.delivery.productWeightHint')}
                        suffix="g"
                        min={1}
                        initial={c.values.defaultProductWeightG}
                      />
                      <NumberControl
                        settingKey="default_weight_g"
                        label={t('siteControls.delivery.lowWeight')}
                        hint={t('siteControls.delivery.lowWeightHint')}
                        suffix="g"
                        min={1}
                        initial={c.values.defaultWeightG}
                      />
                    </SectionCard>
                  </div>
                  <div>
                    <SectionCard
                      title={t('siteControls.warehouse.title')}
                      description={t('siteControls.warehouse.description')}
                      columns
                    >
                      <TextControl
                        settingKey="delhivery_pickup_location"
                        label={t('siteControls.warehouse.location')}
                        hint={t('siteControls.warehouse.locationHint')}
                        initial={c.values.pickupLocation}
                      />
                      <TextControl
                        settingKey="delhivery_seller_name"
                        label={t('siteControls.warehouse.seller')}
                        hint={t('siteControls.warehouse.sellerHint')}
                        initial={c.values.sellerName}
                      />
                      <FullSpan>
                        <TextAreaControl
                          settingKey="delhivery_seller_address"
                          label={t('siteControls.warehouse.address')}
                          hint={t('siteControls.warehouse.addressHint')}
                          initial={c.values.sellerAddress}
                          rows={2}
                        />
                      </FullSpan>
                      <TextControl
                        settingKey="delhivery_seller_phone"
                        label={t('siteControls.warehouse.phone')}
                        initial={c.values.sellerPhone}
                      />
                      <TextControl
                        settingKey="delhivery_origin_pincode"
                        label={t('siteControls.warehouse.pincode')}
                        hint={t('siteControls.warehouse.pincodeHint')}
                        initial={c.values.delhiveryOriginPincode}
                      />
                    </SectionCard>
                  </div>
                  <div>
                    <DeliveryEstimateCard />
                  </div>
                </>
              ),
            },
            ...(hasCrm
              ? [
                  {
                    id: 'notifications',
                    label: t('siteControls.tabs.notifications'),
                    content: (
                      <>
                        <div>
                          <SectionCard
                            title={t('siteControls.notifications.title')}
                            description={t('siteControls.notifications.description')}
                            columns
                          >
                            <FullSpan>
                              <ToggleControl
                                settingKey="feature_sms_enabled"
                                label={t('siteControls.notifications.sms')}
                                hint={t('siteControls.notifications.smsHint')}
                                initial={c.flags.smsEnabled}
                                locked={!!c.locks.sms}
                                lockedHint={c.locks.sms && t(`siteControls.messagingLocks.${c.locks.sms}`)}
                              />
                            </FullSpan>
                            <FullSpan>
                              <ToggleControl
                                settingKey="feature_whatsapp_enabled"
                                label={t('siteControls.notifications.whatsapp')}
                                hint={t('siteControls.notifications.whatsappHint')}
                                initial={c.flags.whatsappEnabled}
                                locked={!!c.locks.whatsapp}
                                lockedHint={c.locks.whatsapp && t(`siteControls.messagingLocks.${c.locks.whatsapp}`)}
                              />
                            </FullSpan>
                            {!isTenant && (
                              <FullSpan>
                                <TextControl
                                  settingKey="mobile_app_build_id"
                                  label={t('siteControls.notifications.buildId')}
                                  hint={t('siteControls.notifications.buildIdHint')}
                                  initial={c.mobileApp.buildId ?? ''}
                                  placeholder={t('siteControls.eg', { value: '821b6f4c-8f52-4bbe-88f6-fcf69366efaa' })}
                                  refreshOnSave
                                />
                              </FullSpan>
                            )}
                            {c.mobileApp.buildId && (
                              <>
                              <FullSpan>
                                <ToggleControl
                                  settingKey="feature_push_enabled"
                                  label={t('siteControls.notifications.push')}
                                  hint={t('siteControls.notifications.pushHint')}
                                  initial={c.flags.pushEnabled}
                                  locked={!!c.locks.push}
                                  lockedHint={c.locks.push && t(`siteControls.messagingLocks.${c.locks.push}`)}
                                />
                              </FullSpan>
                              <FullSpan>
                                <ToggleControl
                                  settingKey="feature_marketing_push_enabled"
                                  label={t('siteControls.notifications.marketingPush')}
                                  hint={t('siteControls.notifications.marketingPushHint')}
                                  initial={c.flags.marketingPushEnabled}
                                  locked={!!c.locks.push}
                                  lockedHint={c.locks.push && t(`siteControls.messagingLocks.${c.locks.push}`)}
                                />
                              </FullSpan>
                              </>
                            )}
                            <FullSpan>
                              <p className="text-xs text-foreground-muted">
                                {t('siteControls.notifications.providers', {
                                  sms: providerLabel(providerPolicy.smsProvider),
                                  whatsapp: providerLabel(providerPolicy.whatsappProvider),
                                })}
                              </p>
                            </FullSpan>
                          </SectionCard>
                        </div>
                      </>
                    ),
                  },
                ]
              : []),
            {
              id: 'customers',
              label: t('siteControls.tabs.customers'),
              content: (
                <>
                  <div>
                    <SectionCard
                      title={t('siteControls.customers.title')}
                      description={t('siteControls.customers.description')}
                      columns
                    >
                      <FullSpan>
                        <ToggleControl
                          settingKey="loyalty_enabled"
                          label={t('siteControls.customers.loyalty')}
                          hint={t('siteControls.customers.loyaltyHint')}
                          initial={hasCustomerPrograms ? loyalty.enabled : false}
                          locked={!hasCustomerPrograms}
                          lockedHint={t('siteControls.customers.proLock')}
                          refreshOnSave
                        />
                      </FullSpan>
                      <FullSpan>
                        <ToggleControl
                          settingKey="referral_enabled"
                          label={t('siteControls.customers.referral')}
                          hint={t('siteControls.customers.referralHint')}
                          initial={hasCustomerPrograms ? referral.enabled : false}
                          locked={!hasCustomerPrograms || (!loyalty.enabled && !referral.enabled)}
                          lockedHint={
                            !hasCustomerPrograms
                              ? t('siteControls.customers.proLock')
                              : t('siteControls.customers.loyaltyFirst')
                          }
                        />
                      </FullSpan>
                      <FullSpan>
                        <ToggleControl
                          settingKey="feature_birthday_enabled"
                          label={t('siteControls.customers.birthday')}
                          hint={t('siteControls.customers.birthdayHint')}
                          initial={hasCustomerPrograms ? c.flags.birthdayEnabled : false}
                          locked={!hasCustomerPrograms}
                          lockedHint={t('siteControls.customers.proLock')}
                        />
                      </FullSpan>
                    </SectionCard>
                  </div>
                  <div>
                    <CustomerTagDefinitionsCard isSuperAdmin={isPlatformOwner(admin.role)} />
                  </div>
                </>
              ),
            },
            {
              id: 'storefront',
              label: t('siteControls.tabs.storefront'),
              content: (
                <>
                  <div>
                    <RecordTabs translations={<SiteTranslationsCard scope="store" />}>
                      <SectionCard title={t('siteControls.storefront.title')} description={t('siteControls.storefront.description')} columns>
                        <NumberControl
                          settingKey="storefront_featured_limit"
                          label={t('siteControls.storefront.featured')}
                          min={1}
                          max={24}
                          initial={c.storefront.featuredLimit}
                        />
                        <NumberControl
                          settingKey="storefront_new_arrivals_limit"
                          label={t('siteControls.storefront.newArrivals')}
                          min={1}
                          max={24}
                          initial={c.storefront.newArrivalsLimit}
                        />
                        <FullSpan>
                          <TextAreaControl
                            settingKey="storefront_about_copy"
                            label={t('siteControls.storefront.about')}
                            hint={t('siteControls.storefront.aboutHint')}
                            initial={c.storefront.aboutCopy}
                            rows={4}
                            ai={{
                              context: "The store's story for the homepage About section; one or two short paragraphs.",
                            }}
                          />
                        </FullSpan>
                        <FullSpan>
                          <TextAreaControl
                            settingKey="storefront_stats_json"
                            label={t('siteControls.storefront.stats')}
                            hint={t('siteControls.storefront.statsHint', { example: '[{"label":"Years in Business","value":"10+"}]' })}
                            initial={c.storefront.statsJson}
                            rows={4}
                          />
                        </FullSpan>
                      </SectionCard>
                    </RecordTabs>
                  </div>
                  <div>
                    <SectionCard title={t('siteControls.media.title')} description={t('siteControls.media.description')} columns>
                      <NumberControl
                        settingKey="media_max_per_scope"
                        label={t('siteControls.media.perScope')}
                        min={1}
                        max={50}
                        initial={c.media.maxPerScope}
                      />
                      <NumberControl
                        settingKey="media_image_mb"
                        label={t('siteControls.media.imageMb')}
                        min={1}
                        max={20}
                        initial={c.media.imageMb}
                      />
                      <NumberControl
                        settingKey="media_video_mb"
                        label={t('siteControls.media.videoMb')}
                        min={1}
                        max={50}
                        initial={c.media.videoMb}
                      />
                      <NumberControl
                        settingKey="media_video_seconds"
                        label={t('siteControls.media.videoSeconds')}
                        min={5}
                        max={1800}
                        initial={c.media.videoSeconds}
                      />
                      <NumberControl
                        settingKey="media_document_mb"
                        label={t('siteControls.media.documentMb')}
                        min={1}
                        max={50}
                        initial={c.media.documentMb}
                      />
                      <NumberControl
                        settingKey="media_audio_mb"
                        label={t('siteControls.media.audioMb')}
                        min={1}
                        max={50}
                        initial={c.media.audioMb}
                      />
                      <NumberControl
                        settingKey="media_audio_seconds"
                        label={t('siteControls.media.audioSeconds')}
                        min={5}
                        max={3600}
                        initial={c.media.audioSeconds}
                      />
                      <NumberControl
                        settingKey="media_model_mb"
                        label={t('siteControls.media.modelMb')}
                        min={1}
                        max={100}
                        initial={c.media.modelMb}
                      />
                      <NumberControl
                        settingKey="media_spin_frames"
                        label={t('siteControls.media.spinFrames')}
                        min={2}
                        max={180}
                        initial={c.media.spinFrames}
                      />
                    </SectionCard>
                  </div>
                  <div>
                    <GoogleTagCard
                      isTenant={isTenant}
                      initial={{
                        google_tag_id: c.marketing.googleTagId,
                        google_ads_conversion_id: c.marketing.googleAdsConversionId,
                        google_ads_conversion_label: c.marketing.googleAdsConversionLabel,
                      }}
                    />
                  </div>
                </>
              ),
            },
            {
              id: 'sign-in',
              label: t('siteControls.tabs.signIn'),
              content: <SignInMethodsCard methods={signInMethods} redirectUris={signInUris} />,
            },
            {
              id: 'daily-email',
              label: t('siteControls.tabs.dailyEmail'),
              content: (
                <OpsEmailCard
                  initial={opsEmail.cfg}
                  admins={opsEmail.admins}
                  lockedSections={opsEmail.lockedSections}
                  lockedAttachments={opsEmail.lockedAttachments}
                />
              ),
            },
            {
              id: 'ai',
              label: t('siteControls.tabs.ai'),
              content: (
                <>
                  <div>
                    <SectionCard title={t('siteControls.assistant.title')} description={t('siteControls.assistant.description')} columns>
                      <FullSpan>
                        <ToggleControl
                          settingKey="feature_agent_dock_enabled"
                          label={t('siteControls.assistant.dock')}
                          hint={t('siteControls.assistant.dockHint')}
                          initial={c.flags.agentDockEnabled}
                        />
                      </FullSpan>
                      {hasAgentWrite && (
                        <FullSpan>
                          <ToggleControl
                            settingKey="feature_agent_whatsapp_enabled"
                            label={t('siteControls.assistant.whatsapp')}
                            hint={t('siteControls.assistant.whatsappHint')}
                            initial={c.flags.agentWhatsappEnabled}
                          />
                        </FullSpan>
                      )}
                    </SectionCard>
                  </div>
                  <div>
                    <SectionCard title={t('siteControls.replies.title')} description={t('siteControls.replies.description')} columns>
                      <FullSpan>
                        <ToggleControl
                          settingKey="feature_reply_actions_enabled"
                          label={t('siteControls.replies.act')}
                          hint={t('siteControls.replies.actHint')}
                          initial={c.flags.replyActionsEnabled}
                        />
                      </FullSpan>
                      <FullSpan>
                        <ToggleControl
                          settingKey="feature_reply_auto_apply"
                          label={t('siteControls.replies.autoApply')}
                          hint={t('siteControls.replies.autoApplyHint')}
                          initial={c.flags.replyAutoApply}
                        />
                      </FullSpan>
                    </SectionCard>
                  </div>
                  <div>
                    <SectionCard
                      title={t('siteControls.summaries.title')}
                      description={t('siteControls.summaries.description')}
                      columns
                    >
                      <FullSpan>
                        <ToggleControl
                          settingKey="feature_ondevice_summary_enabled"
                          label={t('siteControls.summaries.title')}
                          hint={t('siteControls.summaries.hint')}
                          initial={c.flags.ondeviceSummaryEnabled}
                        />
                      </FullSpan>
                    </SectionCard>
                  </div>
                  <div>
                    <SectionCard
                      title={t('siteControls.shortcuts.title')}
                      description={t('siteControls.shortcuts.description')}
                      columns
                    >
                      {canShortcut('newProduct') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_new_product"
                          label={t('siteControls.shortcuts.newProduct')}
                          initial={c.shortcuts.newProduct}
                        />
                      )}
                      {canShortcut('cashSale') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_cash_sale"
                          label={t('siteControls.shortcuts.cashSale')}
                          initial={c.shortcuts.cashSale}
                        />
                      )}
                      {canShortcut('quotation') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_quotation"
                          label={t('siteControls.shortcuts.quotation')}
                          initial={c.shortcuts.quotation}
                        />
                      )}
                      {canShortcut('newPo') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_new_po"
                          label={t('siteControls.shortcuts.newPo')}
                          initial={c.shortcuts.newPo}
                        />
                      )}
                      {canShortcut('orders') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_orders"
                          label={t('siteControls.shortcuts.orders')}
                          initial={c.shortcuts.orders}
                        />
                      )}
                      {canShortcut('packingSlips') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_packing_slips"
                          label={t('siteControls.shortcuts.packingSlips')}
                          initial={c.shortcuts.packingSlips}
                        />
                      )}
                      {canShortcut('returns') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_returns"
                          label={t('siteControls.shortcuts.returns')}
                          initial={c.shortcuts.returns}
                        />
                      )}
                      {canShortcut('gst') && (
                        <KeyboardShortcutControl settingKey="shortcut_gst" label="GST" initial={c.shortcuts.gst} />
                      )}
                      {canShortcut('labels') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_labels"
                          label={t('siteControls.shortcuts.labels')}
                          initial={c.shortcuts.labels}
                        />
                      )}
                      {canShortcut('inventory') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_inventory"
                          label={t('siteControls.shortcuts.inventory')}
                          initial={c.shortcuts.inventory}
                        />
                      )}
                      {canShortcut('coupons') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_coupons"
                          label={t('siteControls.shortcuts.coupons')}
                          initial={c.shortcuts.coupons}
                        />
                      )}
                      {canShortcut('campaign') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_campaign"
                          label={t('siteControls.shortcuts.campaign')}
                          initial={c.shortcuts.campaign}
                        />
                      )}
                      {canShortcut('financial') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_financial"
                          label={t('siteControls.shortcuts.financial')}
                          initial={c.shortcuts.financial}
                        />
                      )}
                      {canShortcut('customers') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_customers"
                          label={t('siteControls.shortcuts.customers')}
                          initial={c.shortcuts.customers}
                        />
                      )}
                      {canShortcut('crm') && (
                        <KeyboardShortcutControl settingKey="shortcut_crm" label="CRM" initial={c.shortcuts.crm} />
                      )}
                      {canShortcut('reviews') && (
                        <KeyboardShortcutControl
                          settingKey="shortcut_reviews"
                          label={t('siteControls.shortcuts.reviews')}
                          initial={c.shortcuts.reviews}
                        />
                      )}
                      {canShortcut('aiAgent') && (
                        <FullSpan>
                          <KeyboardShortcutControl
                            settingKey="shortcut_ai_agent"
                            label={t('siteControls.shortcuts.aiAgent')}
                            initial={c.shortcuts.aiAgent}
                          />
                        </FullSpan>
                      )}
                      <FullSpan>
                        <div className="pt-2 border-t border-border-default">
                          <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-2">
                            {t('siteControls.shortcuts.custom')}
                          </p>
                          <CustomShortcutsCard initial={customShortcuts} isMac={isMac} />
                        </div>
                      </FullSpan>
                    </SectionCard>
                  </div>
                </>
              ),
            },
          ]}
        />
      </Suspense>
    </div>
  )
}
