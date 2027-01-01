import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { queryOne, queryMany } from '@/lib/shared/db'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { getDeliverySettings } from '@/lib/shipping/delivery-settings'
import { storedAdminScopes } from '@/lib/auth/stored-scopes'
import { hasScope, isPlatformOwner } from '@/lib/auth/scopes'
import { hasPlanScope } from '@/lib/auth/plan-gate'
import { currentPlanCanHidePoweredBy } from '@/lib/branding/powered-by-server'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { siteControlsMovedTo } from '@/lib/admin/settings-hub'
import {
  SectionCard,
  TextControl,
  TextAreaControl,
  NumberControl,
  ToggleControl,
  SelectControl,
  FullSpan,
} from '@/components/admin/site-controls/controls'
import AbroadChannels from '@/components/admin/site-controls/AbroadChannels'
import LogoUploader from '@/components/admin/site-controls/LogoUploader'
import OrderFlowControls from '@/components/admin/site-controls/OrderFlowControls'
import NumbersPanel from '@/components/admin/site-controls/numbering/NumbersPanel'
import { countProductsWithoutStockSync } from '@/lib/orders/inventory'
import { countChannelListings } from '@/lib/channels/channel-stock'
import { countRestorableStockSync } from '@/lib/catalog/stock-controls'
import DeliverySettingsForm from '@/components/admin/DeliverySettingsForm'
import CustomerTagDefinitionsCard from '@/components/admin/CustomerTagDefinitionsCard'
import TemplateVariablesPanel from '@/components/admin/site-controls/TemplateVariablesPanel'
import DeliveryEstimateCard from '@/components/admin/site-controls/DeliveryEstimateCard'
import SameDayDeliveryCard from '@/components/admin/site-controls/SameDayDeliveryCard'
import GoogleTagCard from '@/components/admin/site-controls/GoogleTagCard'
import SignInMethodsCard from '@/components/admin/site-controls/SignInMethodsCard'
import { listSignInMethodsAdmin } from '@/lib/auth/social/config'
import { signInHosts, signInRedirectUris } from '@/lib/auth/social/hosts'
import { credentialOwnerId } from '@/lib/integrations/owner'
import UpiCollectionCard from '@/components/admin/UpiCollectionCard'
import ManualPaymentMethodsCard from '@/components/admin/site-controls/ManualPaymentMethodsCard'
import StripeCard from '@/components/admin/integrations/StripeCard'
import PaypalCard from '@/components/admin/integrations/PaypalCard'
import { MANUAL_PAYMENTS_SWITCH } from '@/lib/payments/manual-methods/catalog'
import SiteControlsTabs from '@/components/admin/site-controls/SiteControlsTabs'
import { Suspense, type ReactNode } from 'react'
import LanguagesPanel from '../_components/LanguagesPanel'
import { contentScopes } from '@/lib/i18n/content/settings'
import SiteTranslationsCard from '@/components/admin/translations/SiteTranslationsCard'
import { billingTenantId, resolveTenant } from '@/lib/tenancy/tenant-context'
import { customerReach } from '@/lib/messaging/tenant-senders'
import { getLoyaltySettings } from '@/lib/loyalty/settings'
import { getProviderPolicy } from '@/lib/providers/policy'
import { getReferralSettings } from '@/lib/referrals/settings'
import { PageHeader } from '@/components/admin/kit/layout'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { lutHolds, lutRanOut, lutYearsAround } from '@jeffi/gst'
import { currencySymbol, zonedToday } from '@jeffi/i18n'
import { addressFormat, countryNames, postcodeLabel } from '@/lib/shared/address-formats'
import { isEuMember, isEuropeanStore } from '@/lib/legals/europe'
import { legalPhone } from '@/lib/legals/eu-phone'
import { phoneCountry } from '@/lib/shared/phone'

const providerLabel = (p: string) => (p === 'aws' ? 'AWS' : 'Twilio')

// A line under a field that the store still has to fill in; without one the field renders as before.
function WithNote({ note, children }: { note?: string; children: ReactNode }) {
  if (!note) return <>{children}</>
  return (
    <div>
      {children}
      <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{note}</p>
    </div>
  )
}

export const dynamic = 'force-dynamic'
export const revalidate = 0

async function loadInvoiceKeys(): Promise<Record<string, string>> {
  const rows = await queryMany<{ key: string; value: string }>(
    `SELECT key, value FROM site_settings WHERE key LIKE 'business_%' OR key LIKE 'bank_%' OR key IN ('invoice_prefix', 'min_order_amount', $1)`,
    [MANUAL_PAYMENTS_SWITCH]
  )
  const m: Record<string, string> = {}
  for (const r of rows) m[r.key] = r.value ?? ''
  return m
}

export default async function SiteControlsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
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
  // Tabs that moved to the Settings hub or into Customers keep their old links.
  const moved = siteControlsMovedTo(typeof sp.tab === 'string' ? sp.tab : null)
  if (moved) redirect(ap(moved, host))

  const [c, loyalty, referral, providerPolicy, region] = await Promise.all([
    getSiteControls(),
    getLoyaltySettings(),
    getReferralSettings(),
    getProviderPolicy(),
    getStoreRegion(),
  ])
  // Outside India the India-only switches read off whatever is saved (lib/region/country-policy), so they aren't shown.
  const india = region.isIndia
  const sign = currencySymbol(region.currency)
  // Outside India: one optional tax ID, the register entry a European legal notice prints, and the address fields the
  // country uses. An EU store's legal notice must show a phone number, and a European one the store's own email.
  const europe = isEuropeanStore(region.country)
  const euMember = isEuMember(region.country)
  const ta = await getTranslations('account')
  const format = addressFormat(region.country)
  // i18n-keys: account.addressFormat.postcode.*
  const postcodeText = ta(`addressFormat.postcode.${postcodeLabel(region.country)}`)
  // i18n-keys: account.addressFormat.region.*
  const regionText = ta(`addressFormat.region.${format.regionLabel}`)
  const phoneExample = phoneCountry(region.country)
  const emailNeeded = europe && !c.identity.email.trim()
  const phoneNeeded = euMember && !legalPhone(c.identity.phone, region.country)
  // Outside India SMS and WhatsApp go out only from a number the store has of its own, to the countries it serves.
  const numbers = india ? null : await billingTenantId().then(customerReach).catch(() => null)
  const inv = await loadInvoiceKeys()
  const today = zonedToday(region.timeZone)
  const lut = { number: inv.business_lut_number, year: inv.business_lut_year }
  const [signInMethods, signInUris] = await Promise.all([
    listSignInMethodsAdmin(await credentialOwnerId()).catch(() => []),
    signInHosts().then(signInRedirectUris),
  ])
  const delivery = await getDeliverySettings()
  const defaultWarehouse = await queryOne<{ name: string }>(`SELECT name FROM warehouses WHERE is_default AND is_active LIMIT 1`).catch(() => null)
  const withoutSync = await countProductsWithoutStockSync().catch(() => 0)
  const channelListings = await countChannelListings().catch(() => 0)
  const restorable = await countRestorableStockSync().catch(() => 0)
  const isTenant = (await resolveTenant().catch(() => null)) != null
  const hasCrm = hasScope(admin.role, adminScopes, 'crm:read')
  const hasInventory = hasScope(admin.role, adminScopes, 'inventory:read')
  // Customer reward programs (loyalty / refer & earn / birthday) ship on the campaigns scope — Pro+
  // only. Gate on the PLAN, not the admin's role scopes: a tenant super_admin's stored scopes are a
  // full set, so hasScope alone would never lock them. hasPlanScope folds in getTenantPlan (and
  // returns true for the flagship, which has no plan limit).
  const hasCustomerPrograms = await hasPlanScope(admin.role, adminScopes, 'campaigns:read')
  const canHidePoweredBy = await currentPlanCanHidePoweredBy()

  // i18n-keys: admin.core.siteControls.messagingLocks.*
  const t = await getTranslations('admin.core')
  // i18n-keys: admin.tours.ui.*
  const tt = await getTranslations('admin.tours')
  const tz = await getTranslations('admin.commerce.shippingZones')
  const tp = await getTranslations('checkout.manualPay.fields')

  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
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
                      <WithNote note={emailNeeded ? t('siteControls.abroad.emailNeeded') : undefined}>
                        <TextControl
                          settingKey="business_email"
                          label={t('siteControls.identity.email')}
                          type="email"
                          initial={c.identity.email}
                          // i18n-ignore
                          placeholder={india ? 'hello@jeffistores.in' : 'hello@yourstore.com'}
                          {...(europe ? { refreshOnSave: true } : {})}
                        />
                      </WithNote>
                      <WithNote note={phoneNeeded ? t('siteControls.abroad.phoneNeeded') : undefined}>
                        <TextControl
                          settingKey="business_phone"
                          label={t('siteControls.identity.phone')}
                          initial={c.identity.phone}
                          placeholder={india ? '+91 96853 54099' : `+${phoneExample.code} ${phoneExample.example ?? ''}`.trim()}
                          {...(euMember ? { refreshOnSave: true } : {})}
                        />
                      </WithNote>
                      <TextControl
                        settingKey="business_web"
                        label={t('siteControls.identity.web')}
                        hint={t('siteControls.identity.webHint')}
                        initial={c.identity.web}
                        // i18n-ignore
                        placeholder={india ? 'jeffistores.in' : 'yourstore.com'}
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
                        ai={{ context: 'The store tagline: a short line under the store name used in the browser title, search results and emails.', maxLength: 70 }}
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
                        placeholder={india ? '+91 98765 43210' : `+${phoneExample.code} ${phoneExample.example ?? ''}`.trim()}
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
                      {india ? (
                        <>
                          <TextControl settingKey="business_gstin" label="GSTIN" initial={inv.business_gstin || ''} />
                          <TextControl
                            settingKey="business_lut_number"
                            label={t('siteControls.legal.lutNumber')}
                            hint={t('siteControls.legal.lutNumberHint')}
                            initial={lut.number || ''}
                            refreshOnSave
                          />
                          <WithNote
                            note={
                              !lut.number?.trim() || lutHolds(lut, today)
                                ? undefined
                                : !lut.year
                                  ? t('siteControls.legal.lutNoYear')
                                  : lutRanOut(lut, today)
                                    ? t('siteControls.legal.lutRanOut')
                                    : t('siteControls.legal.lutNotYet')
                            }
                          >
                            <SelectControl
                              stacked
                              settingKey="business_lut_year"
                              label={t('siteControls.legal.lutYear')}
                              hint={t('siteControls.legal.lutYearHint')}
                              initial={lut.year || ''}
                              options={[...new Set([lut.year, ...lutYearsAround(today)])].flatMap(y => (y ? [{ value: y, label: y }] : []))}
                              refreshOnSave
                            />
                          </WithNote>
                        </>
                      ) : (
                        <TextControl
                          settingKey="business_vat_id"
                          label={t('siteControls.abroad.taxId')}
                          hint={t('siteControls.abroad.taxIdHint')}
                          initial={inv.business_vat_id || ''}
                        />
                      )}
                      {europe && (
                        <>
                          <TextControl
                            settingKey="business_representative"
                            label={t('siteControls.abroad.representative')}
                            hint={t('siteControls.abroad.representativeHint')}
                            initial={inv.business_representative || ''}
                          />
                          <TextControl
                            settingKey="business_register"
                            label={t('siteControls.abroad.register')}
                            hint={t('siteControls.abroad.registerHint')}
                            initial={inv.business_register || ''}
                          />
                          <TextControl
                            settingKey="business_reg_number"
                            label={t('siteControls.abroad.registration')}
                            hint={t('siteControls.abroad.registrationHint')}
                            initial={inv.business_reg_number || ''}
                          />
                        </>
                      )}
                      <FullSpan>
                        <TextAreaControl
                          settingKey="business_address"
                          label={t('siteControls.legal.address')}
                          initial={inv.business_address || ''}
                          rows={3}
                        />
                      </FullSpan>
                      {india ? (
                        <>
                      <TextControl settingKey="business_city" label={t('siteControls.legal.city')} initial={inv.business_city || ''} />
                      <TextControl settingKey="business_pincode" label={t('siteControls.legal.pincode')} initial={inv.business_pincode || ''} />
                      <TextControl settingKey="business_state" label={t('siteControls.legal.state')} initial={inv.business_state || ''} />
                      <TextControl
                        settingKey="business_state_code"
                        label={t('siteControls.legal.stateCode')}
                        hint={t('siteControls.legal.stateCodeHint')}
                        initial={inv.business_state_code || c.values.businessStateCode}
                      />
                        </>
                      ) : (
                        format.fields.map(field =>
                          field === 'city' ? (
                            <TextControl key={field} settingKey="business_city" label={t('siteControls.legal.city')} initial={inv.business_city || ''} />
                          ) : field === 'postcode' ? (
                            <TextControl key={field} settingKey="business_pincode" label={postcodeText} initial={inv.business_pincode || ''} />
                          ) : field === 'region' ? (
                            <TextControl key={field} settingKey="business_state" label={regionText} initial={inv.business_state || ''} />
                          ) : null
                        )
                      )}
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
                      {india ? (
                        <FullSpan>
                          <p className="text-xs text-foreground-muted">{t('siteControls.legal.bankInPayments')}</p>
                        </FullSpan>
                      ) : (
                        <>
                          <FullSpan>
                            <p className="text-xs text-foreground-muted">{t('siteControls.abroad.bankOnPapers')}</p>
                          </FullSpan>
                          <TextControl settingKey="bank_holder_name" label={t('siteControls.legal.accountHolder')} initial={inv.bank_holder_name || ''} />
                          <TextControl settingKey="bank_name" label={t('siteControls.legal.bankName')} initial={inv.bank_name || ''} />
                          <TextControl settingKey="bank_account" label={tp('account.intl_bank')} initial={inv.bank_account || ''} />
                          <TextControl settingKey="bank_ifsc" label={tp('swift')} initial={inv.bank_ifsc || ''} />
                        </>
                      )}
                    </SectionCard>
                  </div>
                  <div>
                    <TemplateVariablesPanel />
                  </div>
                  <div>
                    <SectionCard title={tt('ui.siteControlsTitle')} description={tt('ui.siteControlsDescription')}>
                      <FullSpan>
                        <ToggleControl
                          settingKey="feature_page_tours_enabled"
                          label={tt('ui.siteControlsLabel')}
                          hint={tt('ui.siteControlsHint')}
                          initial={c.flags.pageToursEnabled}
                        />
                      </FullSpan>
                    </SectionCard>
                  </div>
                </>
              ),
            },
            {
              id: 'payments',
              label: t('siteControls.tabs.payments'),
              content: (
                <>
                  {india ? (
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
                        prefix={sign}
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
                          ai={{ context: 'Instructions shown to customers who pay by bank transfer at checkout and in order emails: where to send the money, which reference to quote, and when the order is confirmed. Do not invent account numbers.', maxLength: 500 }}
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
                  ) : (
                    <>
                      <p className="text-sm text-foreground-muted">{t('siteControls.region.payments')}</p>
                      {/* The tab's name promises tax; abroad it is set on its own page. */}
                      <p className="text-sm text-foreground-muted">
                        {t('siteControls.region.taxNote')}{' '}
                        <Link href={ap('/admin/settings/taxes', host)} className="text-accent-600 dark:text-accent-400 hover:underline">
                          {t('siteControls.region.taxLink')}
                        </Link>
                      </p>
                      {/* Each shows nothing unless the platform offers it. */}
                      <StripeCard />
                      <PaypalCard />
                    </>
                  )}
                  <div>
                    <ManualPaymentMethodsCard
                      initial={c.manualMethods ?? []}
                      hiddenTypes={c.hiddenManualTypes}
                      switchOn={(inv[MANUAL_PAYMENTS_SWITCH] || '').toLowerCase() === 'true'}
                    />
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
                        prefix={sign}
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
                        prefix={sign}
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
                          channelListings={channelListings}
                        />
                      </FullSpan>
                    </SectionCard>
                  </div>
                  <div>
                    <SectionCard
                      title={t('siteControls.delivery.title')}
                      description={india ? t('siteControls.delivery.description') : t('siteControls.abroad.delivery')}
                      columns
                    >
                      {/* Outside India the store's shipping zones price delivery (lib/shipping/zones), so these rates aren't read. */}
                      {india ? (
                      <>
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
                        prefix={sign}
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
                        prefix={sign}
                        initial={c.values.shippingMinCharge}
                      />
                      <NumberControl
                        settingKey="shipping_max_charge"
                        label={t('siteControls.delivery.maxCharge')}
                        hint={t('siteControls.delivery.maxChargeHint')}
                        prefix={sign}
                        initial={c.values.shippingMaxCharge}
                      />
                      </>
                      ) : (
                        <FullSpan>
                          <p className="text-sm text-foreground">
                            {tz('siteControlsNote')}{' '}
                            <Link href={ap('/admin/settings/shipping', host)} className="text-accent-600 dark:text-accent-400 hover:underline">
                              {tz('siteControlsLink')}
                            </Link>
                          </p>
                        </FullSpan>
                      )}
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
                    <SectionCard title={t('siteControls.warehouse.title')} description={india ? t('siteControls.warehouse.description') : t('siteControls.abroad.warehouse')}>
                      <p className="text-sm text-foreground">
                        {defaultWarehouse ? t('siteControls.warehouse.shipsFrom', { name: defaultWarehouse.name }) : t('siteControls.warehouse.none')}{' '}
                        <Link href={ap('/admin/warehouses?view=warehouses', host)} className="text-accent-600 dark:text-accent-400 hover:underline">
                          {t('siteControls.warehouse.change')}
                        </Link>
                      </p>
                    </SectionCard>
                  </div>
                  <div>
                    <DeliveryEstimateCard />
                  </div>
                  {/* Same-day runs on Delhivery and six-digit PIN lists, so only in India. */}
                  {india && (
                  <div>
                    <SameDayDeliveryCard />
                  </div>
                  )}
                </>
              ),
            },
            {
              id: 'numbers',
              label: t('siteControls.tabs.numbers'),
              content: <NumbersPanel />,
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
                            {india ? (
                            <>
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
                            </>
                            ) : (
                              <AbroadChannels
                                smsTo={numbers?.sms.length ? countryNames(numbers.sms, await getLocale()) : null}
                                whatsapp={!!numbers?.whatsapp.length}
                                on={{ sms: !!c.reach?.sms.length, whatsapp: !!c.reach?.whatsapp.length }}
                                locks={c.locks}
                              />
                            )}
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
                            {india && (
                            <FullSpan>
                              <p className="text-xs text-foreground-muted">
                                {t('siteControls.notifications.providers', {
                                  sms: providerLabel(providerPolicy.smsProvider),
                                  whatsapp: providerLabel(providerPolicy.whatsappProvider),
                                })}
                              </p>
                            </FullSpan>
                            )}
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
                  <section className="space-y-3">
                    <h2 className="text-sm font-semibold text-foreground uppercase tracking-wide">{t('siteControls.signIn.title')}</h2>
                    <SignInMethodsCard methods={signInMethods} redirectUris={signInUris} />
                  </section>
                </>
              ),
            },
            {
              id: 'storefront',
              label: t('siteControls.tabs.storefront'),
              content: (
                <>
                  <div>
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
                        <FullSpan>
                          <ToggleControl
                            settingKey="storefront_home_feed_enabled"
                            label={t('siteControls.storefront.homeFeed')}
                            hint={t('siteControls.storefront.homeFeedHint')}
                            initial={c.storefront.homeFeedEnabled}
                            stacked
                          />
                        </FullSpan>
                        <FullSpan>
                          <ToggleControl
                            settingKey="feature_powered_by_enabled"
                            label={t('siteControls.storefront.poweredBy')}
                            hint={t('siteControls.storefront.poweredByHint')}
                            initial={canHidePoweredBy ? c.flags.poweredByEnabled : true}
                            locked={!canHidePoweredBy}
                            lockedHint={t('siteControls.storefront.poweredByLock')}
                          />
                        </FullSpan>
                      </SectionCard>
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
                      initial={{
                        google_tag_id: c.marketing.googleTagId,
                        google_ads_conversion_id: c.marketing.googleAdsConversionId,
                        google_ads_conversion_label: c.marketing.googleAdsConversionLabel,
                        google_tag_manager_id: c.marketing.googleTagManagerId,
                      }}
                    />
                  </div>
                </>
              ),
            },
            {
              id: 'languages',
              label: t('siteControls.tabs.languages'),
              content: (
                <>
                  <LanguagesPanel
                    canWrite={hasScope(admin.role, adminScopes, 'settings:write')}
                    canTranslate={contentScopes('read').every(sc => hasScope(admin.role, adminScopes, sc))}
                  />
                  <SiteTranslationsCard scope="store" />
                </>
              ),
            },
          ]}
        />
      </Suspense>
    </div>
  )
}
