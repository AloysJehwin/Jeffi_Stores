'use client'

import { useLocale, useTranslations } from 'next-intl'
import { countryInfo, ltrText } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { addressFormat, regionOf } from '@/lib/shared/address-formats'
import { samplePhone } from '@/lib/shared/phone'
import { postcodeIssue, type IntlAddress } from '@controller/lib/kyb/intl'
import { errorCls, fieldInput, fieldLabel } from './ui'
import { addressText, postcodeText, regionLabel, regionWord } from './kyb-intl'

// The wizard's fields outside India: an address in its country's format (lib/shared/address-formats.ts) and a phone
// number with its country code.

const hintCls = 'mt-1 text-xs text-foreground-muted'
const optionalCls = 'font-normal text-foreground-muted'

const AUTOCOMPLETE: Record<string, string> = {
  line1: 'address-line1',
  line2: 'address-line2',
  city: 'address-level2',
  region: 'address-level1',
  postcode: 'postal-code',
}

export function IntlAddressFields({ id, country, value, onChange }: { id: string; country: string; value: IntlAddress; onChange: (next: IntlAddress) => void }) {
  const t = useTranslations('controller.ecom')
  const f = addressFormat(country)
  const set = (patch: Partial<IntlAddress>) => onChange({ ...value, ...patch })
  const optional = (field: string) => (f.required.includes(field) ? null : <span className={optionalCls}>{t('onboard.field.optional')}</span>)
  const region = regionLabel(f, t)

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {f.fields.map(field => {
        const fid = `${id}-${field}`
        if (field === 'region')
          return (
            <div key={field}>
              <label htmlFor={fid} className={fieldLabel}>
                {region} {optional(field)}
              </label>
              {f.regions?.length ? (
                <AdminSelect
                  id={fid}
                  value={value.region}
                  onChange={v => set({ region: v })}
                  placeholder={t('onboard.intl.address.regionPick', { region: regionWord(f, t) })}
                  options={f.regions.map(r => ({ value: r.code, label: r.name }))}
                />
              ) : (
                <input id={fid} className={fieldInput} maxLength={64} autoComplete={AUTOCOMPLETE.region} value={value.region} onChange={e => set({ region: e.target.value })} />
              )}
            </div>
          )
        if (field === 'postcode')
          return (
            <div key={field}>
              <label htmlFor={fid} className={fieldLabel}>
                {t('onboard.intl.address.postcode')} {optional(field)}
              </label>
              <input
                id={fid}
                className={fieldInput}
                maxLength={10}
                autoCapitalize="characters"
                autoComplete={AUTOCOMPLETE.postcode}
                placeholder={f.postcode?.example}
                value={value.postcode}
                onChange={e => set({ postcode: e.target.value })}
              />
              {f.postcode?.example && <p className={hintCls}>{t('onboard.intl.address.postcodeHint', { example: f.postcode.example })}</p>}
            </div>
          )
        // i18n-keys: controller.ecom.onboard.intl.address.*
        return (
          <div key={field} className={field === 'city' ? undefined : 'sm:col-span-2'}>
            <label htmlFor={fid} className={fieldLabel}>
              {t(`onboard.intl.address.${field}`)} {optional(field)}
            </label>
            <input
              id={fid}
              className={fieldInput}
              maxLength={field === 'city' ? 100 : 200}
              autoComplete={AUTOCOMPLETE[field]}
              value={(value[field] as string | undefined) ?? ''}
              onChange={e => set({ [field]: e.target.value })}
            />
          </div>
        )
      })}
    </div>
  )
}

/** Under a phone field: write the country code too, with a number of that country as the example. */
export function PhoneHint({ country }: { country: string }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  return <>{t('onboard.intl.phoneHint', { example: ltrText(samplePhone(country), locale) })}</>
}

type Place = { city: string; state: string; pincode: string }

/**
 * The Store step's city, region and postcode as the country writes them: its word for the region, its list where it
 * has one (the value a code, as in IntlAddressFields), its word for the postcode. No region is guessed from a postcode.
 */
export function IntlPlaceFields({ id, country, value, onChange }: { id: string; country: string; value: Place; onChange: (patch: Partial<Place>) => void }) {
  const t = useTranslations('controller.ecom')
  const f = addressFormat(country)
  const postcode = value.pincode.trim() ? postcodeIssue(country, value.pincode) : null
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <div>
        <label htmlFor={`${id}-city`} className={fieldLabel}>
          {t('onboard.field.city')}
        </label>
        <input id={`${id}-city`} className={fieldInput} maxLength={80} autoComplete={AUTOCOMPLETE.city} value={value.city} onChange={e => onChange({ city: e.target.value })} />
      </div>
      {f.fields.includes('region') && (
        <div>
          <label htmlFor={`${id}-state`} className={fieldLabel}>
            {regionLabel(f, t)}
          </label>
          {f.regions?.length ? (
            <AdminSelect
              id={`${id}-state`}
              value={regionOf(f, value.state)?.code ?? value.state}
              onChange={v => onChange({ state: v })}
              placeholder={t('onboard.intl.address.regionPick', { region: regionWord(f, t) })}
              options={f.regions.map(r => ({ value: r.code, label: r.name }))}
            />
          ) : (
            <input id={`${id}-state`} className={fieldInput} maxLength={64} autoComplete={AUTOCOMPLETE.region} value={value.state} onChange={e => onChange({ state: e.target.value })} />
          )}
        </div>
      )}
      {f.fields.includes('postcode') && (
        <div>
          <label htmlFor={`${id}-pin`} className={fieldLabel}>
            {postcodeText(country, t)}
          </label>
          <input
            id={`${id}-pin`}
            className={fieldInput}
            maxLength={10}
            autoCapitalize="characters"
            autoComplete={AUTOCOMPLETE.postcode}
            placeholder={f.postcode?.example}
            value={value.pincode}
            onChange={e => onChange({ pincode: e.target.value })}
          />
          {postcode && <p className={`mt-1 text-xs break-words ${errorCls}`}>{addressText(country, postcode, t)}</p>}
        </div>
      )}
    </div>
  )
}

/** "+", then digits only: what lib/kyb/intl.ts isE164 and the server read. */
const e164Chars = (v: string) => {
  const digits = v.replace(/\D/g, '').slice(0, 15)
  return v.trim() ? `+${digits}` : ''
}

/** A phone number with its country code, started from the store's country's code. */
export function IntlPhoneInput({ id, country, value, onChange }: { id: string; country: string; value: string; onChange: (v: string) => void }) {
  const code = countryInfo(country)?.callingCode ?? ''
  return (
    <input
      id={id}
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      className={fieldInput}
      placeholder={code ? `+${code}` : '+'}
      value={value}
      onFocus={() => {
        if (!value && code) onChange(`+${code}`)
      }}
      onChange={e => onChange(e164Chars(e.target.value))}
    />
  )
}
