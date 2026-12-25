// KYB for a store outside India (D18): a photo ID, proof of address, the business registration when the business has
// one, and a tax ID that EU and UK stores must give (D10: our fee goes to them under the reverse charge). Pure: the
// wizard, the onboarding schema, the KYB rules and the staff tab share it.
import { countryInfo } from '@jeffi/i18n'
import { addressFormat, type AddressField } from '@/lib/shared/address-formats'
import { RESTRICTED_ASK, RESTRICTED_MESSAGE, RESTRICTED_QUESTION } from '@controller/lib/catalog/compliance'
import { idChars } from './ids'

/** The KYB documents a store outside India sends; business_reg only when it gave a registration number. */
export const INTL_KYB_DOCS = ['photo_id', 'address_proof', 'business_reg'] as const
export type IntlKybDoc = (typeof INTL_KYB_DOCS)[number]
export const isIntlKybDoc = (t: unknown): t is IntlKybDoc => typeof t === 'string' && (INTL_KYB_DOCS as readonly string[]).includes(t)

/** EU member states and the UK need a VAT number. */
export const taxIdRequired = (country: string | null | undefined) => country === 'GB' || !!countryInfo(country)?.eu

/** What a VAT number starts with: the country code, except Greece's EL (and XI for Northern Ireland). */
export const vatPrefix = (country: string) => (country === 'GR' ? 'EL' : country)

/** tenant_kyc.pan holds the tax ID outside India, and it is 16 characters wide. */
export const TAX_ID_MAX = 16

/** A tax ID as kept: letters and digits in capitals; a VAT number typed without its prefix gets it. */
export function normalizeTaxId(country: string, raw: string | null | undefined): string {
  const id = idChars(raw, 32)
  return id && taxIdRequired(country) && /^[0-9]/.test(id) ? vatPrefix(country) + id : id
}

export type TaxIdIssue = 'vatMissing' | 'vatPrefix' | 'vatCheck' | 'taxCheck'

export function taxIdIssue(country: string, raw: string | null | undefined): TaxIdIssue | null {
  const vat = taxIdRequired(country)
  const id = normalizeTaxId(country, raw)
  if (!id) return vat ? 'vatMissing' : null
  if (id.length < 4 || id.length > TAX_ID_MAX) return vat ? 'vatCheck' : 'taxCheck'
  if (vat && !id.startsWith(vatPrefix(country)) && !(country === 'GB' && id.startsWith('XI'))) return 'vatPrefix'
  return null
}

export const TAX_ID_ISSUE: Record<TaxIdIssue, string> = {
  vatMissing: 'Enter the business’s VAT number.',
  vatPrefix: 'A VAT number from this country starts with {prefix}.',
  vatCheck: 'Check the VAT number.',
  taxCheck: 'Check the tax ID.',
}

export function taxIdProblem(country: string, raw: string | null | undefined): string | null {
  const issue = taxIdIssue(country, raw)
  return issue && TAX_ID_ISSUE[issue].replace('{prefix}', vatPrefix(country))
}

// ── Address, by the country's own format (lib/shared/address-formats.ts) ──

export type AddressIssue = 'line1' | 'city' | 'regionMissing' | 'regionCheck' | 'postcodeMissing' | 'postcodeCheck'

export const ADDRESS_ISSUE: Record<AddressIssue, string> = {
  line1: 'Enter the business address.',
  city: 'Enter the city.',
  regionMissing: 'Choose the {region}.',
  regionCheck: 'Check the {region}.',
  postcodeMissing: 'Enter the postcode.',
  postcodeCheck: 'Check the postcode, like {example}.',
}

export interface IntlAddress {
  line1: string
  line2?: string
  city: string
  region: string
  postcode: string
}

const needs = (country: string, field: string) => addressFormat(country).required.includes(field)

/** The postcode problem, or null. tenant_kyc.address_pincode is 10 characters wide. */
export function postcodeIssue(country: string, raw: string | null | undefined): 'postcodeMissing' | 'postcodeCheck' | null {
  const v = String(raw ?? '').trim()
  if (!v) return needs(country, 'postcode') ? 'postcodeMissing' : null
  const p = addressFormat(country).postcode
  if (v.length > 10 || (p && !new RegExp(`^(?:${p.pattern})$`, 'i').test(v))) return 'postcodeCheck'
  return null
}

/** A region is one of the country's when it lists them (by code or name), else any short text. */
export function regionIssue(country: string, raw: string | null | undefined): 'regionMissing' | 'regionCheck' | null {
  const v = String(raw ?? '').trim()
  if (!v) return needs(country, 'region') ? 'regionMissing' : null
  const list = addressFormat(country).regions
  if (v.length > 64 || (list?.length && !list.some(r => r.code === v || r.name.toLowerCase() === v.toLowerCase()))) return 'regionCheck'
  return null
}

/** The region's name, for a code from the country's list; anything else as typed. */
export const regionName = (country: string, v: string) => addressFormat(country).regions?.find(r => r.code === v)?.name ?? v.trim()

/** The first thing wrong with an address, in the order the form shows it. */
export function addressIssue(country: string, a: IntlAddress): AddressIssue | null {
  if (a.line1.trim().length < 3) return 'line1'
  if (needs(country, 'city') && a.city.trim().length < 2) return 'city'
  return regionIssue(country, a.region) ?? postcodeIssue(country, a.postcode)
}

/** An address problem in English, with the country's word for a region and its example postcode. */
export function addressProblem(country: string, issue: AddressIssue): string {
  const f = addressFormat(country)
  // Without an example (a country with no postcode format, a postcode too long), just "Check the postcode."
  if (issue === 'postcodeCheck' && !f.postcode?.example) return 'Check the postcode.'
  return ADDRESS_ISSUE[issue].replace('{region}', f.regionLabel).replace('{example}', f.postcode?.example ?? '')
}

/** tenant_kyc.address_line: the first and second lines together. */
export const addressLineOf = (a: Pick<IntlAddress, 'line1' | 'line2'>) => [a.line1.trim(), (a.line2 ?? '').trim()].filter(Boolean).join(', ')

export interface AddressParts {
  line: string | null
  city: string | null
  region: string | null
  postcode: string | null
}

/**
 * A store abroad's address on one line: its parts in the order the country writes them, then the country's English
 * name, as the onboarding writes it. The postcode goes with the city after it ('10115 Berlin'), else with the part
 * before it ('London SW1A 2AA'), and stands alone when it opens the address.
 */
export function joinAddress(country: string, a: AddressParts): string {
  const value: Record<AddressField, string> = {
    line1: a.line?.trim() ?? '',
    line2: '', // address_line holds both lines
    city: a.city?.trim() ?? '',
    region: regionName(country, a.region ?? ''),
    postcode: a.postcode?.trim().toUpperCase() ?? '',
  }
  const fields = addressFormat(country).fields.filter(f => value[f])
  const at = fields.indexOf('postcode')
  const host = at < 0 ? -1 : fields[at + 1] === 'city' ? at + 1 : at - 1
  const parts = fields.flatMap((f, i) => {
    if (i === at) return host < 0 ? [value.postcode] : []
    if (i !== host) return [value[f]]
    return [host > at ? `${value.postcode} ${value[f]}` : `${value[f]} ${value.postcode}`]
  })
  return [...parts, countryInfo(country)?.english ?? country].join(', ')
}

/** The form's address on one line, as joinAddress writes it (tenant_kyc.business_address, the pickup address). */
export const oneLineAddress = (country: string, a: IntlAddress) =>
  joinAddress(country, { line: addressLineOf(a), city: a.city, region: a.region, postcode: a.postcode })

/** A phone number as E.164: "+", then 8 to 15 digits. */
export const isE164 = (v: string | null | undefined) => /^\+[1-9]\d{7,14}$/.test(String(v ?? ''))

/** Outside India only the restricted-goods question applies: India's licence catalogue doesn't (lib/catalog/compliance.ts). */
export function intlComplianceProblem(answers: Record<string, boolean> | undefined): string | null {
  const v = answers?.[RESTRICTED_QUESTION]
  if (v === true) return RESTRICTED_MESSAGE
  return v === false ? null : `Answer “${RESTRICTED_ASK}”`
}
