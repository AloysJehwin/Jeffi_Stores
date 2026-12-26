'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { addressFormat, regionOf } from '@/lib/shared/address-formats'
import { addressIssue, addressLineOf, isE164, normalizeTaxId, taxIdIssue, taxIdRequired, vatPrefix, type IntlAddress } from '@controller/lib/kyb/intl'
import type { KybService } from '@controller/lib/kyb/requirements'
import type { KybView } from '@controller/lib/kyb/view'
import { noteCls } from '../../onboard/ui'
import { IntlAddressFields, IntlPhoneInput, PhoneHint } from '../../onboard/IntlFields'
import { addressText, taxIdText } from '../../onboard/kyb-intl'
import { putKyb } from './api'
import DocCard from './DocCard'
import { VerificationChecklist } from './KybChecklist'
import BusinessStats from './BusinessStats'
import MessagingBlocks from './MessagingBlocks'
import { Block, Field, SaveRow, TextField, errCls, useLiveKyb } from './parts'

// Business verification for a store outside India: the details with the country's own address, the tax ID, the
// photo ID, proof of address and registration its checklist asks for, and with Messaging the website and how it will
// message people. No PAN, GST, business type or state list.

type Profile = KybView['profile']
type Person = { legalName: string; tradeName: string; authorizedName: string; authorizedDesignation: string; mobile: string }
type Section = 'details' | 'tax'

const str = (v: string | null | undefined) => v ?? ''
const personFrom = (p: Profile): Person => ({
  legalName: str(p.legalName),
  tradeName: str(p.tradeName),
  authorizedName: str(p.authorizedName),
  authorizedDesignation: str(p.authorizedDesignation),
  mobile: str(p.mobile),
})
// The region as its code where the country lists them, as IntlAddressFields holds it; the server keeps the name.
const addressFrom = (country: string, p: Profile): IntlAddress => ({
  line1: str(p.addressLine),
  line2: '',
  city: str(p.city),
  region: regionOf(addressFormat(country), str(p.state))?.code ?? str(p.state),
  postcode: str(p.pincode),
})
// A number that is only its calling code was never typed.
const phoneOf = (v: string) => (v.replace(/\D/g, '').length > 3 ? v.trim() : '')
const detailsKey = (v: Person, a: IntlAddress) =>
  JSON.stringify([v.legalName.trim(), v.tradeName.trim(), v.authorizedName.trim(), v.authorizedDesignation.trim(), phoneOf(v.mobile), addressLineOf(a), a.city.trim(), a.region.trim(), a.postcode.trim().toUpperCase()])
const DETAIL_FIELDS = ['legalName', 'tradeName', 'authorizedName', 'authorizedDesignation', 'mobile', 'address', 'addressLine', 'city', 'state', 'pincode']

// i18n-keys: controller.ecom.business.apiError.*
export default function BusinessAbroad({ initial, today }: { initial: KybView; today: string }) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const { kyb, apply, stalled } = useLiveKyb(initial)
  const country = kyb.country ?? ''
  const [person, setPerson] = useState(() => personFrom(initial.profile))
  const [address, setAddress] = useState(() => addressFrom(country, initial.profile))
  const [taxId, setTaxId] = useState(str(initial.profile.pan))
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<Section | null>(null)

  const locked = new Set(kyb.locked)
  const p = kyb.profile
  const clear = (...keys: string[]) => setErrs(e => Object.fromEntries(Object.entries(e).filter(([k]) => !keys.includes(k))))
  const set = (patch: Partial<Person>) => {
    setPerson(v => ({ ...v, ...patch }))
    clear(...Object.keys(patch))
  }

  async function save(section: Section, body: Record<string, unknown>, keys: string[]): Promise<KybView | null> {
    setSaving(section)
    const r = await putKyb(body)
    setSaving(null)
    clear(...keys)
    if (!r.ok) {
      setErrs(e => ({ ...e, ...r.fields }))
      if (!Object.keys(r.fields).some(k => keys.includes(k))) showToast(r.fallback ? t(`business.apiError.${r.fallback}`) : r.error, 'error')
      return null
    }
    apply(r.kyb)
    showToast(t('business.saved.details'), 'success')
    return r.kyb
  }

  // ── Business details ──
  const detailsDirty = detailsKey(person, address) !== detailsKey(personFrom(p), addressFrom(country, p))
  const addressErr = errs.address ?? errs.addressLine ?? errs.city ?? errs.state ?? errs.pincode
  async function saveDetails() {
    const bad: Record<string, string> = {}
    if (!locked.has('legalName') && person.legalName.trim().length < 2) bad.legalName = t('business.errors.legalName')
    if (person.authorizedName.trim().length < 2) bad.authorizedName = t('business.errors.authorizedName')
    const mobile = phoneOf(person.mobile)
    if (mobile && !isE164(mobile)) bad.mobile = t('business.errors.mobile')
    const issue = addressIssue(country, address)
    if (issue) bad.address = addressText(country, issue, t)
    if (Object.keys(bad).length) return setErrs(e => ({ ...e, ...bad }))
    const body = {
      ...(locked.has('legalName') ? {} : { legalName: person.legalName.trim() }),
      tradeName: person.tradeName.trim() || null,
      authorizedName: person.authorizedName.trim(),
      authorizedDesignation: person.authorizedDesignation.trim() || null,
      mobile: mobile || null,
      addressLine: addressLineOf(address),
      city: address.city.trim(),
      state: address.region.trim(),
      pincode: address.postcode.trim(),
    }
    const next = await save('details', body, DETAIL_FIELDS)
    if (next) {
      setPerson(personFrom(next.profile))
      setAddress(addressFrom(country, next.profile))
    }
  }

  // ── Tax ID ── (a VAT number where the country has VAT; kept where an Indian store keeps its PAN)
  const vat = taxIdRequired(country)
  const taxLocked = locked.has('pan')
  const taxDirty = normalizeTaxId(country, taxId) !== str(p.pan)
  async function saveTax() {
    const issue = taxIdIssue(country, taxId)
    if (issue) return setErrs(e => ({ ...e, taxId: taxIdText(country, issue, t) }))
    const next = await save('tax', { taxId: normalizeTaxId(country, taxId) }, ['taxId', 'pan'])
    if (next) setTaxId(str(next.profile.pan))
  }

  // ── Documents ──
  const docOf = (type: string) => kyb.docs.find(d => d.docType === type)
  const nameBlock = !p.legalName ? t('business.nameBlock') : null
  const docProps = { today, stalled, onKyb: apply }
  const shown = (['messaging', 'documents', 'store'] as KybService[]).filter(s => kyb.services[s]?.active)

  return (
    <div className="space-y-6 max-md:space-y-4">
      {/* A rejection's note stays on file; approved, it is settled. */}
      {kyb.reviewerNote && kyb.status !== 'approved' && (
        <div className={`${noteCls} [overflow-wrap:anywhere] ${kyb.status === 'rejected' ? 'org-rose org-burgundy-text' : 'org-peach text-foreground'}`}>
          <span className="font-semibold">{t('business.reviewNote')} </span>
          <span className="whitespace-pre-line">{kyb.reviewerNote}</span>
        </div>
      )}

      <BusinessStats kyb={kyb} services={shown} />

      <VerificationChecklist kyb={kyb} services={shown} showcase={!!kyb.services.showcase?.active} />

      <Block id="kyb-profile" order={1} title={t('business.items.profile')} item={kyb.items.profile} description={t('business.details.description')}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            id="kyb-legal-name"
            label={t('business.fields.legalName')}
            value={person.legalName}
            onChange={v => set({ legalName: v })}
            error={errs.legalName}
            locked={locked.has('legalName')}
            hint={t('onboard.intl.business.legalNameHint')}
            input={{ maxLength: 200, autoComplete: 'organization' }}
          />
          <TextField
            id="kyb-trade-name"
            label={t('business.fields.tradeName')}
            optional
            value={person.tradeName}
            onChange={v => set({ tradeName: v })}
            error={errs.tradeName}
            hint={t('business.fields.tradeNameHint')}
            input={{ maxLength: 200 }}
          />
          <Field id="kyb-mobile" label={t('business.fields.mobile')} optional error={errs.mobile} hint={<PhoneHint country={country} />}>
            <IntlPhoneInput id="kyb-mobile" country={country} value={person.mobile} onChange={v => set({ mobile: v })} />
          </Field>
        </div>
        <div className="mt-4">
          <IntlAddressFields
            id="kyb-addr"
            country={country}
            value={address}
            onChange={a => {
              setAddress(a)
              clear('address', 'addressLine', 'city', 'state', 'pincode')
            }}
          />
          {addressErr && <p className={errCls}>{addressErr}</p>}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            id="kyb-signatory"
            label={t('business.fields.signatory')}
            value={person.authorizedName}
            onChange={v => set({ authorizedName: v })}
            error={errs.authorizedName}
            hint={t('onboard.intl.business.signatoryBody')}
            input={{ maxLength: 120, autoComplete: 'name' }}
          />
          <TextField
            id="kyb-designation"
            label={t('onboard.intl.business.role')}
            optional
            value={person.authorizedDesignation}
            onChange={v => set({ authorizedDesignation: v })}
            error={errs.authorizedDesignation}
            input={{ maxLength: 80 }}
          />
        </div>
        <SaveRow dirty={detailsDirty} busy={saving === 'details'} onSave={saveDetails} />
      </Block>

      <Block id="kyb-tax_id" order={2} title={vat ? t('onboard.intl.business.vatTitle') : t('onboard.intl.business.taxTitle')} item={kyb.items.tax_id}>
        <div className="sm:w-1/2">
          <TextField
            id="kyb-tax-id"
            label={vat ? t('onboard.intl.business.vatNumber') : t('onboard.intl.business.taxId')}
            optional={!vat}
            value={taxId}
            onChange={v => {
              setTaxId(v.toUpperCase())
              clear('taxId', 'pan')
            }}
            error={errs.taxId ?? errs.pan}
            locked={taxLocked}
            hint={vat ? t('onboard.intl.business.vatHint') : t('onboard.intl.business.taxHint')}
            input={{ maxLength: 32, autoCapitalize: 'characters', autoComplete: 'off', spellCheck: false, placeholder: vat ? vatPrefix(country) : undefined }}
          />
        </div>
        {!taxLocked && <SaveRow dirty={taxDirty} busy={saving === 'tax'} onSave={saveTax} />}
      </Block>

      <Block id="kyb-photo_id" order={3} title={t('business.items.photo_id')} item={kyb.items.photo_id} description={t('onboard.intl.business.signatoryBody')}>
        <DocCard docType="photo_id" doc={docOf('photo_id')} blocked={nameBlock} {...docProps} />
      </Block>

      <Block id="kyb-address_proof" order={4} title={t('business.items.address_proof')} item={kyb.items.address_proof}>
        <DocCard docType="address_proof" doc={docOf('address_proof')} blocked={nameBlock} {...docProps} />
      </Block>

      {/* The checklist links a registration to #kyb-gst, where India has it. */}
      <Block id="kyb-gst" order={5} title={t('business.items.registration')} item={kyb.items.registration} description={t('onboard.intl.business.registeredBody')}>
        <DocCard docType="business_reg" doc={docOf('business_reg')} blocked={nameBlock} removable {...docProps} />
      </Block>

      {kyb.services.messaging?.active && <MessagingBlocks kyb={kyb} onKyb={apply} order={6} />}
    </div>
  )
}
