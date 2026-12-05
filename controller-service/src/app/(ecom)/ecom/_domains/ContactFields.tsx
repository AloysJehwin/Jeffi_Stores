'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { fieldInput, fieldLabel } from '../onboard/ui'
import type { DomainContact } from './types'

/** The registrant contact for a domain. Route 53 keeps it private (WHOIS privacy) and the registry emails it to confirm. */
export default function ContactFields({ value, onChange }: { value: DomainContact; onChange: (c: DomainContact) => void }) {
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
      className={`rounded-full px-4 py-1.5 text-sm font-medium border transition-colors ${value.contactType === type ? 'ecom-accent-bg border-transparent' : 'border-border-default text-foreground-secondary hover:text-foreground'}`}
    >
      {label}
    </button>
  )
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label={t('domains.contact.registeredTo')} className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-foreground-secondary mr-1">{t('domains.contact.registeredTo')}</span>
        {pill('PERSON', t('domains.contact.me'))}
        {pill('COMPANY', t('domains.contact.business'))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {field('firstName', t('domains.contact.firstName'))}
        {field('lastName', t('domains.contact.lastName'))}
        {value.contactType === 'COMPANY' && field('organizationName', t('domains.contact.businessName'), { className: 'sm:col-span-2' })}
        {field('email', t('domains.contact.email'), { type: 'email' })}
        {field('phoneNumber', t('domains.contact.phone'), { placeholder: '+91.9876543210', type: 'tel' })}
        {field('addressLine1', t('domains.contact.address'), { className: 'sm:col-span-2' })}
        {field('addressLine2', t('domains.contact.address2'), { optional: true, className: 'sm:col-span-2' })}
        {field('city', t('domains.contact.city'))}
        {field('state', t('domains.contact.state'))}
        {field('zipCode', t('domains.contact.pin'))}
        <div>
          <label htmlFor={`${uid}-country`} className={fieldLabel}>{t('domains.contact.country')}</label>
          <input id={`${uid}-country`} className={`${fieldInput} opacity-70`} value={t('domains.contact.india')} readOnly aria-readonly />
        </div>
      </div>
    </div>
  )
}
