'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import CustomSelect from '@/components/visitor/CustomSelect'
import PhoneInput from '@/components/shared/PhoneInput'
import Select, { SEARCH_FROM } from '@/components/ui/Select'
import { useLocale, useTranslations } from 'next-intl'
import { COUNTRIES, countryWords } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { indianMobileDigits } from '@/lib/shared/phone'
import {
  addressFormat,
  countryCodeFor,
  countryNameFor,
  postcodeLabel,
  postcodeMatches,
  regionOf,
  type AddressField,
  type AddressFormat,
} from '@/lib/shared/address-formats'

export interface AddressFormData {
  address_type: string
  full_name: string
  address_line1: string
  address_line2: string
  landmark: string
  city: string
  state: string
  postal_code: string
  country: string
  /** ISO code. Left out for India in an Indian store, so those requests stay as they were. */
  country_code?: string
  phone: string
  is_default: boolean
}

/** The store's country from its region settings; IN until a store has one. */
export function useStoreCountry(): string {
  return countryCodeFor(useStoreConfig().region?.country) ?? 'IN'
}

/** The form's own phone check; the server's storedPhone() decides. India: today's 10 digits. Elsewhere 6 to 15 digits
 * (E.164's most), written nationally or with a calling code. */
export function phoneLooksValid(phone: string, storeCountry: string): boolean {
  if (storeCountry === 'IN') return phone.length === 10
  const digits = phone.replace(/\D/g, '').length
  return digits >= 6 && digits <= 15
}

/** Country fields for form data; none for India in an Indian store. */
export function formCountryFields(code: string, storeCountry: string, currentName?: string | null): Partial<Pick<AddressFormData, 'country' | 'country_code'>> {
  return code === 'IN' && storeCountry === 'IN' ? {} : { country_code: code, country: countryNameFor(code, currentName) }
}

const fieldClass =
  'w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500'
const selectClass = `ui-input flex items-center justify-between text-start ${fieldClass}`
const labelClass = 'block text-sm font-medium text-foreground-secondary mb-2'

/** Every country, named in the page's language; the search takes its English name and code too. */
export function CountrySelect({ id, value, onChange }: { id: string; value: string; onChange: (code: string) => void }) {
  const ta = useTranslations('account')
  const locale = useLocale()
  const options = useMemo(() => {
    let names: Intl.DisplayNames | null = null
    try {
      names = new Intl.DisplayNames([locale], { type: 'region' })
    } catch {
      names = null
    }
    return Object.values(COUNTRIES)
      .map(c => ({ value: c.code, label: names?.of(c.code) ?? c.english, search: countryWords(c.code) }))
      .sort((a, b) => a.label.localeCompare(b.label, locale))
  }, [locale])
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {ta('addressFormat.required', { label: ta('addressFormat.country') })}
      </label>
      <Select
        id={id}
        className="w-full"
        triggerClassName={selectClass}
        value={value}
        // The same country again leaves the state and the postcode as they are.
        onChange={code => code !== value && onChange(code)}
        options={options}
        searchable
        required
        autoComplete="country"
        fromAutofill={countryCodeFor}
      />
    </div>
  )
}

type IntlAddressValue = Pick<AddressFormData, 'address_line2' | 'city' | 'state' | 'postal_code'>

/** The fields after line 1 for a country other than India, in the order its format lists them. */
export function IntlAddressFields({
  idPrefix = '',
  format,
  value,
  onChange,
}: {
  idPrefix?: string
  format: AddressFormat
  value: IntlAddressValue
  onChange: (patch: Partial<IntlAddressValue>) => void
}) {
  const ta = useTranslations('account')
  const postcodeRef = useRef<HTMLInputElement>(null)
  const [postcodeTouched, setPostcodeTouched] = useState(false)
  const example = format.postcode?.example ?? ''
  const postcodeBad = value.postal_code.trim() !== '' && !postcodeMatches(format, value.postal_code)
  const postcodeError = example ? ta('addressFormat.postcodeInvalidExample', { example }) : ta('addressFormat.postcodeInvalid')
  const showPostcodeError = postcodeTouched && postcodeBad

  // The browser then refuses to submit a postcode the country would not take.
  useEffect(() => {
    postcodeRef.current?.setCustomValidity(postcodeBad ? postcodeError : '')
  }, [postcodeBad, postcodeError])

  const needs = (field: AddressField) => format.required.includes(field)
  const label = (text: string, field: AddressField) =>
    needs(field) ? ta('addressFormat.required', { label: text }) : ta('addressFormat.optional', { label: text })
  // i18n-keys: account.addressFormat.region.*
  const regionText = ta(`addressFormat.region.${format.regionLabel}`)
  // i18n-keys: account.addressFormat.postcode.*
  const postcodeText = ta(`addressFormat.postcode.${postcodeLabel(format.country)}`)

  return (
    <>
      {format.fields.map(field => {
        if (field === 'line2') {
          return (
            <div key={field}>
              <label htmlFor={`${idPrefix}address_line2`} className={labelClass}>
                {label(ta('addressFormat.line2'), field)}
              </label>
              <input
                id={`${idPrefix}address_line2`}
                type="text"
                autoComplete="address-line2"
                value={value.address_line2}
                onChange={e => onChange({ address_line2: e.target.value })}
                className={`ui-input ${fieldClass}`}
                required={needs(field)}
              />
            </div>
          )
        }
        if (field === 'city') {
          return (
            <div key={field}>
              <label htmlFor={`${idPrefix}city`} className={labelClass}>
                {label(ta('addressFormat.city'), field)}
              </label>
              <input
                id={`${idPrefix}city`}
                type="text"
                autoComplete="address-level2"
                value={value.city}
                onChange={e => onChange({ city: e.target.value })}
                className={`ui-input ${fieldClass}`}
                required={needs(field)}
              />
            </div>
          )
        }
        if (field === 'region') {
          return (
            <div key={field}>
              <label htmlFor={`${idPrefix}state`} className={labelClass}>
                {label(regionText, field)}
              </label>
              {format.regions ? (
                <Select
                  id={`${idPrefix}state`}
                  className="w-full"
                  triggerClassName={selectClass}
                  value={regionOf(format, value.state)?.name ?? ''}
                  onChange={state => onChange({ state })}
                  options={[{ value: '', label: ta('addressFormat.choose') }, ...format.regions.map(r => ({ value: r.name, label: r.name, search: r.code }))]}
                  searchable={format.regions.length >= SEARCH_FROM}
                  required={needs(field)}
                  autoComplete="address-level1"
                  fromAutofill={text => regionOf(format, text)?.name}
                />
              ) : (
                <input
                  id={`${idPrefix}state`}
                  type="text"
                  autoComplete="address-level1"
                  value={value.state}
                  onChange={e => onChange({ state: e.target.value })}
                  className={`ui-input ${fieldClass}`}
                  required={needs(field)}
                />
              )}
            </div>
          )
        }
        if (field === 'postcode') {
          return (
            <div key={field}>
              <label htmlFor={`${idPrefix}postal_code`} className={labelClass}>
                {label(postcodeText, field)}
              </label>
              <input
                ref={postcodeRef}
                id={`${idPrefix}postal_code`}
                type="text"
                autoComplete="postal-code"
                inputMode={example && /^[\d -]+$/.test(example) ? 'numeric' : 'text'}
                maxLength={10}
                value={value.postal_code}
                onChange={e => onChange({ postal_code: e.target.value.toUpperCase() })}
                onBlur={() => setPostcodeTouched(true)}
                aria-invalid={showPostcodeError}
                aria-describedby={showPostcodeError ? `${idPrefix}postal_code_error` : undefined}
                placeholder={example ? ta('addressFormat.example', { example }) : undefined}
                className={`ui-input ${fieldClass}`}
                required={needs(field)}
              />
              {showPostcodeError && (
                <p id={`${idPrefix}postal_code_error`} role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">
                  {postcodeError}
                </p>
              )}
            </div>
          )
        }
        return null
      })}
    </>
  )
}

interface AccountAddressFormProps {
  formData: AddressFormData
  setFormData: (data: AddressFormData) => void
  editing: boolean
  isSaving: boolean
  pinLookupState: 'idle' | 'loading' | 'found' | 'error'
  localities: string[]
  onPincodeChange: (value: string) => void
  onSubmit: (e: React.FormEvent) => void
  onCancel: () => void
}

export default function AccountAddressForm({
  formData,
  setFormData,
  editing,
  isSaving,
  pinLookupState,
  localities,
  onPincodeChange,
  onSubmit,
  onCancel,
}: AccountAddressFormProps) {
  const t = useTranslations('ui.address')
  const tc = useTranslations('common')
  const ta = useTranslations('account')
  const tauth = useTranslations('auth')
  const pinLookupDone = pinLookupState === 'found'
  // New addresses start in the store's country; an edited one keeps its own.
  const storeCountry = useStoreCountry()
  const country = countryCodeFor(formData.country_code) ?? (editing ? countryCodeFor(formData.country) : null) ?? storeCountry
  const isIndia = country === 'IN'
  const showCountry = storeCountry !== 'IN' || !isIndia
  // A store abroad picks the number's country and keeps it as E.164; India keeps its +91 field.
  const intlPhone = storeCountry !== 'IN'
  const format = addressFormat(country)

  // Outside India-in-an-Indian-store the form data carries the code, so the API checks that country's rules.
  useEffect(() => {
    if (!showCountry) return
    const fields = formCountryFields(country, storeCountry, formData.country)
    if (formData.country_code === fields.country_code && formData.country === fields.country) return
    setFormData({ ...formData, ...fields })
  }, [showCountry, country, storeCountry, formData, setFormData])

  const changeCountry = (code: string) => {
    onPincodeChange('') // resets the PIN lookup; the update below is applied after it
    setFormData({
      ...formData,
      country_code: code,
      country: countryNameFor(code),
      state: '',
      postal_code: '',
      ...(code === 'IN' || isIndia ? { city: '', address_line2: '' } : {}),
    })
  }

  return (
    <div className="ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6 mb-6">
      <h2 className="ui-heading text-xl font-bold text-foreground mb-6">{editing ? t('form.editTitle') : t('form.addTitle')}</h2>
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <CustomSelect
            id="address_type"
            label={t('form.type')}
            value={formData.address_type}
            onChange={val => setFormData({ ...formData, address_type: val })}
            required
            options={[
              { value: 'shipping', label: t('typeOption.shipping') },
              { value: 'billing', label: t('typeOption.billing') },
              { value: 'both', label: t('typeOption.both') },
            ]}
          />
          <div>
            <label htmlFor="full_name" className="block text-sm font-medium text-foreground-secondary mb-2">
              {t('form.fullName')}
            </label>
            <input
              autoComplete="name"
              id="full_name"
              type="text"
              value={formData.full_name}
              onChange={e => setFormData({ ...formData, full_name: e.target.value })}
              className="ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
              required
            />
          </div>
        </div>

        <div>
          <label htmlFor="phone" className="block text-sm font-medium text-foreground-secondary mb-2">
            {t('form.phone')}
          </label>
          {intlPhone ? (
            <PhoneInput
              id="phone"
              value={formData.phone}
              onChange={phone => setFormData({ ...formData, phone })}
              defaultCountry={country}
              required
              countryLabel={tauth('phone.countryCode')}
              inputClassName="min-w-0 flex-1 px-4 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
            />
          ) : (
            <div className="flex">
              <span className="ui-addon inline-flex items-center px-4 py-2 max-md:py-0 border border-e-0 border-border-secondary rounded-s-lg bg-surface text-foreground-secondary text-sm font-medium">
                +91
              </span>
              <input
                autoComplete="tel-national"
                id="phone"
                type="tel"
                inputMode="numeric"
                value={formData.phone}
                onChange={e => setFormData({ ...formData, phone: indianMobileDigits(e.target.value) })}
                className="ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-e-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
                placeholder="00000 00000"
                required
              />
            </div>
          )}
          {formData.phone && formData.phone.length > 0 && !phoneLooksValid(formData.phone, storeCountry) && (
            <p className="mt-1 text-xs text-red-500">{intlPhone ? ta('addressFormat.phoneInvalid') : t('phoneInvalid')}</p>
          )}
        </div>

        {showCountry && <CountrySelect id="country" value={country} onChange={changeCountry} />}

        <div>
          <label htmlFor="address_line1" className="block text-sm font-medium text-foreground-secondary mb-2">
            {t('form.line1')}
          </label>
          <input
            autoComplete="address-line1"
            id="address_line1"
            type="text"
            value={formData.address_line1}
            onChange={e => setFormData({ ...formData, address_line1: e.target.value })}
            className="ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
            placeholder={isIndia ? t('form.line1Placeholder') : ta('addressFormat.line1Placeholder')}
            required
          />
        </div>

        {isIndia && (<>
        <div>
          <label htmlFor="postal_code" className="block text-sm font-medium text-foreground-secondary mb-2">
            {t('form.pin')}
          </label>
          <div className="relative">
            <input
              autoComplete="postal-code"
              id="postal_code"
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={formData.postal_code}
              onChange={e => onPincodeChange(e.target.value)}
              className="ui-input w-full px-4 py-2 max-md:h-control pe-10 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
              placeholder={t('form.pinPlaceholder')}
              required
            />
            <div className="absolute end-3 top-1/2 -translate-y-1/2">
              {pinLookupState === 'loading' && (
                <div className="animate-spin w-4 h-4 border-2 border-accent-500 border-t-transparent rounded-full" />
              )}
              {pinLookupState === 'found' && (
                <svg className="w-4 h-4 text-green-500" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fillRule="evenodd"
                    d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                    clipRule="evenodd"
                  />
                </svg>
              )}
              {pinLookupState === 'error' && (
                <svg className="w-4 h-4 text-red-500" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fillRule="evenodd"
                    d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                    clipRule="evenodd"
                  />
                </svg>
              )}
            </div>
          </div>
          {pinLookupState === 'error' && (
            <p className="mt-1 text-xs text-red-500">{t('form.pinNotFound')}</p>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="city" className="block text-sm font-medium text-foreground-secondary mb-2">
              {t('form.city')}
            </label>
            <input
              autoComplete="address-level2"
              id="city"
              type="text"
              value={formData.city}
              readOnly={pinLookupDone}
              onChange={e => !pinLookupDone && setFormData({ ...formData, city: e.target.value })}
              className={`ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 ${
                pinLookupDone ? 'bg-surface-secondary cursor-not-allowed' : 'bg-surface'
              }`}
              placeholder={t('form.autoFilled')}
              required
            />
          </div>
          <div>
            <label htmlFor="state" className="block text-sm font-medium text-foreground-secondary mb-2">
              {t('form.state')}
            </label>
            <input
              autoComplete="address-level1"
              id="state"
              type="text"
              value={formData.state}
              readOnly={pinLookupDone}
              onChange={e => !pinLookupDone && setFormData({ ...formData, state: e.target.value })}
              className={`ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 ${
                pinLookupDone ? 'bg-surface-secondary cursor-not-allowed' : 'bg-surface'
              }`}
              placeholder={t('form.autoFilled')}
              required
            />
          </div>
        </div>

        {localities.length > 0 ? (
          <CustomSelect
            id="address_line2"
            label={t('form.locality')}
            value={formData.address_line2}
            onChange={val => setFormData({ ...formData, address_line2: val })}
            placeholder={t('form.selectLocality')}
            options={localities.map(loc => ({ value: loc, label: loc }))}
          />
        ) : (
          <div>
            <label htmlFor="address_line2" className="block text-sm font-medium text-foreground-secondary mb-2">
              {t('form.locality')}
            </label>
            <input
              autoComplete="address-line2"
              id="address_line2"
              type="text"
              value={formData.address_line2}
              onChange={e => setFormData({ ...formData, address_line2: e.target.value })}
              className="ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
              placeholder={t('form.localityPlaceholder')}
            />
          </div>
        )}

        <div>
          <label htmlFor="landmark" className="block text-sm font-medium text-foreground-secondary mb-2">
            {t('form.landmark')}
          </label>
          <input
            id="landmark"
            type="text"
            value={formData.landmark}
            onChange={e => setFormData({ ...formData, landmark: e.target.value })}
            className="ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
            placeholder={t('form.landmarkPlaceholder')}
          />
        </div>
        </>)}

        {!isIndia && <IntlAddressFields format={format} value={formData} onChange={patch => setFormData({ ...formData, ...patch })} />}

        <div className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            id="is_default"
            checked={formData.is_default}
            onChange={e => setFormData({ ...formData, is_default: e.target.checked })}
            className="w-4 h-4 text-accent-600 border-border-secondary rounded focus:ring-accent-500"
          />
          <label htmlFor="is_default" className="text-sm text-foreground-secondary">
            {t('form.setDefault')}
          </label>
        </div>

        <div className="flex flex-wrap gap-3 sm:gap-4">
          <button
            type="submit"
            disabled={isSaving}
            className="ui-btn flex-1 sm:flex-none justify-center px-6 py-3 max-md:min-h-control max-md:py-1.5 bg-accent-600 text-white rounded-lg hover:bg-accent-700 transition-colors font-semibold disabled:bg-accent-300 disabled:cursor-not-allowed flex items-center"
          >
            {isSaving ? (
              <>
                <div className="animate-spin w-4 h-4 border-2 border-current border-t-transparent rounded-full me-2"></div>
                {tc('status.saving')}
              </>
            ) : editing ? (
              t('form.update')
            ) : (
              t('form.save')
            )}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="ui-btn flex-1 sm:flex-none px-6 py-3 max-md:min-h-control max-md:py-1.5 bg-surface-secondary text-foreground-secondary rounded-lg hover:bg-border-default transition-colors font-semibold disabled:opacity-50"
          >
            {tc('actions.cancel')}
          </button>
        </div>
      </form>
    </div>
  )
}
