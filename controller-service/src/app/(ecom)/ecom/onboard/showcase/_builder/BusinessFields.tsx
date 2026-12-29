'use client'

import { Check, Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import AIEnrichButton, { ECOM_ENRICH_ENDPOINT } from '@/components/admin/AIEnrichButton'
import { PhoneInput } from '../../../_ui/phone'
import { Card } from '../../../dashboard/_components/Card'
import { errorCls, fieldInput, fieldLabel, fieldRow, Rise } from '../../ui'
import { stateFromPincode } from '@/lib/shipping/india-pincode-state'
import { SHOWCASE_SOCIALS, showcaseSocialUrl } from '@/lib/showcase/clean'
import { SOCIAL_NETWORK_LABELS } from '@/lib/showcase/views'
import { SHOWCASE_HOST_PREFIX, type SocialNetwork } from '@/lib/showcase/types'
import ImageField from './ImageField'
import { hasContact, slugify, type BusinessForm, type DetailsForm } from './model'
import type { SlugState } from './useShowcaseDetails'
import Ltr from '@/components/ui/Ltr'

// The business: name and site address, what it does, its story and logo; how people reach it; its social profiles.
// The same fields as the store wizard's Store step (onboarding StoreStep), for a business rather than a shop.

const inp = fieldInput
const lbl = fieldLabel
const errCls = `mt-1 break-words text-xs ${errorCls}`
const ROOT = 'jeffistores.in'

// Hints that are only a handle or a link; instagram and youtube have words and are translated.
const SOCIAL_HINT: Record<Exclude<SocialNetwork, 'instagram' | 'youtube'>, string> = {
  facebook: 'facebook.com/yourbusiness',
  x: '@yourbusiness',
  linkedin: 'linkedin.com/company/yourbusiness',
  pinterest: 'pinterest.com/yourbusiness',
}

export default function BusinessFields({
  form,
  setForm,
  slug,
  slugLocked = false,
  slugTouched,
  onSlugTouched,
  siteId,
}: {
  form: DetailsForm
  setForm: (f: (f: DetailsForm) => DetailsForm) => void
  slug: SlugState
  /** A published site keeps its address. */
  slugLocked?: boolean
  slugTouched: boolean
  onSlugTouched: () => void
  /** The site being edited; null until a new site's draft is saved. */
  siteId: string | null
}) {
  const t = useTranslations('controller.ecom')
  const optional = <span className="font-normal text-foreground-muted">{t('domains.contact.optional')}</span>
  const socialHint = (n: SocialNetwork) => (n === 'instagram' ? t('showcase.business.instagramHint') : n === 'youtube' ? t('showcase.business.youtubeHint') : SOCIAL_HINT[n])
  const b = form.business
  const set = (patch: Partial<BusinessForm>) => setForm(f => ({ ...f, business: { ...f.business, ...patch } }))
  const reachable = hasContact(b)

  return (
    <div className="space-y-4">
      <Rise i={0}>
        <Card title={t('showcase.yourBusiness')}>
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div>
                <label htmlFor="sc-name" className={lbl}>
                  {t('domains.contact.businessName')}
                </label>
                <input
                  id="sc-name"
                  className={inp}
                  maxLength={120}
                  autoComplete="organization"
                  placeholder={t('showcase.business.namePlaceholder')}
                  value={b.name}
                  onChange={e => {
                    const name = e.target.value
                    setForm(f => ({ ...f, business: { ...f.business, name }, ...(slugLocked || slugTouched ? {} : { slug: slugify(name) }) }))
                  }}
                />
              </div>
              <div>
                <label htmlFor="sc-slug" className={lbl}>
                  {t('showcase.business.siteAddress')}
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="shrink-0 font-mono text-sm text-foreground-muted">{SHOWCASE_HOST_PREFIX}</span>
                  <input
                    id="sc-slug"
                    className={`${inp} min-w-0 flex-1 basis-36 font-mono ${slugLocked ? 'cursor-not-allowed opacity-70' : ''}`}
                    value={form.slug}
                    readOnly={slugLocked}
                    autoCapitalize="none"
                    // Browsers otherwise fill this with the street address.
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={58}
                    aria-describedby="sc-slug-state"
                    onChange={e => {
                      onSlugTouched()
                      setForm(f => ({ ...f, slug: e.target.value.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').slice(0, 58) }))
                    }}
                  />
                  <span className="shrink-0 font-mono text-sm text-foreground-muted">.{ROOT}</span>
                </div>
                <p id="sc-slug-state" className="mt-1 min-h-[1rem] text-xs [overflow-wrap:anywhere]" aria-live="polite">
                  {slugLocked ? (
                    <span className="text-foreground-muted">{t('showcase.business.addressLocked')}</span>
                  ) : slug.state === 'checking' ? (
                    <span className="inline-flex items-center gap-1 text-foreground-muted">
                      <Loader2 className="h-3 w-3 animate-spin" /> {t('showcase.business.checking')}
                    </span>
                  ) : slug.state === 'ok' && form.slug ? (
                    <span className="inline-flex items-center gap-1 org-sage-text">
                      <Check className="h-3 w-3 shrink-0" strokeWidth={3} /> {t('showcase.business.yours', { host: `${SHOWCASE_HOST_PREFIX}${form.slug}.${ROOT}` })}
                    </span>
                  ) : slug.state === 'taken' ? (
                    <span className={errorCls}>{slug.error}</span>
                  ) : (
                    <span className="text-foreground-muted">{t('showcase.business.slugHint')}</span>
                  )}
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="sc-profession" className={lbl}>
                {t('showcase.business.whatYouDo')} {optional}
              </label>
              <input id="sc-profession" className={inp} maxLength={120} placeholder={t('showcase.business.whatPlaceholder')} value={b.profession} onChange={e => set({ profession: e.target.value })} />
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-[9rem_1fr]">
              <div>
                <span className={lbl}>{t('showcase.business.logo')} {optional}</span>
                <ImageField value={b.logo} onChange={url => set({ logo: url ?? '' })} kind="logo" label={t('showcase.business.uploadLogo')} className="h-28 w-full sm:w-36" fit="contain" siteId={siteId} />
                <p className="mt-1 text-[11px] text-foreground-muted">{t('showcase.business.logoHint')}</p>
              </div>
              <div className="space-y-4">
                <div>
                  <label htmlFor="sc-tagline" className={lbl}>
                    {t('showcase.business.tagline')} {optional}
                  </label>
                  <AIEnrichButton fieldLabel={t('showcase.business.tagline')} value={b.tagline} onChange={v => set({ tagline: v })} scope="settings:write" endpoint={ECOM_ENRICH_ENDPOINT} format="label" literal write maxLength={160} context={`Tagline on the one-page website of "${b.name}"${b.profession ? `, ${b.profession}` : ''}, in India.`}>
                    <input id="sc-tagline" className={`${inp} pe-8`} maxLength={160} placeholder={t('showcase.business.taglinePlaceholder')} value={b.tagline} onChange={e => set({ tagline: e.target.value })} />
                  </AIEnrichButton>
                </div>
                <div>
                  <label htmlFor="sc-about" className={lbl}>
                    {t('showcase.business.about')} {optional}
                  </label>
                  <AIEnrichButton fieldLabel={t('showcase.business.about')} value={b.about} onChange={v => set({ about: v })} scope="settings:write" endpoint={ECOM_ENRICH_ENDPOINT} format="plain" literal multiline write maxLength={2000} context={`The "About" text on the one-page website of "${b.name}"${b.profession ? `, ${b.profession}` : ''}, in India.${b.tagline ? ` Tagline: ${b.tagline}.` : ''} Written as the business, to its customers.`}>
                    <textarea
                      id="sc-about"
                      className={`${inp} h-28 resize-y pe-8`}
                      maxLength={2000}
                      placeholder={t('showcase.business.aboutPlaceholder')}
                      value={b.about}
                      onChange={e => set({ about: e.target.value })}
                    />
                  </AIEnrichButton>
                </div>
              </div>
            </div>
          </div>
        </Card>
      </Rise>

      <Rise i={1}>
        <Card title={t('showcase.business.reachTitle')}>
          <p className={`-mt-2 mb-4 text-xs transition-colors ${reachable ? 'text-foreground-muted' : 'text-red-700'}`}>
            {t('showcase.business.reachHint')}
          </p>
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div>
                <label htmlFor="sc-phone" className={lbl}>
                  {t('domains.contact.phone')}
                </label>
                <PhoneInput id="sc-phone" value={b.phone} onChange={v => set({ phone: v })} inputClassName={`${inp} min-w-0 flex-1`} />
              </div>
              <div>
                <label htmlFor="sc-whatsapp" className={lbl}>
                  WhatsApp
                </label>
                {b.whatsappSame ? (
                  <div className={`org-chrome flex min-w-0 items-center rounded-xl border border-border-default px-3.5 text-sm text-foreground-secondary ${fieldRow}`}><span className="truncate">{b.phone || t('showcase.business.sameAsPhoneNumber')}</span></div>
                ) : (
                  <PhoneInput id="sc-whatsapp" value={b.whatsapp} onChange={v => set({ whatsapp: v })} inputClassName={`${inp} min-w-0 flex-1`} />
                )}
                <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-foreground-secondary">
                  <input
                    type="checkbox"
                    className="h-4 w-4 shrink-0 rounded accent-accent-600"
                    checked={b.whatsappSame}
                    onChange={e => set({ whatsappSame: e.target.checked, ...(e.target.checked ? {} : { whatsapp: b.whatsapp || b.phone }) })}
                  />
                  {t('showcase.business.sameAsPhone')}
                </label>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div>
                <label htmlFor="sc-email" className={lbl}>
                  {t('domains.contact.email')}
                </label>
                <input id="sc-email" type="email" autoComplete="email" className={inp} maxLength={200} value={b.email} onChange={e => set({ email: e.target.value.trim() })} />
              </div>
              <div>
                <label htmlFor="sc-hours" className={lbl}>
                  {t('showcase.business.hours')} {optional}
                </label>
                <input id="sc-hours" className={inp} maxLength={160} placeholder={t('showcase.business.hoursPlaceholder')} value={b.hours} onChange={e => set({ hours: e.target.value })} />
              </div>
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="sc-address" className={lbl}>
                  {t('domains.contact.address')} {optional}
                </label>
                <input id="sc-address" className={inp} maxLength={300} autoComplete="street-address" placeholder={t('showcase.business.streetPlaceholder')} value={b.address} onChange={e => set({ address: e.target.value })} />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="sc-city" className={lbl}>
                    {t('domains.contact.city')}
                  </label>
                  <input id="sc-city" className={inp} maxLength={80} autoComplete="address-level2" value={b.city} onChange={e => set({ city: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="sc-state" className={lbl}>
                    {t('domains.contact.state')}
                  </label>
                  <input id="sc-state" className={inp} maxLength={80} autoComplete="address-level1" value={b.state} onChange={e => set({ state: e.target.value })} />
                </div>
                <div>
                  <label htmlFor="sc-pin" className={lbl}>
                    {t('domains.contact.pin')}
                  </label>
                  <input
                    id="sc-pin"
                    className={inp}
                    inputMode="numeric"
                    maxLength={6}
                    autoComplete="postal-code"
                    value={b.pincode}
                    onChange={e => {
                      const pincode = e.target.value.replace(/\D/g, '').slice(0, 6)
                      const state = !b.state && pincode.length === 6 ? stateFromPincode(pincode) : null
                      set({ pincode, ...(state ? { state } : {}) })
                    }}
                  />
                  {b.pincode && b.pincode.length !== 6 && <p className={errCls}>{t('showcase.business.pinDigits')}</p>}
                </div>
              </div>
              <div>
                <label htmlFor="sc-map" className={lbl}>
                  {t('showcase.business.mapLink')} {optional}
                </label>
                <input
                  id="sc-map"
                  className={inp}
                  dir="ltr"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={2000}
                  aria-describedby="sc-map-hint"
                  value={b.mapUrl}
                  onChange={e => set({ mapUrl: e.target.value })}
                />
                <p id="sc-map-hint" className="mt-1 text-[11px] text-foreground-muted">{t('showcase.business.mapLinkHint')}</p>
              </div>
            </div>
          </div>
        </Card>
      </Rise>

      <Rise i={2}>
        <Card title={t('showcase.business.socialTitle')}>
          <p className="-mt-2 mb-4 text-xs text-foreground-muted">{t('showcase.business.socialHint')}</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {SHOWCASE_SOCIALS.map(n => {
              const raw = b.socials[n] ?? ''
              const url = raw.trim() ? showcaseSocialUrl(n, raw) : ''
              return (
                <div key={n} className="min-w-0">
                  <label htmlFor={`sc-social-${n}`} className={lbl}>
                    {SOCIAL_NETWORK_LABELS[n]}
                  </label>
                  <input
                    id={`sc-social-${n}`}
                    className={inp}
                    inputMode="url"
                    autoCapitalize="none"
                    maxLength={300}
                    placeholder={socialHint(n)}
                    value={raw}
                    onChange={e => set({ socials: { ...b.socials, [n]: e.target.value } })}
                  />
                  {raw.trim() && !url ? (
                    <p className={errCls}>{t('showcase.business.notProfile', { network: SOCIAL_NETWORK_LABELS[n] })}</p>
                  ) : url && url !== raw.trim() ? (
                    <p className="mt-1 truncate text-[11px] text-foreground-muted" title={url}><Ltr>{url}</Ltr></p>
                  ) : null}
                </div>
              )
            })}
          </div>
        </Card>
      </Rise>
    </div>
  )
}
