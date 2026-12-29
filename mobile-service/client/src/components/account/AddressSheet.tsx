import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { View } from 'react-native'
import { CircleCheck, CircleX } from 'lucide-react-native'
import { useTranslations } from 'use-intl'
import { createAddress, lookupPincode } from '../../api/addresses'
import type { Address } from '../../types'
import { showToast } from '../../stores/toastStore'
import { Button, Checkbox, CountryField, ModalSheet, PhoneField, SelectField, Spinner, TextField } from '../../ui'
import { status } from '../../theme'
import { INDIA_REGION } from '@jeffi/i18n'
import {
  addressFormat, countryCodeFor, countryNameFor, postcodeLabel, postcodeMatches, regionOf, type AddressField, type AddressFormat,
} from '../../../../../infra/shared/store-core/src/lib/shared/address-formats'
import { phoneLooksValid } from '../../lib/phone'
import { useStoreRegion } from '../../stores/regionStore'

// The account address form (store-core components/shared/AccountAddressForm.tsx) as a sheet, plus the PIN lookup the
// pages share. An Indian address keeps the PIN form; any other country gets its own fields from the shared table.

export const emptyAddressForm = {
  address_type: 'shipping',
  full_name: '',
  address_line1: '',
  address_line2: '',
  landmark: '',
  city: '',
  state: '',
  postal_code: '',
  country: 'India',
  phone: '',
  is_default: false,
}
export type AddressFormData = typeof emptyAddressForm & { country_code?: string }
export type PinState = 'idle' | 'loading' | 'found' | 'error'

// i18n-keys: mobile.addresses.types.*
const TYPES = ['shipping', 'billing', 'both']
const INDIA = INDIA_REGION.country

/** The address's country: its code, else an edited address's country name, else the store's. */
function addressCountry(d: AddressFormData, editing: boolean, storeCountry: string): string {
  return countryCodeFor(d.country_code) ?? (editing ? countryCodeFor(d.country) : null) ?? storeCountry
}

/** The fields a country other than India fills in; the address form's names, so its data passes as it is. */
export interface IntlAddressValue {
  address_line1: string
  address_line2: string
  city: string
  state: string
  postal_code: string
}

/** A country other than India: every field its format requires, and a postcode of its shape. */
export function intlAddressReady(d: IntlAddressValue, country: string): boolean {
  const format = addressFormat(country)
  const value: Record<AddressField, string> = { line1: d.address_line1, line2: d.address_line2, city: d.city, region: d.state, postcode: d.postal_code }
  return format.required.every(f => !!value[f as AddressField]?.trim()) && (!d.postal_code.trim() || postcodeMatches(format, d.postal_code))
}

/** The phone rule follows the store: 10 digits in India, any number its country takes elsewhere. */
export const addressPhoneOk = (phone: string, storeCountry: string) => phoneLooksValid(phone, storeCountry)

export default function AddressSheet({
  open,
  formData,
  setFormData,
  editing,
  isSaving,
  pinLookupState,
  localities,
  onPincodeChange,
  onSubmit,
  onCancel,
}: {
  open: boolean
  formData: AddressFormData
  setFormData: (d: AddressFormData) => void
  editing: boolean
  isSaving: boolean
  pinLookupState: PinState
  localities: string[]
  onPincodeChange: (v: string) => void
  onSubmit: () => void
  onCancel: () => void
}) {
  const tr = useTranslations('mobile.addresses')
  const shared = useTranslations('mobile.accountShared')
  const common = useTranslations('common')
  const locked = pinLookupState === 'found'
  const set = (patch: Partial<AddressFormData>) => setFormData({ ...formData, ...patch })
  const storeCountry = useStoreRegion().country
  const country = addressCountry(formData, editing, storeCountry)
  const isIndia = country === INDIA
  const showCountry = storeCountry !== INDIA || !isIndia
  const format = addressFormat(country)
  // Outside India in an Indian store the data carries the code, so the API checks that country's rules.
  useEffect(() => {
    if (!showCountry) return
    const name = countryNameFor(country, formData.country)
    if (formData.country_code === country && formData.country === name) return
    setFormData({ ...formData, country_code: country, country: name })
  }, [showCountry, country, formData, setFormData])
  const changeCountry = (code: string) => {
    onPincodeChange('') // resets the PIN lookup; the update below is applied after it
    setFormData({
      ...formData,
      country_code: code,
      country: countryNameFor(code),
      state: '',
      postal_code: '',
      ...(code === INDIA || isIndia ? { city: '', address_line2: '' } : {}),
    })
  }
  const pinIcon =
    pinLookupState === 'loading' ? (
      <Spinner size="small" fill={false} />
    ) : pinLookupState === 'found' ? (
      <CircleCheck size={20} color={status.success} />
    ) : pinLookupState === 'error' ? (
      <CircleX size={20} color={status.danger} />
    ) : null

  return (
    <ModalSheet
      open={open}
      onClose={() => !isSaving && onCancel()}
      title={editing ? tr('editTitle') : tr('addNew')}
      footer={<Button label={editing ? tr('update') : tr('save')} loading={isSaving} loadingLabel={common('status.saving')} onPress={onSubmit} />}
    >
      <View className="gap-4">
        <SelectField label={tr('form.type')} value={formData.address_type} onChange={v => set({ address_type: v })} options={TYPES.map(value => ({ value, label: tr(`types.${value}`) }))} />
        <TextField label={tr('form.fullName')} required value={formData.full_name} onChangeText={v => set({ full_name: v })} autoCapitalize="words" />
        <PhoneField
          label={tr('form.phoneNumber')}
          required
          value={formData.phone}
          onChange={v => set({ phone: v })}
          error={formData.phone.length > 0 && !addressPhoneOk(formData.phone, storeCountry) ? shared(storeCountry === INDIA ? 'errors.invalidMobile' : 'errors.invalidPhone') : null}
        />
        {showCountry ? <CountryField label={tr('intl.country')} required value={country} onChange={changeCountry} /> : null}
        <TextField
          label={tr('form.line1')}
          required
          value={formData.address_line1}
          onChangeText={v => set({ address_line1: v })}
          placeholder={isIndia ? tr('form.line1Placeholder') : tr('intl.line1Placeholder')}
        />
        {isIndia ? (
          <>
        <TextField
          label={tr('form.pinCode')}
          required
          value={formData.postal_code}
          onChangeText={onPincodeChange}
          keyboardType="number-pad"
          maxLength={6}
          placeholder={tr('form.pinPlaceholder')}
          suffix={pinIcon}
          error={pinLookupState === 'error' ? tr('form.pinNotFound') : null}
        />
        <TextField
          label={tr('form.city')}
          required
          editable={!locked}
          value={formData.city}
          onChangeText={v => !locked && set({ city: v })}
          placeholder={tr('form.autoFilled')}
        />
        <TextField label={tr('form.state')} required editable={!locked} value={formData.state} onChangeText={v => !locked && set({ state: v })} placeholder={tr('form.autoFilled')} />
        {localities.length > 0 ? (
          <SelectField
            label={tr('form.locality')}
            value={formData.address_line2}
            onChange={v => set({ address_line2: v })}
            placeholder={tr('form.selectLocality')}
            options={localities.map(l => ({ value: l, label: l }))}
          />
        ) : (
          <TextField label={tr('form.locality')} value={formData.address_line2} onChangeText={v => set({ address_line2: v })} placeholder={tr('form.localityPlaceholder')} />
        )}
        <TextField label={tr('form.landmark')} value={formData.landmark} onChangeText={v => set({ landmark: v })} placeholder={tr('form.landmarkPlaceholder')} />
          </>
        ) : (
          <IntlAddressFields format={format} value={formData} onChange={set} />
        )}
        <Checkbox checked={formData.is_default} onChange={v => set({ is_default: v })} label={tr('form.setDefault')} />
      </View>
    </ModalSheet>
  )
}

/** The fields after line 1 for a country other than India, in the order its format lists them. */
export function IntlAddressFields({
  format,
  value,
  onChange,
}: {
  format: AddressFormat
  value: Omit<IntlAddressValue, 'address_line1'>
  onChange: (patch: Partial<IntlAddressValue>) => void
}) {
  const tr = useTranslations('mobile.addresses.intl')
  const [touched, setTouched] = useState(false)
  const example = format.postcode?.example ?? ''
  const needs = (field: AddressField) => format.required.includes(field)
  const label = (text: string, field: AddressField) => (needs(field) ? text : tr('optional', { label: text }))
  const postcodeBad = touched && value.postal_code.trim() !== '' && !postcodeMatches(format, value.postal_code)
  // i18n-keys: mobile.addresses.intl.region.*
  const regionText = tr(`region.${format.regionLabel}`)
  // i18n-keys: mobile.addresses.intl.postcode.*
  const postcodeText = tr(`postcode.${postcodeLabel(format.country)}`)
  return (
    <>
      {format.fields.map(field => {
        if (field === 'line2') {
          return <TextField key={field} label={label(tr('line2'), field)} required={needs(field)} value={value.address_line2} onChangeText={v => onChange({ address_line2: v })} />
        }
        if (field === 'city') {
          return <TextField key={field} label={label(tr('city'), field)} required={needs(field)} value={value.city} onChangeText={v => onChange({ city: v })} autoCapitalize="words" />
        }
        if (field === 'region') {
          return format.regions ? (
            <SelectField
              key={field}
              label={label(regionText, field)}
              required={needs(field)}
              value={regionOf(format, value.state)?.name ?? ''}
              onChange={v => onChange({ state: v })}
              options={format.regions.map(r => ({ value: r.name, label: r.name }))}
            />
          ) : (
            <TextField key={field} label={label(regionText, field)} required={needs(field)} value={value.state} onChangeText={v => onChange({ state: v })} autoCapitalize="words" />
          )
        }
        if (field === 'postcode') {
          return (
            <TextField
              key={field}
              label={label(postcodeText, field)}
              required={needs(field)}
              value={value.postal_code}
              onChangeText={v => onChange({ postal_code: v.toUpperCase() })}
              onBlur={() => setTouched(true)}
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="postal-code"
              keyboardType={example && /^[\d -]+$/.test(example) ? 'numbers-and-punctuation' : 'default'}
              maxLength={10}
              placeholder={example ? tr('example', { example }) : undefined}
              error={postcodeBad ? (example ? tr('postcodeInvalidExample', { example }) : tr('postcodeInvalid')) : null}
            />
          )
        }
        return null
      })}
    </>
  )
}

/** The pages' 400ms-debounced /api/pincode lookup that fills city/state and the locality list. */
export function usePincodeLookup(setFormData: Dispatch<SetStateAction<AddressFormData>>) {
  const [pinLookupState, setPinLookupState] = useState<PinState>('idle')
  const [localities, setLocalities] = useState<string[]>([])
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handlePincodeChange = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 6)
    setFormData(prev => ({ ...prev, postal_code: digits, city: '', state: '', address_line2: '' }))
    setPinLookupState('idle')
    setLocalities([])
    if (debounce.current) clearTimeout(debounce.current)
    if (digits.length === 6) {
      setPinLookupState('loading')
      debounce.current = setTimeout(async () => {
        try {
          const data = await lookupPincode(digits)
          setFormData(prev => ({ ...prev, city: data.district, state: data.state }))
          setLocalities(data.postOffices || [])
          setPinLookupState('found')
        } catch {
          setPinLookupState('error')
        }
      }, 400)
    }
  }
  return { pinLookupState, setPinLookupState, localities, setLocalities, handlePincodeChange }
}

/** Add-only: the same sheet with its own state; reports the saved address. */
export function AddAddressSheet({
  isOpen,
  onClose,
  onSaved,
  defaults,
  strict,
}: {
  isOpen: boolean
  onClose: () => void
  onSaved: (address: Address) => void
  defaults?: Partial<AddressFormData>
  /** Checkout's form: refilled from `defaults` on every open, all required fields checked, blank optionals sent as null, a toast on save. */
  strict?: boolean
}) {
  const tr = useTranslations('mobile.addresses')
  const shared = useTranslations('mobile.accountShared')
  const [formData, setFormData] = useState<AddressFormData>({ ...emptyAddressForm, ...defaults })
  const [isSaving, setIsSaving] = useState(false)
  const pin = usePincodeLookup(setFormData)
  const { setPinLookupState, setLocalities } = pin
  const defaultsRef = useRef(defaults)
  defaultsRef.current = defaults
  useEffect(() => {
    if (!strict || !isOpen) return
    setFormData({ ...emptyAddressForm, ...defaultsRef.current })
    setPinLookupState('idle')
    setLocalities([])
  }, [strict, isOpen, setPinLookupState, setLocalities])
  const storeCountry = useStoreRegion().country
  const submit = async () => {
    if (!addressPhoneOk(formData.phone, storeCountry)) return showToast(shared(storeCountry === INDIA ? 'errors.invalidMobile' : 'errors.invalidPhone'), 'error')
    const country = addressCountry(formData, false, storeCountry)
    const placeOk = country === INDIA ? formData.postal_code.length === 6 && !!formData.city && !!formData.state : intlAddressReady(formData, country)
    if (strict && (!formData.full_name.trim() || !formData.address_line1.trim() || !placeOk)) {
      return showToast(tr('fillRequired'), 'error')
    }
    setIsSaving(true)
    try {
      const payload = strict ? { ...formData, address_line2: formData.address_line2 || null, landmark: formData.landmark || null } : formData
      const saved = await createAddress(payload as unknown as Omit<Address, 'id'>)
      setFormData({ ...emptyAddressForm, ...defaults })
      pin.setPinLookupState('idle')
      if (strict) showToast(tr('saved'), 'success')
      onSaved(saved)
    } catch (err: any) {
      showToast(err?.message || tr('saveFailed'), 'error')
    } finally {
      setIsSaving(false)
    }
  }
  return (
    <AddressSheet
      open={isOpen}
      formData={formData}
      setFormData={setFormData}
      editing={false}
      isSaving={isSaving}
      pinLookupState={pin.pinLookupState}
      localities={pin.localities}
      onPincodeChange={pin.handlePincodeChange}
      onSubmit={submit}
      onCancel={onClose}
    />
  )
}
