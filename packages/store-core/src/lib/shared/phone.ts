// Phone numbers in any country, from the i18n package's calling codes. An Indian store keeps today's rules: a customer's 10 digits are
// what is saved and compared, and India's code goes on only for sending. Elsewhere a number is E.164, and one without
// '+' or '00' is a national number of the store's country. Client-safe.
import { COUNTRIES, countryInfo } from '@jeffi/i18n'
import { isIndiaStore } from '@/lib/region/country-policy'
import { INDIA_REGION } from '@/lib/region/store-region'

const INDIA_CODE = countryInfo(INDIA_REGION.country)?.callingCode ?? ''
const CODES = new Set(Object.values(COUNTRIES).map(c => c.callingCode))
const LONGEST_CODE = Math.max(...Array.from(CODES, c => c.length))
// No trunk prefix: the leading 0 is part of the number.
const KEEPS_ZERO = new Set(['IT', 'SM', 'VA'])
const KEEPS_ZERO_CODES = new Set(Array.from(KEEPS_ZERO, c => countryInfo(c)?.callingCode))

/** True where a number's leading 0 is part of it: Italy, San Marino and Vatican City. */
export const keepsZero = (country: string) => KEEPS_ZERO.has(country)

/** The calling code that a number's digits, code first, start with; null when none does. */
function callingCodeOf(digits: string): string | null {
  for (let n = Math.min(LONGEST_CODE, digits.length); n > 0; n--) {
    if (CODES.has(digits.slice(0, n))) return digits.slice(0, n)
  }
  return null
}

function international(digits: string): string | null {
  return digits.length >= 8 && digits.length <= 15 && callingCodeOf(digits) ? `+${digits}` : null
}

/** A national number without the trunk prefix dialled before it at home: one 0; Hungary's 06; a 1 before ten digits in
 *  the +1 countries; nothing in Italy, San Marino and Vatican City. */
export function dropTrunkPrefix(digits: string, country: string): string {
  if (KEEPS_ZERO.has(country)) return digits
  if (country === 'HU') return digits.startsWith('06') ? digits.slice(2) : digits
  if (countryInfo(country)?.callingCode === '1') return digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return digits.startsWith('0') ? digits.slice(1) : digits
}

/** A number's text without the '(0)' of '+44 (0)20 …', the trunk prefix written for callers at home. Italy's
 *  '+39 (0)6 …' keeps that 0. `country` is the one a number without a calling code belongs to. */
export function readBracketedZero(text: string, country: string): string {
  if (!text.includes('(0)')) return text
  const digits = text.slice(text.lastIndexOf('+') + 1).replace(/\D/g, '')
  const abroad = text.includes('+') ? digits : digits.startsWith('00') ? digits.slice(2) : null
  const code = abroad === null ? countryInfo(country)?.callingCode : callingCodeOf(abroad)
  return text.replace(/\(0\)/g, code && KEEPS_ZERO_CODES.has(code) ? '0' : '')
}

// India's rule as sms.ts and whatsapp.ts had it. The first digit is not checked (that is zPhone's), and any other '+'
// number passes through as typed.
function indianE164(phone: string): string | null {
  const digits = phone.replace(/\D/g, '')
  if (digits.length === 10) return `+${INDIA_CODE}${digits}`
  if (digits.length === 12 && digits.startsWith(INDIA_CODE)) return `+${digits}`
  if (digits.length === 13 && digits.startsWith(`0${INDIA_CODE}`)) return `+${INDIA_CODE}${digits.slice(3)}`
  if (phone.trim().startsWith('+')) return phone.trim()
  return null
}

/** For sending. E.164, or null when it isn't a number. */
export function toE164(raw: string | null | undefined, defaultCountry: string): string | null {
  if (!raw) return null
  if (isIndiaStore({ country: defaultCountry })) return indianE164(raw)
  const country = defaultCountry.trim().toUpperCase()
  const text = readBracketedZero(raw, country).trim()
  const digits = text.replace(/\D/g, '')
  if (/^\D*\+/.test(text)) return international(digits)
  if (digits.startsWith('00')) return international(digits.slice(2))
  const code = countryInfo(country)?.callingCode
  return code && digits ? international(code + dropTrunkPrefix(digits, country)) : null
}

/** The form a customer's number is saved, compared and looked up in.
 *  An Indian store: today's 10 digits (from 10 digits, 91 + 10 or +91 + 10), null for anything else.
 *  Any other store: E.164. */
export function storedPhone(raw: string | null | undefined, storeCountry: string): string | null {
  if (!isIndiaStore({ country: storeCountry })) return toE164(raw, storeCountry)
  const digits = (raw ?? '').replace(/\D/g, '')
  if (digits.length === 10) return digits
  return digits.length === 12 && digits.startsWith(INDIA_CODE) ? digits.slice(INDIA_CODE.length) : null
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

// The calling codes each channel reaches. SMS goes by India's DLT route and WhatsApp from the platform's Indian
// senders, so only Indian numbers. A code added here opens that channel to its country.
const REACH: Readonly<Record<'sms' | 'whatsapp', readonly string[]>> = { sms: [INDIA_CODE], whatsapp: [INDIA_CODE] }

export function isReachableBy(channel: 'sms' | 'whatsapp', e164: string): boolean {
  const compact = String(e164 ?? '').replace(/[\s().-]/g, '')
  if (!/^\+\d{8,15}$/.test(compact)) return false
  const digits = compact.slice(1)
  const code = callingCodeOf(digits)
  if (!code || !REACH[channel].includes(code)) return false
  return code !== INDIA_CODE || digits.length === INDIA_CODE.length + 10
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

// Mobile lengths after the code, and a sample number, where known.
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

/** Every country with its calling code, by ISO code. */
export const PHONE_COUNTRIES: readonly PhoneCountry[] = Object.freeze(
  Object.values(COUNTRIES).map(c => Object.freeze({ iso: c.code, name: c.english, code: c.callingCode, ...HINTS[c.code] }))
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

/** A made-up mobile number of the country, for placeholders and samples: "+49 1512 3456789". */
export function samplePhone(iso?: string | null): string {
  const { code, example } = phoneCountry(iso)
  return `+${code} ${example ?? '123 456 789'}`
}

/** Splits a value into its country and national digits. A '+' value goes by its calling code (a shared one reads as the
 *  fallback when that shares it, else as its main country: +1 the US); any other is national to the fallback. */
export function splitPhone(value: string, fallback: string = INDIA_REGION.country): { country: PhoneCountry; national: string } {
  const home = phoneCountry(fallback)
  const digits = String(value ?? '').replace(/\D/g, '')
  const code = String(value ?? '').trim().startsWith('+') ? callingCodeOf(digits) : null
  if (!code) return { country: home, national: digits }
  const country = home.code === code ? home : phoneCountry(MAIN[code] ?? PHONE_COUNTRIES.find(c => c.code === code)?.iso)
  return { country, national: digits.slice(code.length) }
}

/** True when the value is '+', a calling code and a number of a length its country uses; where none is known, any
 *  within E.164's 8 to 15 digits. */
export function isValidPhone(value: string): boolean {
  if (!/^\+\d{8,15}$/.test(value) || !callingCodeOf(value.slice(1))) return false
  const { country, national } = splitPhone(value)
  return !country.len || country.len.includes(national.length)
}
