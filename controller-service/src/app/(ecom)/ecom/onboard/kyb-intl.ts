// The wizard outside India (lib/kyb/intl.ts): the Business step's answers on KybState.intlKyb, the pickup address in
// the country's format, what keeps them from done and what submit sends. Pure, like kyb.ts.
import { addressFormat, postcodeLabel, type AddressFormat } from '@/lib/shared/address-formats'
import { docNumberProblem } from '@controller/lib/kyb/requirements'
import {
  ADDRESS_ISSUE,
  TAX_ID_ISSUE,
  addressIssue,
  addressLineOf,
  isE164,
  normalizeTaxId,
  oneLineAddress,
  regionName,
  taxIdIssue,
  vatPrefix,
  type AddressIssue,
  type IntlAddress,
  type TaxIdIssue,
} from '@controller/lib/kyb/intl'
import { EMPTY_INTL_KYB, docIssue, libIdText, needsNote, word, type KybState, type KybUpload, type Say } from './kyb'

/** The Business step's documents outside India, in the order it shows them; the registration only when registered. */
export const INTL_DOC_ORDER = ['photo_id', 'address_proof', 'business_reg'] as const

export const EMPTY_ADDRESS: IntlAddress = { line1: '', line2: '', city: '', region: '', postcode: '' }

/** The region's name as a field label ("State", "Province"…) in the owner's language. */
// i18n-keys: controller.ecom.onboard.intl.regionLabel.*
export const regionLabel = (f: Pick<AddressFormat, 'regionLabel'>, say?: Say) =>
  say ? say(`onboard.intl.regionLabel.${f.regionLabel}`) : f.regionLabel.charAt(0).toUpperCase() + f.regionLabel.slice(1)

/** The region's name inside a sentence ("Choose the state.") in the owner's language. */
// i18n-keys: controller.ecom.onboard.intl.regionWord.*
export const regionWord = (f: Pick<AddressFormat, 'regionLabel'>, say?: Say) => (say ? say(`onboard.intl.regionWord.${f.regionLabel}`) : f.regionLabel)

const POSTCODE_LABEL = { zip: 'ZIP code', postal: 'Postal code', postcode: 'Postcode', eircode: 'Eircode' }

/** The country's word for the postcode as a field label ("ZIP code", "Eircode"…) in the owner's language. */
// i18n-keys: controller.ecom.onboard.intl.postcodeLabel.*
export const postcodeText = (country: string, say?: Say) => {
  const k = postcodeLabel(country)
  return say ? say(`onboard.intl.postcodeLabel.${k}`) : POSTCODE_LABEL[k]
}

// i18n-keys: controller.ecom.onboard.intl.checks.*
const intlWord = (say: Say | undefined, key: string, english: string, values: Record<string, string> = {}) =>
  say ? say(`onboard.intl.checks.${key}`, values) : Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, v), english)

/** What lib/kyb/intl.ts addressProblem says, in the owner's language. */
export function addressText(country: string, issue: AddressIssue, say?: Say): string {
  const f = addressFormat(country)
  if (issue === 'postcodeCheck' && !f.postcode?.example) return intlWord(say, 'postcodePlain', 'Check the postcode.')
  return intlWord(say, issue, ADDRESS_ISSUE[issue], { region: regionWord(f, say), example: f.postcode?.example ?? '' })
}

/** What lib/kyb/intl.ts taxIdProblem says, in the owner's language. */
export const taxIdText = (country: string, issue: TaxIdIssue, say?: Say) => intlWord(say, issue, TAX_ID_ISSUE[issue], { prefix: vatPrefix(country) })

/**
 * On entering the Business step outside India: the answers start from the fields an earlier application filled (a
 * services workspace's record) and the Store step's address, each only while still empty.
 */
export function prefillIntl(k: KybState, contact: { address: string; city: string; state: string; pincode: string }): KybState {
  const i = k.intlKyb ?? { ...EMPTY_INTL_KYB, taxId: k.pan, line1: k.addrLine, city: k.addrCity, region: k.addrState, postcode: k.addrPin }
  const noAddress = !i.line1 && !i.city && !i.region && !i.postcode
  return {
    ...k,
    intlKyb:
      noAddress && contact.address.trim()
        ? { ...i, line1: contact.address.trim(), city: contact.city.trim(), region: contact.state.trim(), postcode: contact.pincode.trim() }
        : i,
  }
}

/** The first thing keeping the Business step from complete outside India, in the order it shows them. */
export function intlBusinessIssue(k: KybState, country: string, say?: Say): string | null {
  const i = k.intlKyb ?? EMPTY_INTL_KYB
  if (k.bizName.trim().length < 2) return word(say, 'bizName', 'Enter the legal name of the business.')
  const a = addressIssue(country, i)
  if (a) return addressText(country, a, say)
  if (k.signatoryName.trim().length < 2) return word(say, 'signatory', 'Enter who signs for the business.')
  const tax = taxIdIssue(country, i.taxId)
  if (tax) return taxIdText(country, tax, say)
  const doc = docIssue('photo_id', k, say) ?? docIssue('address_proof', k, say)
  if (doc) return doc
  const reg = k.kybDocs.business_reg
  if (!reg?.s3Key) return null
  const n = docNumberProblem('business_reg', reg.number)
  return n ? libIdText(n, say) : docIssue('business_reg', k, say)
}

const uploadPayload = (u: KybUpload) => ({
  s3Key: u.s3Key,
  fileName: u.fileName || undefined,
  number: u.number?.trim() || undefined,
  expiresOn: u.expiresOn || undefined,
  ownerNote: needsNote(u) && u.ack ? u.note?.trim() || undefined : undefined,
})

/** What submit sends for the business outside India (IntlOnboardSchema); the region goes by its name. */
export function intlKybPayload(k: KybState, country: string) {
  const i = k.intlKyb ?? EMPTY_INTL_KYB
  const docs: Record<string, ReturnType<typeof uploadPayload>> = {}
  for (const t of INTL_DOC_ORDER) if (k.kybDocs[t]?.s3Key) docs[t] = uploadPayload(k.kybDocs[t])
  return {
    businessName: k.bizName.trim(),
    tradeName: k.tradeName?.trim() || undefined,
    taxId: normalizeTaxId(country, i.taxId),
    businessAddress: oneLineAddress(country, i),
    addressLine: addressLineOf(i),
    city: i.city.trim(),
    state: regionName(country, i.region),
    pincode: i.postcode.trim().toUpperCase(),
    authorizedName: k.signatoryName.trim(),
    authorizedDesignation: k.signatoryDesignation.trim() || undefined,
    kybDocs: docs,
  }
}

export interface PickupAddress {
  originPincode: string
  sellerAddress: string
  sellerPhone: string
  /** Outside India the parts as typed; sellerAddress and originPincode are built from them. */
  address?: IntlAddress
}

/** The pickup address with its parts changed: the one-line address and the postcode follow them. */
export const withPickupAddress = <W extends PickupAddress>(wh: W, country: string, a: IntlAddress): W => ({
  ...wh,
  address: a,
  sellerAddress: oneLineAddress(country, a),
  originPincode: a.postcode.trim().toUpperCase(),
})

/** Whether the pickup address outside India is complete: its parts in the country's format and a phone with its code. */
export const intlPickupDone = (wh: PickupAddress, country: string) => !addressIssue(country, wh.address ?? EMPTY_ADDRESS) && isE164(wh.sellerPhone)
