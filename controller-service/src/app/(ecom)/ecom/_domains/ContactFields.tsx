'use client'

import { useId, useMemo } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { COUNTRIES } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { addressFormat, regionOf } from '@/lib/shared/address-formats'
import { fieldInput, fieldLabel } from '../onboard/ui'
import { IntlPhoneInput, PhoneHint } from '../onboard/IntlFields'
import { postcodeText, regionLabel, regionWord } from '../onboard/kyb-intl'
import type { DomainContact } from './types'

/**
 * The registrant contact for a domain. Route 53 keeps it private (WHOIS privacy) and the registry emails it to confirm.
 * For a store outside India (`abroad`) the contact can be in any country, in that country's address format.
 */
export default function ContactFields({ value, onChange, abroad = false }: { value: DomainContact; onChange: (c: DomainContact) => void; abroad?: boolean }) {
  const t = useTranslations('controller.ecom')
  const uid = useId()
  const set = (patch: Partial<DomainContact>) => onChange({ ...value, ...patch })
  const field = (key: keyof DomainContact, label: string, opts: { placeholder?: string; type?: string; optional?: boolean; className?: string } = {}) => (
    <div className={opts.className}>
      <label htmlFor={`${uid}-${key}`} className={fieldLabel}>
        {label}
        {opts.optional && <span className="font-normal text-foreground-muted"> {t('domains.contact.optional')}</span>}
      </label>
      <input
        id={`${uid}-${key}`}
        className={fieldInput}
        type={opts.type ?? 'text'}
        value={(value[key] as string | undefined) ?? ''}
        placeholder={opts.placeholder}
        onChange={e => set({ [key]: e.target.value } as Partial<DomainContact>)}
      />
    </div>
  )
  const pill = (type: DomainContact['contactType'], label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={value.contactType === type}
      onClick={() => set({ contactType: type })}
      className={`rounded-full px-4 py-1.5 max-md:min-h-control text-sm font-medium border transition-colors ${value.contactType === type ? 'ecom-accent-bg border-transparent' : 'border-border-default text-foreground-secondary hover:text-foreground'}`}
    >
      {label}
    </button>
  )
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label={t('domains.contact.registeredTo')} className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-foreground-secondary me-1">{t('domains.contact.registeredTo')}</span>
        {pill('PERSON', t('domains.contact.me'))}
        {pill('COMPANY', t('domains.contact.business'))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {field('firstName', t('domains.contact.firstName'))}
        {field('lastName', t('domains.contact.lastName'))}
        {value.contactType === 'COMPANY' && field('organizationName', t('domains.contact.businessName'), { className: 'sm:col-span-2' })}
        {field('email', t('domains.contact.email'), { type: 'email' })}
        {abroad ? (
          <div>
            <label htmlFor={`${uid}-phoneNumber`} className={fieldLabel}>
              {t('domains.contact.phone')}
            </label>
            <IntlPhoneInput id={`${uid}-phoneNumber`} country={value.countryCode} value={value.phoneNumber} onChange={v => set({ phoneNumber: v })} />
            <p className="mt-1 text-xs text-foreground-muted"><PhoneHint country={value.countryCode} /></p>
          </div>
        ) : (
          field('phoneNumber', t('domains.contact.phone'), { placeholder: '+91.9876543210', type: 'tel' })
        )}
        {abroad && <CountryField id={`${uid}-country`} value={value.countryCode} onChange={code => set({ countryCode: code, state: '' })} />}
        {field('addressLine1', t('domains.contact.address'), { className: 'sm:col-span-2' })}
        {field('addressLine2', t('domains.contact.address2'), { optional: true, className: 'sm:col-span-2' })}
        {field('city', t('domains.contact.city'))}
        {abroad ? (
          <AbroadPlace uid={uid} value={value} set={set} />
        ) : (
          <>
            {field('state', t('domains.contact.state'))}
            {field('zipCode', t('domains.contact.pin'))}
            <div>
              <label htmlFor={`${uid}-country`} className={fieldLabel}>{t('domains.contact.country')}</label>
              <input id={`${uid}-country`} className={`${fieldInput} opacity-70`} value={t('domains.contact.india')} readOnly aria-readonly />
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** Every country, named in the page's language; above the address, since it decides the fields below. */
function CountryField({ id, value, onChange }: { id: string; value: string; onChange: (code: string) => void }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const options = useMemo(() => {
    let names: Intl.DisplayNames | null = null
    try {
      names = new Intl.DisplayNames([locale], { type: 'region' })
    } catch {
      names = null
    }
    return Object.values(COUNTRIES)
      .map(c => ({ value: c.code, label: names?.of(c.code) ?? c.english }))
      .sort((a, b) => a.label.localeCompare(b.label, locale))
  }, [locale])
  return (
    <div className="sm:col-span-2">
      <label htmlFor={id} className={fieldLabel}>
        {t('domains.contact.country')}
      </label>
      <AdminSelect id={id} value={value} onChange={onChange} options={options} />
    </div>
  )
}

/** The state where the country's addresses have one (from its list where it has one), and its postcode. */
function AbroadPlace({ uid, value, set }: { uid: string; value: DomainContact; set: (patch: Partial<DomainContact>) => void }) {
  const t = useTranslations('controller.ecom')
  const f = addressFormat(value.countryCode)
  const optional = (part: string) => (f.required.includes(part) ? null : <span className="font-normal text-foreground-muted"> {t('domains.contact.optional')}</span>)
  return (
    <>
      {f.fields.includes('region') && (
        <div>
          <label htmlFor={`${uid}-state`} className={fieldLabel}>
            {regionLabel(f, t)}
            {optional('region')}
          </label>
          {f.regions?.length ? (
            <AdminSelect
              id={`${uid}-state`}
              value={regionOf(f, value.state)?.name ?? value.state}
              onChange={v => set({ state: v })}
              placeholder={t('onboard.intl.address.regionPick', { region: regionWord(f, t) })}
              options={f.regions.map(r => ({ value: r.name, label: r.name }))}
            />
          ) : (
            <input id={`${uid}-state`} className={fieldInput} maxLength={64} value={value.state} onChange={e => set({ state: e.target.value })} />
          )}
        </div>
      )}
      {f.fields.includes('postcode') && (
        <div>
          <label htmlFor={`${uid}-zipCode`} className={fieldLabel}>
            {postcodeText(value.countryCode, t)}
            {optional('postcode')}
          </label>
          <input
            id={`${uid}-zipCode`}
            className={fieldInput}
            maxLength={10}
            autoCapitalize="characters"
            placeholder={f.postcode?.example}
            value={value.zipCode}
            onChange={e => set({ zipCode: e.target.value })}
          />
        </div>
      )}
    </>
  )
}
