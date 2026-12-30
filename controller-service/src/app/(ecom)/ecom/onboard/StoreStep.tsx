'use client'

import { useState, type Dispatch, type SetStateAction } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { SUPPORTED_STORE_CURRENCIES } from '@jeffi/i18n'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import AIEnrichButton, { ECOM_ENRICH_ENDPOINT } from '@/components/admin/AIEnrichButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { ChoiceChips } from '../_ui'
import { PhoneInput } from '../_ui/phone'
import { Card } from '../dashboard/_components/Card'
import DomainSearch from '../_domains/DomainSearch'
import CompliancePanel, { categoryLabel } from './CompliancePanel'
import { PopCheck } from './fx'
import { Rise, errorCls, fieldInput, fieldLabel, fieldRow, ghostBtn } from './ui'
import { ABOUT_MAX, TAGLINE_MAX, takesWhatsapp, type StoreContact, type StoreDetails } from './store-details'
import { IntlPhoneInput, IntlPlaceFields, PhoneHint } from './IntlFields'
import { isE164 } from '@controller/lib/kyb/intl'
import { SELLING_CATEGORIES, type ComplianceState } from '@controller/lib/catalog/compliance'
import { STORE_SOCIAL_LABELS, STORE_SOCIAL_NETWORKS, socialUrl, type StoreSocialNetwork } from '@/lib/catalog/store-socials'
import { stateFromPincode } from '@/lib/shipping/india-pincode-state'
import { countryLocale } from '@/lib/ai/prompt-locale'
import { signupTimeZones } from '@controller/lib/region/signup-countries'
import Ltr from '@/components/ui/Ltr'

// The Store step: everything the generated site needs about the store (name, address, logo, tagline and story,
// contacts, social links), what it sells and the licences that needs, and an optional own domain.

const inp = fieldInput
const lbl = fieldLabel
const errCls = `mt-1 text-xs break-words ${errorCls}`

export interface DomainPick {
  name: string
  priceInr: number
  renewalPriceInr: number
}

/** A store outside India: its currency, and its time zone where the country has several. */
export interface StoreRegionPick {
  country: string
  currency: string | null
  timeZone: string | null
  onCurrency: (code: string) => void
  onTimeZone: (zone: string) => void
}

const SOCIAL_HINT: Record<StoreSocialNetwork, string> = {
  instagram: '@yourstore or instagram.com/yourstore',
  facebook: 'facebook.com/yourstore',
  youtube: '@yourstore or a channel link',
  x: '@yourstore',
  linkedin: 'linkedin.com/company/yourstore',
  pinterest: 'pinterest.com/yourstore',
}
// Hints with words in them; the rest are handles and addresses.
const WORDED_HINTS: StoreSocialNetwork[] = ['instagram', 'youtube']

export default function StoreStep({
  upgrade,
  displayName,
  onDisplayName,
  slug,
  onSlug,
  categories,
  onCategories,
  logo,
  onLogo,
  details,
  onDetails,
  compliance,
  onCompliance,
  domainPick,
  onDomainPick,
  region = null,
}: {
  /** A services workspace adding a store: its subdomain is already reserved. */
  upgrade: boolean
  displayName: string
  onDisplayName: (v: string) => void
  slug: string
  /** Raw input; the wizard slugifies it. */
  onSlug: (v: string) => void
  categories: string[]
  onCategories: (v: string[]) => void
  logo: { s3Key: string; url: string }
  onLogo: (l: { s3Key: string; url: string }) => void
  details: StoreDetails
  onDetails: Dispatch<SetStateAction<StoreDetails>>
  compliance: ComplianceState
  onCompliance: Dispatch<SetStateAction<ComplianceState>>
  domainPick: DomainPick | null
  onDomainPick: (d: DomainPick | null) => void
  /** Only for a store outside India; null keeps the step as it always was. */
  region?: StoreRegionPick | null
}) {
  const t = useTranslations('controller.ecom')
  const tc = useTranslations('common')
  // Where the store sells, and what, for the AI writing its tagline and about text.
  const soldIn = countryLocale(region?.country).country
  const storeAbout = categories.length ? ` It sells: ${categories.map(x => categoryLabel(x, t)).join(', ')}.` : ''
  const optional = <span className="text-foreground-muted font-normal">{t('onboard.field.optional')}</span>
  const [logoBusy, setLogoBusy] = useState(false)
  const [logoErr, setLogoErr] = useState<string | null>(null)
  const c = details.contact
  const setContact = (patch: Partial<StoreContact>) => onDetails(d => ({ ...d, contact: { ...d.contact, ...patch } }))

  async function uploadLogo(file: File) {
    setLogoBusy(true)
    setLogoErr(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      fd.append('kind', 'logo')
      const res = await fetch('/api/ecom/onboard/brand-upload', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setLogoErr(data.error || t('onboard.upload.failedPlain'))
        return
      }
      onLogo({ s3Key: data.s3Key, url: data.url })
    } catch {
      setLogoErr(t('onboard.upload.networkError'))
    } finally {
      setLogoBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      {region && (
        <Rise i={0}>
          <StoreRegionCard region={region} />
        </Rise>
      )}
      <Rise i={0}>
        <Card title={t('onboard.store.yourStore')}>
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div>
                <label htmlFor="store-name" className={lbl}>
                  {t('onboard.store.storeName')}
                </label>
                <input id="store-name" className={inp} value={displayName} maxLength={200} onChange={e => onDisplayName(e.target.value)} />
              </div>
              <div>
                <label htmlFor="store-subdomain" className={lbl}>
                  {t('onboard.store.subdomain')}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="store-subdomain"
                    className={`${inp} min-w-0 ${upgrade ? 'opacity-70 cursor-not-allowed' : ''}`}
                    value={slug}
                    readOnly={upgrade}
                    onChange={e => onSlug(e.target.value)}
                  />
                  <span className="shrink-0 text-sm text-foreground-muted whitespace-nowrap font-mono">.jeffistores.in</span>
                </div>
                {upgrade && <p className="text-xs text-foreground-muted mt-1">{t('onboard.store.reserved')}</p>}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-[9rem_1fr]">
              <div>
                <span className={lbl}>{t('onboard.store.logo')}</span>
                <label className={`ecom-focus relative flex min-h-[112px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border-default bg-surface p-3 transition-colors hover:border-accent-500 ${logoBusy ? 'ecom-shimmer' : ''}`}>
                  {logo.url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={logo.url} alt={t('onboard.store.logoAlt')} className="max-h-16 max-w-full object-contain motion-safe:animate-fade-in" />
                  ) : (
                    <span className="text-center text-xs text-foreground-muted">{logoBusy ? t('onboard.upload.uploading') : t('onboard.store.uploadLogo')}</span>
                  )}
                  {logo.url && <span className="text-[11px] text-foreground-muted">{logoBusy ? t('onboard.upload.uploading') : t('onboard.store.change')}</span>}
                  {logo.url && !logoBusy && <PopCheck className="absolute end-2 top-2 h-5 w-5 bg-[var(--org-sage-deep)] text-white" />}
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp"
                    className="sr-only"
                    aria-label={t('onboard.store.logoAria')}
                    disabled={logoBusy}
                    onChange={e => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f) uploadLogo(f)
                    }}
                  />
                </label>
                {logoErr ? <p className={errCls}>{logoErr}</p> : <p className="mt-1 text-[11px] text-foreground-muted">{t('onboard.store.logoHint')}</p>}
              </div>
              <div className="min-w-0 space-y-4">
                <div>
                  <label htmlFor="store-tagline" className={lbl}>
                    {t('onboard.store.tagline')} {optional}
                  </label>
                  <AIEnrichButton fieldLabel={t('onboard.store.tagline')} value={details.tagline} onChange={v => onDetails(d => ({ ...d, tagline: v }))} scope="settings:write" endpoint={ECOM_ENRICH_ENDPOINT} format="label" literal write maxLength={TAGLINE_MAX} context={`Tagline of the online store "${displayName}" in ${soldIn}, shown under its name.${storeAbout}`}>
                    <input
                      id="store-tagline"
                      className={`${inp} pe-8`}
                      maxLength={TAGLINE_MAX}
                      placeholder={region ? t('onboard.intl.taglinePlaceholder') : t('onboard.store.taglinePlaceholder')}
                      value={details.tagline}
                      onChange={e => onDetails(d => ({ ...d, tagline: e.target.value }))}
                    />
                  </AIEnrichButton>
                </div>
                <div>
                  <label htmlFor="store-about" className={lbl}>
                    {t('onboard.store.about')} {optional}
                  </label>
                  <AIEnrichButton fieldLabel={t('onboard.store.about')} value={details.about} onChange={v => onDetails(d => ({ ...d, about: v }))} scope="settings:write" endpoint={ECOM_ENRICH_ENDPOINT} format="plain" literal multiline write maxLength={ABOUT_MAX} context={`The "About us" text of the online store "${displayName}" in ${soldIn}.${storeAbout}${details.tagline ? ` Tagline: ${details.tagline}.` : ''}`}>
                    <textarea
                      id="store-about"
                      className={`${inp} h-24 resize-none pe-8`}
                      maxLength={ABOUT_MAX}
                      placeholder={t('onboard.store.aboutPlaceholder')}
                      value={details.about}
                      onChange={e => onDetails(d => ({ ...d, about: e.target.value }))}
                    />
                  </AIEnrichButton>
                </div>
              </div>
            </div>
          </div>
        </Card>
      </Rise>

      <Rise i={1}>
        <Card title={t('onboard.store.whatYouSell')}>
          <div className="space-y-5">
            <div>
              <span className={lbl}>
                {t('onboard.store.pickAll')}
              </span>
              <ChoiceChips
                multiple
                size="md"
                ariaLabel={t('onboard.store.categoriesAria')}
                className="mt-2 [&>button]:max-w-full [&>button]:whitespace-normal [&>button]:text-start"
                value={categories}
                onChange={onCategories}
                options={SELLING_CATEGORIES.map(x => ({ value: x, label: categoryLabel(x, t) }))}
              />
              {categories.length === 0 && <p className="text-xs text-foreground-muted mt-2">{t('onboard.store.selectOne')}</p>}
            </div>
            <div className="border-t border-border-default pt-5">
              <CompliancePanel categories={categories} value={compliance} onChange={onCompliance} restrictedOnly={!!region} />
            </div>
          </div>
        </Card>
      </Rise>

      <Rise i={2}>
        <Card title={t('onboard.store.reach')}>
          <p className="-mt-2 mb-4 text-xs text-foreground-muted">{region ? t('onboard.intl.reachBody') : t('onboard.store.reachBody')}</p>
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div>
                <label htmlFor="store-phone" className={lbl}>
                  {t('onboard.store.phone')}
                </label>
                {region ? (
                  <>
                    <IntlPhoneInput id="store-phone" country={region.country} value={c.phone} onChange={v => setContact({ phone: v })} />
                    <p className="mt-1 text-xs text-foreground-muted"><PhoneHint country={region.country} /></p>
                  </>
                ) : (
                  <PhoneInput id="store-phone" value={c.phone} onChange={v => setContact({ phone: v })} inputClassName={`${inp} min-w-0 flex-1`} />
                )}
              </div>
              <div>
                <label htmlFor="store-whatsapp" className={lbl}>
                  {t('onboard.store.whatsapp')} {optional}
                </label>
                {c.whatsappSame ? (
                  <div className={`flex min-w-0 items-center rounded-xl border border-border-default org-chrome px-3.5 text-sm text-foreground-secondary ${fieldRow}`}>
                    <span className="truncate">{c.phone || t('onboard.store.sameAsNumber')}</span>
                  </div>
                ) : (
                  <PhoneInput id="store-whatsapp" value={c.whatsapp} onChange={v => setContact({ whatsapp: v })} defaultCountry={region?.country} inputClassName={`${inp} min-w-0 flex-1`} />
                )}
                {/* Abroad a landline is the store phone too; it just gets no WhatsApp link. */}
                {region && c.whatsappSame && isE164(c.phone) && !takesWhatsapp(c.phone) && <p className="mt-1 text-xs text-foreground-muted">{t('onboard.store.noWhatsapp')}</p>}
                <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-foreground-secondary">
                  <input
                    type="checkbox"
                    className="h-4 w-4 shrink-0 rounded accent-accent-600"
                    checked={c.whatsappSame}
                    onChange={e => setContact({ whatsappSame: e.target.checked, ...(e.target.checked ? {} : { whatsapp: c.whatsapp || c.phone }) })}
                  />
                  {t('onboard.store.sameAsPhone')}
                </label>
              </div>
            </div>
            <label className="flex cursor-pointer items-start gap-2 text-xs text-foreground-secondary">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 rounded accent-accent-600"
                checked={c.whatsappNews}
                onChange={e => setContact({ whatsappNews: e.target.checked })}
              />
              {t('onboard.store.whatsappNews')}
            </label>
            <div>
              <label htmlFor="store-email" className={lbl}>
                {t('onboard.store.email')}
              </label>
              <input id="store-email" type="email" autoComplete="email" className={inp} maxLength={200} value={c.email} onChange={e => setContact({ email: e.target.value.trim() })} />
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="store-address" className={lbl}>
                  {t('onboard.field.address')} {optional}
                </label>
                <input
                  id="store-address"
                  className={inp}
                  maxLength={300}
                  autoComplete="street-address"
                  placeholder={t('onboard.store.addressPlaceholder')}
                  value={c.address}
                  onChange={e => setContact({ address: e.target.value })}
                />
              </div>
              {region ? (
                <IntlPlaceFields id="store" country={region.country} value={c} onChange={setContact} />
              ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="store-city" className={lbl}>
                    {t('onboard.field.city')}
                  </label>
                  <input id="store-city" className={inp} maxLength={80} autoComplete="address-level2" value={c.city} onChange={e => setContact({ city: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="store-state" className={lbl}>
                    {t('onboard.field.state')}
                  </label>
                  <input id="store-state" className={inp} maxLength={80} autoComplete="address-level1" value={c.state} onChange={e => setContact({ state: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="store-pin" className={lbl}>
                    {t('onboard.field.pinCode')}
                  </label>
                  <input
                    id="store-pin"
                    className={inp}
                    inputMode="numeric"
                    maxLength={6}
                    autoComplete="postal-code"
                    value={c.pincode}
                    onChange={e => {
                      const pincode = e.target.value.replace(/\D/g, '').slice(0, 6)
                      // The state follows from most PIN codes; never overwrite one the owner typed.
                      setContact({ pincode, ...(!c.state && pincode.length === 6 && stateFromPincode(pincode) ? { state: stateFromPincode(pincode)! } : {}) })
                    }}
                  />
                  {c.pincode && c.pincode.length !== 6 && <p className={errCls}>{t('onboard.business.pinDigits')}</p>}
                </div>
              </div>
              )}
            </div>
          </div>
        </Card>
      </Rise>

      <Rise i={3}>
        <Card title={t('onboard.store.social')}>
          <p className="-mt-2 mb-4 text-xs text-foreground-muted">{t('onboard.store.socialBody')}</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {STORE_SOCIAL_NETWORKS.map(n => {
              const raw = details.socials[n] ?? ''
              const url = socialUrl(n, raw)
              return (
                <div key={n} className="min-w-0">
                  <label htmlFor={`social-${n}`} className={lbl}>
                    {STORE_SOCIAL_LABELS[n]}
                  </label>
                  <input
                    id={`social-${n}`}
                    className={inp}
                    inputMode="url"
                    autoCapitalize="none"
                    maxLength={300}
                    placeholder={WORDED_HINTS.includes(n) ? t(`onboard.store.socialHint.${n}`) : SOCIAL_HINT[n]}
                    value={raw}
                    onChange={e => onDetails(d => ({ ...d, socials: { ...d.socials, [n]: e.target.value } }))}
                  />
                  {url === null ? (
                    <p className={errCls}>{t('onboard.store.notProfile', { network: STORE_SOCIAL_LABELS[n] })}</p>
                  ) : url && url !== raw.trim() ? (
                    <p className="mt-1 truncate text-[11px] text-foreground-muted motion-safe:animate-fade-in" title={url}><Ltr>{url}</Ltr></p>
                  ) : null}
                </div>
              )
            })}
          </div>
        </Card>
      </Rise>

      <Rise i={4}>
        <Card title={t('onboard.store.ownDomain')}>
          <p className="text-xs text-foreground-muted mb-3">
            {region ? t('onboard.intl.ownDomainBody') : t('onboard.store.ownDomainBody')}
          </p>
          {domainPick ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl org-sand px-4 py-3 motion-safe:animate-fade-in">
              <span className="min-w-0 w-full break-all font-mono text-sm text-foreground sm:w-auto sm:flex-1">{domainPick.name}</span>
              <span className="text-sm text-foreground">{t('onboard.store.pricePerYear', { price: formatPlatformMoney(domainPick.priceInr, { fractionDigits: 0 }) })}</span>
              <button type="button" onClick={() => onDomainPick(null)} className={`${ghostBtn} ms-auto shrink-0 sm:ms-0`}>
                {tc('actions.remove')}
              </button>
            </div>
          ) : (
            <DomainSearch abroad={!!region} onPick={r => onDomainPick({ name: r.domain, priceInr: r.priceInr, renewalPriceInr: r.renewalPriceInr })} />
          )}
        </Card>
      </Rise>
    </div>
  )
}

function StoreRegionCard({ region }: { region: StoreRegionPick }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const names = (() => {
    try {
      return new Intl.DisplayNames([locale], { type: 'currency' })
    } catch {
      return null
    }
  })()
  const currencyName = (code: string) => {
    try {
      return names?.of(code) ?? code
    } catch {
      return code
    }
  }
  const zones = signupTimeZones(region.country)
  return (
    <Card title={t('onboard.region.storeCard')}>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor="store-currency" className={lbl}>{t('onboard.region.currency')}</label>
          <AdminSelect
            id="store-currency"
            value={region.currency ?? ''}
            onChange={region.onCurrency}
            placeholder={t('onboard.region.currencyPick')}
            options={SUPPORTED_STORE_CURRENCIES.map(code => ({ value: code, label: `${code} · ${currencyName(code)}` }))}
            hint={t('onboard.region.currencyHint')}
          />
        </div>
        {zones.length > 1 && (
          <div className="min-w-0">
            <label htmlFor="store-zone" className={lbl}>{t('onboard.region.timeZone')}</label>
            <AdminSelect
              id="store-zone"
              value={region.timeZone ?? ''}
              onChange={region.onTimeZone}
              options={zones.map(z => ({ value: z, label: (z.split('/').pop() ?? z).replace(/_/g, ' '), hint: z }))}
              hint={t('onboard.region.timeZoneHint')}
            />
          </div>
        )}
      </div>
    </Card>
  )
}
