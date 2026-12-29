// Phone numbers in any country. Mirrors infra/shared/store-core/src/lib/shared/phone.ts and the number handling of its
// components/shared/PhoneInput.tsx (the app cannot import store-core's @/ paths). An Indian store keeps today's 10
// digits; anywhere else a number is E.164, and one without '+' or '00' is national to the store's country.
import { COUNTRIES, countryInfo, INDIA_REGION } from '@jeffi/i18n'

const INDIA_CODE = countryInfo(INDIA_REGION.country)?.callingCode ?? ''
// An empty or unknown store country is India's, as in store-core lib/region/country-policy.ts.
const indiaStore = (country: string | null | undefined): boolean => {
  const code = String(country ?? '').trim().toUpperCase()
  return code === INDIA_REGION.country || !countryInfo(code)
}
const CODES = new Set(Object.values(COUNTRIES).map(c => c.callingCode))
const LONGEST_CODE = Math.max(...Array.from(CODES, c => c.length))
// No trunk prefix: the leading 0 is part of the number.
const KEEPS_ZERO = new Set(['IT', 'SM', 'VA'])

function callingCodeOf(digits: string): string | null {
  for (let n = Math.min(LONGEST_CODE, digits.length); n > 0; n--) {
    if (CODES.has(digits.slice(0, n))) return digits.slice(0, n)
  }
  return null
}

function international(digits: string): string | null {
  return digits.length >= 8 && digits.length <= 15 && callingCodeOf(digits) ? `+${digits}` : null
}

/** A national number without the trunk prefix dialled at home: one 0; Hungary's 06; a 1 before ten digits in the +1
 *  countries; nothing in Italy, San Marino and Vatican City. */
export function dropTrunkPrefix(digits: string, country: string): string {
  if (KEEPS_ZERO.has(country)) return digits
  if (country === 'HU') return digits.startsWith('06') ? digits.slice(2) : digits
  if (countryInfo(country)?.callingCode === '1') return digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return digits.startsWith('0') ? digits.slice(1) : digits
}

function indianE164(phone: string): string | null {
  const digits = phone.replace(/\D/g, '')
  if (digits.length === 10) return `+${INDIA_CODE}${digits}`
  if (digits.length === 12 && digits.startsWith(INDIA_CODE)) return `+${digits}`
  if (digits.length === 13 && digits.startsWith(`0${INDIA_CODE}`)) return `+${INDIA_CODE}${digits.slice(3)}`
  if (phone.trim().startsWith('+')) return phone.trim()
  return null
}

/** E.164, or null when it isn't a number. */
export function toE164(raw: string | null | undefined, defaultCountry: string): string | null {
  if (!raw) return null
  if (indiaStore(defaultCountry)) return indianE164(raw)
  // The '(0)' in '+44 (0)20 …' is the trunk prefix, written for callers at home.
  const text = raw.replace(/\(0\)/g, '').trim()
  const digits = text.replace(/\D/g, '')
  if (/^\D*\+/.test(text)) return international(digits)
  if (digits.startsWith('00')) return international(digits.slice(2))
  const country = defaultCountry.trim().toUpperCase()
  const code = countryInfo(country)?.callingCode
  return code && digits ? international(code + dropTrunkPrefix(digits, country)) : null
}

export interface PhoneCountry {
  iso: string
  /** English name; a picker shows the reader's own. */
  name: string
  /** Calling code, digits only. */
  code: string
  /** Lengths of a mobile number after the code, where known. */
  len?: readonly number[]
  /** A national number, for the placeholder. */
  example?: string
}

const HINTS: Readonly<Record<string, Pick<PhoneCountry, 'len' | 'example'>>> = {
  IN: { len: [10], example: '98765 43210' },
  AE: { len: [9], example: '50 123 4567' },
  US: { len: [10], example: '201 555 0123' },
  GB: { len: [10], example: '7400 123456' },
  SG: { len: [8], example: '8123 4567' },
  SA: { len: [9], example: '51 234 5678' },
  QA: { len: [8], example: '3312 3456' },
  KW: { len: [8], example: '500 12345' },
  OM: { len: [8], example: '9212 3456' },
  BH: { len: [8], example: '3600 1234' },
  AU: { len: [9], example: '412 345 678' },
  CA: { len: [10], example: '506 234 5678' },
  NP: { len: [10], example: '984 1234567' },
  BD: { len: [10], example: '1812 345678' },
  LK: { len: [9], example: '71 234 5678' },
  MY: { len: [9, 10], example: '12 345 6789' },
  DE: { len: [10, 11], example: '1512 3456789' },
  FR: { len: [9], example: '6 12 34 56 78' },
  NZ: { len: [8, 9, 10], example: '21 123 4567' },
  ZA: { len: [9], example: '71 123 4567' },
  IE: { len: [9], example: '85 123 4567' },
  NL: { len: [9], example: '6 12345678' },
  ES: { len: [9], example: '612 34 56 78' },
  IT: { len: [9, 10], example: '312 345 6789' },
}

/** Every country with its calling code. */
export const PHONE_COUNTRIES: readonly PhoneCountry[] = Object.freeze(
  Object.values(COUNTRIES).map(c => Object.freeze({ iso: c.code, name: c.english, code: c.callingCode, ...HINTS[c.code] })),
)
const BY_ISO = new Map(PHONE_COUNTRIES.map(c => [c.iso, c]))
const INDIA = BY_ISO.get(INDIA_REGION.country) as PhoneCountry

// A code several countries share reads as its main country, unless the fallback is one of them.
const MAIN: Readonly<Record<string, string>> = {
  '1': 'US', '7': 'RU', '39': 'IT', '44': 'GB', '47': 'NO', '61': 'AU', '64': 'NZ',
  '212': 'MA', '262': 'RE', '358': 'FI', '500': 'FK', '590': 'GP', '599': 'CW', '672': 'NF',
}

/** A country's entry; an unknown code reads as India. */
export function phoneCountry(iso: string | null | undefined): PhoneCountry {
  return BY_ISO.get(String(iso ?? '').trim().toUpperCase()) ?? INDIA
}

/** A value's country and national digits: a '+' value by its calling code, any other national to the fallback. */
export function splitPhone(value: string, fallback: string = INDIA_REGION.country): { country: PhoneCountry; national: string } {
  const home = phoneCountry(fallback)
  const digits = String(value ?? '').replace(/\D/g, '')
  const code = String(value ?? '').trim().startsWith('+') ? callingCodeOf(digits) : null
  if (!code) return { country: home, national: digits }
  const country = home.code === code ? home : phoneCountry(MAIN[code] ?? PHONE_COUNTRIES.find(c => c.code === code)?.iso)
  return { country, national: digits.slice(code.length) }
}

/** '+', a calling code and a number of a length its country uses; any within E.164's 8 to 15 digits where none is known. */
export function isValidPhone(value: string): boolean {
  if (!/^\+\d{8,15}$/.test(value) || !callingCodeOf(value.slice(1))) return false
  const { country, national } = splitPhone(value)
  return !country.len || country.len.includes(national.length)
}

const maxNational = (c: PhoneCountry) => (c.len ? Math.max(...c.len) : 15 - c.code.length)

/** Whether a national number has a length its country uses. */
export function fitsCountry(c: PhoneCountry, national: string): boolean {
  return c.len ? c.len.includes(national.length) : c.code.length + national.length >= 8
}

/** What was typed or pasted, as the national digits of `c`: its code and one trunk prefix come off. */
export function typedNational(text: string, c: PhoneCountry): string {
  let n = text.replace(/\D/g, '')
  const intl = /^\D*\+/.test(text) || n.startsWith('00')
  if (n.startsWith('00')) n = n.slice(2)
  const max = maxNational(c)
  if (n.startsWith(c.code) && (intl || n.length > max)) n = n.slice(c.code.length)
  return dropTrunkPrefix(n, c.iso).slice(0, max)
}

/** The forms' own check before the server's: an Indian store's 10 digits, elsewhere a number its country takes. */
export function phoneLooksValid(phone: string, storeCountry: string): boolean {
  if (indiaStore(storeCountry)) return phone.length === 10
  return toE164(phone, storeCountry) !== null
}

/** What an Indian store's 10-digit phone field keeps of what was typed or pasted. Spaces, dashes and the prefix
 *  (+91, 0091, 091 or 0) come off before the limit, so a pasted "+91 90000 00021" keeps its ten digits; typing still
 *  stops at ten. */
export function indianMobileDigits(text: string): string {
  const digits = String(text ?? '').replace(/\D/g, '')
  for (const prefix of [INDIA_CODE, `0${INDIA_CODE}`, `00${INDIA_CODE}`, '0']) {
    if (digits.length === prefix.length + 10 && digits.startsWith(prefix)) return digits.slice(prefix.length)
  }
  return digits.slice(0, 10)
}

/** The digits after India's code, as Indian forms hold a saved number; any other number as saved. */
export function formPhone(saved: string | null | undefined, storeCountry: string): string {
  const value = saved || ''
  if (!indiaStore(storeCountry)) return value
  return value.startsWith(`+${INDIA_CODE}`) ? value.slice(INDIA_CODE.length + 1) : value
}
