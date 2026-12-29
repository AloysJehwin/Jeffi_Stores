'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useDialogA11y } from '@/lib/a11y/use-dialog'
import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useAuth } from '@/contexts/AuthContext'
import CustomSelect from './CustomSelect'
import PhoneInput from '@/components/shared/PhoneInput'
import {
  CountrySelect,
  IntlAddressFields,
  formCountryFields,
  phoneLooksValid,
  useStoreCountry,
  type AddressFormData,
} from '@/components/shared/AccountAddressForm'
import { addressFormat, countryCodeFor, countryNameFor, regionFromPlace, streetLine } from '@/lib/shared/address-formats'
import { indianMobileDigits } from '@/lib/shared/phone'

declare global {
  interface Window {
    google: typeof google
    initGoogleMapsAutocomplete?: () => void
    gm_authFailure?: () => void
  }
}

// On a host outside the key's referrer list Google rejects the key and disables every input it was attached to.
let mapsAuthFailed = false
const mapsAuthFailureListeners = new Set<() => void>()

function loadGoogleMapsScript(apiKey: string, onLoad: () => void) {
  if (mapsAuthFailed) return
  window.gm_authFailure = () => {
    mapsAuthFailed = true
    mapsAuthFailureListeners.forEach(listener => listener())
  }
  if (window.google?.maps?.places) {
    onLoad()
    return
  }
  if (document.getElementById('google-maps-script')) {
    window.initGoogleMapsAutocomplete = onLoad
    return
  }
  window.initGoogleMapsAutocomplete = onLoad
  const script = document.createElement('script')
  script.id = 'google-maps-script'
  script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places&callback=initGoogleMapsAutocomplete`
  script.async = true
  script.defer = true
  document.head.appendChild(script)
}

interface Address {
  id: string
  address_type: string
  full_name: string
  address_line1: string
  address_line2?: string
  landmark?: string
  city: string
  state: string
  postal_code: string
  country: string
  country_code?: string
  phone: string
  is_default: boolean
}

interface AddressFormModalProps {
  isOpen: boolean
  onClose: () => void
  onSaved: (address: Address) => void
  editAddress?: Address | null
  /** The account has no address yet. */
  isFirst?: boolean
  portalHeader?: string
}

export default function AddressFormModal({
  isOpen,
  onClose,
  onSaved,
  editAddress,
  isFirst = false,
  portalHeader,
}: AddressFormModalProps) {
  const t = useTranslations('checkout')
  const tCommon = useTranslations('common')
  const { showToast } = useToast()
  const { user } = useAuth()
  const storeCountry = useStoreCountry()
  // A store abroad picks the number's country and keeps it as E.164; India keeps its +91 field.
  const intlPhone = storeCountry !== 'IN'
  const ta = useTranslations('account')
  const tauth = useTranslations('auth')
  const [isSaving, setIsSaving] = useState(false)
  const [pinLookupState, setPinLookupState] = useState<'idle' | 'loading' | 'found' | 'error'>('idle')
  const [localities, setLocalities] = useState<string[]>([])
  const pinDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const address1Ref = useRef<HTMLInputElement>(null)
  const autocompleteRef = useRef<google.maps.places.Autocomplete | null>(null)
  // The form's country, read by the place lookup (set up once) and kept in step below.
  const countryRef = useRef(storeCountry)
  const [mapsBlocked, setMapsBlocked] = useState(mapsAuthFailed)

  const initAutocomplete = useCallback(() => {
    if (!address1Ref.current || autocompleteRef.current || mapsAuthFailed) return
    const ac = new window.google.maps.places.Autocomplete(address1Ref.current, {
      componentRestrictions: { country: countryRef.current.toLowerCase() },
      fields: ['address_components', 'formatted_address'],
      types: ['address'],
    })
    autocompleteRef.current = ac
    ac.addListener('place_changed', () => {
      const place = ac.getPlace()
      if (!place.address_components) return
      let streetNumber = '',
        route = '',
        locality = '',
        city = '',
        state = '',
        stateCode = '',
        town = '',
        postal = ''
      for (const comp of place.address_components) {
        const type = comp.types[0]
        if (type === 'street_number') streetNumber = comp.long_name
        else if (type === 'route') route = comp.long_name
        else if (type === 'sublocality_level_1' || type === 'sublocality') locality = comp.long_name
        else if (type === 'locality') city = comp.long_name
        else if (type === 'administrative_area_level_1') {
          state = comp.long_name
          stateCode = comp.short_name
        } else if (type === 'postal_town') town = comp.long_name
        else if (type === 'postal_code') postal = comp.long_name
      }
      const placeCountry = countryRef.current
      if (placeCountry !== 'IN') {
        // Elsewhere line 2 is not a locality, the region follows the country's list and there is no PIN lookup.
        setFormData(prev => ({
          ...prev,
          address_line1: streetLine(placeCountry, streetNumber, route) || place.formatted_address || '',
          city: city || town || prev.city,
          state: regionFromPlace(addressFormat(placeCountry), stateCode, state) || prev.state,
          postal_code: postal ? postal.toUpperCase() : prev.postal_code,
        }))
        return
      }
      const line1 = [streetNumber, route].filter(Boolean).join(' ') || place.formatted_address || ''
      setFormData(prev => ({
        ...prev,
        address_line1: line1,
        address_line2: locality || prev.address_line2,
        city: city || prev.city,
        state: state || prev.state,
        postal_code: postal || prev.postal_code,
      }))
      if (postal?.length === 6) setPinLookupState('found')
    })
  }, [])

  useEffect(() => {
    if (!isOpen || mapsBlocked) return
    const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY
    if (!apiKey) return
    loadGoogleMapsScript(apiKey, initAutocomplete)
  }, [isOpen, mapsBlocked, initAutocomplete])

  useEffect(() => {
    const onAuthFailure = () => setMapsBlocked(true)
    mapsAuthFailureListeners.add(onAuthFailure)
    return () => {
      mapsAuthFailureListeners.delete(onAuthFailure)
    }
  }, [])

  const wasMapsBlocked = useRef(mapsBlocked)
  useEffect(() => {
    const justBlocked = mapsBlocked && !wasMapsBlocked.current
    wasMapsBlocked.current = mapsBlocked
    if (!justBlocked) return
    const input = address1Ref.current
    const active = document.activeElement
    if (!input || (active && active !== document.body)) return
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }, [mapsBlocked])

  useEffect(() => {
    autocompleteRef.current = null
  }, [isOpen])

  // is_default is null until the shopper ticks or unticks it: only an account's first address is its default by itself.
  const [formData, setFormData] = useState<Omit<AddressFormData, 'is_default'> & { is_default: boolean | null }>({
    address_type: 'shipping',
    full_name: '',
    address_line1: '',
    address_line2: '',
    landmark: '',
    city: '',
    state: '',
    postal_code: '',
    country: 'India',
    ...formCountryFields(storeCountry, storeCountry),
    phone: '',
    is_default: null,
  })
  const isDefault = formData.is_default ?? isFirst

  useEffect(() => {
    if (editAddress) {
      setFormData({
        address_type: editAddress.address_type,
        full_name: editAddress.full_name,
        address_line1: editAddress.address_line1,
        address_line2: editAddress.address_line2 || '',
        landmark: editAddress.landmark || '',
        city: editAddress.city,
        state: editAddress.state,
        postal_code: editAddress.postal_code,
        country: editAddress.country,
        ...formCountryFields(countryCodeFor(editAddress.country_code) ?? countryCodeFor(editAddress.country) ?? storeCountry, storeCountry, editAddress.country),
        phone: intlPhone ? editAddress.phone || '' : (editAddress.phone || '').replace(/^\+91/, ''),
        is_default: editAddress.is_default,
      })
      setPinLookupState('found')
      setLocalities([])
    } else {
      const fullName = user ? [user.firstName, user.lastName].filter(Boolean).join(' ') : ''
      const phone = user?.phone ? (intlPhone ? user.phone : user.phone.replace(/^\+91/, '')) : ''
      setFormData({
        address_type: 'shipping',
        full_name: fullName,
        address_line1: '',
        address_line2: '',
        landmark: '',
        city: '',
        state: '',
        postal_code: '',
        country: 'India',
        ...formCountryFields(storeCountry, storeCountry),
        phone,
        is_default: null,
      })
      setPinLookupState('idle')
      setLocalities([])
    }
  }, [editAddress, isOpen, user, storeCountry])

  const country = countryCodeFor(formData.country_code) ?? 'IN'
  const isIndia = country === 'IN'
  const showCountry = storeCountry !== 'IN' || !isIndia

  useEffect(() => {
    if (countryRef.current === country) return
    countryRef.current = country
    autocompleteRef.current?.setComponentRestrictions?.({ country: country.toLowerCase() })
  }, [country])

  const handleCountryChange = (code: string) => {
    if (pinDebounceRef.current) clearTimeout(pinDebounceRef.current)
    setPinLookupState('idle')
    setLocalities([])
    setFormData(prev => ({
      ...prev,
      country_code: code,
      country: countryNameFor(code),
      state: '',
      postal_code: '',
      ...(code === 'IN' || isIndia ? { city: '', address_line2: '' } : {}),
    }))
  }

  const handlePincodeChange = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 6)
    setFormData(prev => ({ ...prev, postal_code: digits, city: '', state: '', address_line2: '' }))
    setPinLookupState('idle')
    setLocalities([])

    if (pinDebounceRef.current) clearTimeout(pinDebounceRef.current)

    if (digits.length === 6) {
      setPinLookupState('loading')
      pinDebounceRef.current = setTimeout(async () => {
        try {
          const res = await fetch(`/api/pincode/${digits}`, { credentials: 'include' })
          if (res.ok) {
            const data = await res.json()
            setFormData(prev => ({ ...prev, city: data.district, state: data.state }))
            setLocalities(data.postOffices || [])
            setPinLookupState('found')
          } else {
            setPinLookupState('error')
          }
        } catch {
          setPinLookupState('error')
        }
      }, 400)
    }
  }

  const panelRef = useRef<HTMLDivElement>(null)
  useDialogA11y(isOpen, panelRef, onClose)

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!phoneLooksValid(formData.phone, storeCountry)) {
      showToast(intlPhone ? ta('addressFormat.phoneInvalid') : t('address.invalidPhone'), 'error')
      return
    }
    setIsSaving(true)
    try {
      const url = editAddress ? `/api/user/addresses/${editAddress.id}` : '/api/user/addresses'
      const method = editAddress ? 'PATCH' : 'POST'

      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...(portalHeader ? { 'X-Auth-Portal': portalHeader } : {}) },
        credentials: 'include',
        body: JSON.stringify({ ...formData, is_default: isDefault }),
      })

      if (response.ok) {
        const data = await response.json()
        showToast(editAddress ? t('address.updated') : t('address.saved'), 'success')
        onSaved(data.address)
      } else {
        const data = await response.json()
        showToast(data.error || t('address.saveFailed'), 'error')
      }
    } catch {
      showToast(t('address.saveFailed'), 'error')
    } finally {
      setIsSaving(false)
    }
  }

  const pinLookupDone = pinLookupState === 'found'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm bg-black/30 animate-fade-in">
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="modal_address_title" className="ui-raised bg-surface-elevated rounded-lg shadow-xl max-w-lg w-full max-h-[90dvh] overflow-y-auto overscroll-contain animate-fade-in">
        <div className="p-4 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 id="modal_address_title" className="ui-heading text-lg font-bold text-foreground">
              {editAddress ? t('address.editTitle') : t('address.addTitle')}
            </h3>
            <button type="button" onClick={onClose} aria-label={tCommon('actions.close')} className="relative hit-44 p-1 min-w-[24px] min-h-[24px] text-foreground-muted hover:text-foreground transition-colors">
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <CustomSelect
                id="modal_address_type"
                label={t('address.type')}
                value={formData.address_type}
                onChange={val => setFormData({ ...formData, address_type: val })}
                required
                options={[
                  { value: 'shipping', label: t('address.types.shipping') },
                  { value: 'billing', label: t('address.types.billing') },
                  { value: 'both', label: t('address.types.both') },
                ]}
              />
              <div>
                <label htmlFor="modal_full_name" className="block text-sm font-medium text-foreground-secondary mb-2">
                  {t('address.fullName')}
                </label>
                <input
                  id="modal_full_name"
                  type="text"
                  autoComplete="name"
                  value={formData.full_name}
                  onChange={e => setFormData({ ...formData, full_name: e.target.value })}
                  className="ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="modal_phone" className="block text-sm font-medium text-foreground-secondary mb-2">
                {t('address.phone')}
              </label>
              {intlPhone ? (
                <PhoneInput
                  id="modal_phone"
                  value={formData.phone}
                  onChange={phone => setFormData({ ...formData, phone })}
                  defaultCountry={country}
                  required
                  countryLabel={tauth('phone.countryCode')}
                  describedBy={formData.phone && !phoneLooksValid(formData.phone, storeCountry) ? 'modal_phone_error' : undefined}
                  inputClassName="min-w-0 flex-1 px-4 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
                />
              ) : (
              <div className="flex">
                <span className="ui-addon inline-flex items-center px-4 py-2 max-md:py-0 border border-e-0 border-border-secondary rounded-s-lg bg-surface text-foreground-secondary text-sm font-medium">
                  +91
                </span>
                <input
                  id="modal_phone"
                  type="tel"
                  autoComplete="tel-national"
                  aria-invalid={!!formData.phone && formData.phone.length !== 10}
                  aria-describedby={formData.phone && formData.phone.length !== 10 ? 'modal_phone_error' : undefined}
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
                <p id="modal_phone_error" role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{intlPhone ? ta('addressFormat.phoneInvalid') : t('address.invalidPhone')}</p>
              )}
            </div>

            {showCountry && <CountrySelect id="modal_country" value={country} onChange={handleCountryChange} />}

            <div>
              <label htmlFor="modal_address_line1" className="block text-sm font-medium text-foreground-secondary mb-2">
                {t('address.line1')}
              </label>
              <input
                key={mapsBlocked ? 'address-line1-plain' : 'address-line1'}
                id="modal_address_line1"
                ref={address1Ref}
                type="text"
                value={formData.address_line1}
                onChange={e => setFormData({ ...formData, address_line1: e.target.value })}
                onInvalid={e => (e.target as HTMLInputElement).setCustomValidity('')}
                onInput={e => (e.target as HTMLInputElement).setCustomValidity('')}
                className="ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
                placeholder={t('address.line1Placeholder')}
                autoComplete={mapsBlocked ? 'address-line1' : 'off'}
                required
              />
            </div>

            {isIndia && (<>
            <div>
              <label htmlFor="modal_postal_code" className="block text-sm font-medium text-foreground-secondary mb-2">
                {t('address.pincode')}
              </label>
              <div className="relative">
                <input
                  id="modal_postal_code"
                  type="text"
                  autoComplete="postal-code"
                  aria-invalid={pinLookupState === 'error'}
                  aria-describedby={pinLookupState === 'error' ? 'modal_pincode_error' : undefined}
                  inputMode="numeric"
                  maxLength={6}
                  value={formData.postal_code}
                  onChange={e => handlePincodeChange(e.target.value)}
                  className="ui-input w-full px-4 py-2 max-md:h-control pe-10 border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
                  placeholder={t('address.pincodePlaceholder')}
                  required
                />
                <div className="absolute end-3 top-1/2 -translate-y-1/2">
                  {pinLookupState === 'loading' && (
                    <div role="status" aria-label={tCommon('status.loading')} className="animate-spin w-4 h-4 border-2 border-accent-500 border-t-transparent rounded-full" />
                  )}
                  {pinLookupState === 'found' && (
                    <svg className="w-4 h-4 text-green-600" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                      <path
                        fillRule="evenodd"
                        d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                        clipRule="evenodd"
                      />
                    </svg>
                  )}
                  {pinLookupState === 'error' && (
                    <svg className="w-4 h-4 text-red-600 dark:text-red-400" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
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
                <p id="modal_pincode_error" role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{t('address.pincodeNotFound')}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="modal_city" className="block text-sm font-medium text-foreground-secondary mb-2">
                  {t('address.city')}
                </label>
                <input
                  id="modal_city"
                  type="text"
                  autoComplete="address-level2"
                  value={formData.city}
                  readOnly={pinLookupDone}
                  onChange={e => !pinLookupDone && setFormData({ ...formData, city: e.target.value })}
                  className={`ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 ${
                    pinLookupDone ? 'bg-surface-secondary cursor-not-allowed' : 'bg-surface'
                  }`}
                  placeholder={t('address.autoFilled')}
                  required
                />
              </div>
              <div>
                <label htmlFor="modal_state" className="block text-sm font-medium text-foreground-secondary mb-2">
                  {t('address.state')}
                </label>
                <input
                  id="modal_state"
                  type="text"
                  autoComplete="address-level1"
                  value={formData.state}
                  readOnly={pinLookupDone}
                  onChange={e => !pinLookupDone && setFormData({ ...formData, state: e.target.value })}
                  className={`ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 ${
                    pinLookupDone ? 'bg-surface-secondary cursor-not-allowed' : 'bg-surface'
                  }`}
                  placeholder={t('address.autoFilled')}
                  required
                />
              </div>
            </div>

            <div>
              {localities.length > 0 ? (
                <CustomSelect
                  id="modal_address_line2"
                  label={t('address.locality')}
                  value={formData.address_line2}
                  onChange={val => setFormData({ ...formData, address_line2: val })}
                  placeholder={t('address.selectLocality')}
                  options={localities.map(loc => ({ value: loc, label: loc }))}
                />
              ) : (
                <div>
                  <label
                    htmlFor="modal_address_line2"
                    className="block text-sm font-medium text-foreground-secondary mb-2"
                  >
                    {t('address.locality')}
                  </label>
                  <input
                    id="modal_address_line2"
                    type="text"
                    autoComplete="address-line2"
                    value={formData.address_line2}
                    onChange={e => setFormData({ ...formData, address_line2: e.target.value })}
                    className="ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
                    placeholder={t('address.localityPlaceholder')}
                  />
                </div>
              )}
            </div>

            <div>
              <label htmlFor="modal_landmark" className="block text-sm font-medium text-foreground-secondary mb-2">
                {t('address.landmark')}
              </label>
              <input
                id="modal_landmark"
                type="text"
                value={formData.landmark}
                onChange={e => setFormData({ ...formData, landmark: e.target.value })}
                className="ui-input w-full px-4 py-2 max-md:h-control border border-border-secondary rounded-lg bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
                placeholder={t('address.landmarkPlaceholder')}
              />
            </div>
            </>)}

            {!isIndia && (
              <IntlAddressFields
                idPrefix="modal_"
                format={addressFormat(country)}
                value={formData}
                onChange={patch => setFormData(prev => ({ ...prev, ...patch }))}
              />
            )}

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="modal_is_default"
                checked={isDefault}
                onChange={e => setFormData({ ...formData, is_default: e.target.checked })}
                className="w-4 h-4 shrink-0 text-accent-600 border-border-secondary rounded focus:ring-accent-500"
              />
              <label htmlFor="modal_is_default" className="max-sm:flex-1 max-sm:py-3 text-sm text-foreground-secondary">
                {t('address.setDefault')}
              </label>
            </div>

            <div className="flex gap-3 justify-end pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="ui-btn max-sm:flex-1 min-h-control md:min-h-0 px-5 py-2 max-md:py-1.5 bg-surface-secondary hover:bg-border-default text-foreground-secondary rounded-lg font-medium transition-colors"
              >
                {tCommon('actions.cancel')}
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="ui-btn max-sm:flex-1 min-h-control md:min-h-0 px-5 py-2 max-md:py-1.5 bg-accent-500 hover:bg-accent-600 text-white rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
              >
                {isSaving ? (
                  <>
                    <div className="animate-spin w-4 h-4 border-2 border-current border-t-transparent rounded-full me-2"></div>
                    {tCommon('status.saving')}
                  </>
                ) : editAddress ? (
                  t('address.update')
                ) : (
                  t('address.save')
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
