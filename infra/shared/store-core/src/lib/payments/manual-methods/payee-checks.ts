// Checks on the payee details an owner types. In a newer type a wrong value keeps the method off (payeeErrors); in the
// ten classic types nothing saved is ever refused: a doubtful value is a hint under the field, abroad only
// (payeeHints). Pure and client-safe; it imports catalog's types only.
import type { ManualMethod, ManualMethodType, PayeeField } from './catalog'

export type PayeeCheck = 'iban' | 'sepaIban' | 'bic' | 'sortCode' | 'ukAccount' | 'clabe' | 'bsb' | 'aba' | 'pix' | 'promptpay' | 'paynow'

/** SEPA countries for the type list; euro payments reach every one. Newer members are left out until settled. */
export const SEPA_COUNTRIES: readonly string[] = [
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
  'IS', 'LI', 'NO', 'CH', 'GB', 'MC', 'SM', 'VA', 'AD',
]
// A SEPA method's IBAN may also be Gibraltar's or a newer member's: refusing one of those would be worse than letting it by.
const SEPA_IBAN = new Set([...SEPA_COUNTRIES, 'GI', 'AL', 'MD', 'ME', 'MK'])

/** The EEA, where version 002 of the EPC code needs no BIC. */
export const EEA_COUNTRIES = new Set(SEPA_COUNTRIES.slice(0, 30))

// IBAN length by country, from the SWIFT IBAN registry.
const IBAN_LENGTH: Record<string, number> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BI: 27, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24,
  DE: 22, DJ: 27, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FK: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27,
  GT: 28, HN: 28, HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20,
  LU: 20, LV: 21, LY: 25, MC: 27, MD: 24, ME: 22, MK: 19, MN: 20, MR: 27, MT: 31, MU: 30, NI: 28, NL: 18, NO: 15, OM: 23, PK: 24,
  PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, RU: 33, SA: 24, SC: 31, SD: 18, SE: 24, SI: 19, SK: 24, SM: 27, SO: 23, ST: 25,
  SV: 28, TL: 23, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20, YE: 30,
}

const bare = (v: string) => v.replace(/[\s-]/g, '')

/** An IBAN without spaces, upper-cased: what codes and checks read. */
export const compactIban = (v: string) => v.replace(/\s/g, '').toUpperCase()

// ISO 7064 mod 97-10, one digit at a time so no number grows past 97 × 10.
function mod97(s: string): number {
  let r = 0
  for (const ch of s) {
    const v = ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch
    for (const d of v) r = (r * 10 + Number(d)) % 97
  }
  return r
}

/** The country's length and mod 97 = 1. */
export function isIban(v: string): boolean {
  const s = compactIban(v)
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s) || IBAN_LENGTH[s.slice(0, 2)] !== s.length) return false
  return mod97(s.slice(4) + s.slice(0, 4)) === 1
}

export const isSepaIban = (v: string) => isIban(v) && SEPA_IBAN.has(compactIban(v).slice(0, 2))

/** 8 or 11 characters: party (4), country (2), location (2), branch (3). */
export const isBic = (v: string) => /^[A-Z0-9]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v.replace(/\s/g, '').toUpperCase())

export const isSortCode = (v: string) => /^\d{6}$/.test(bare(v))
export const isBsb = (v: string) => /^\d{6}$/.test(bare(v))
// Eight digits as a rule; some banks still give seven or ten, which payers pad or shorten as their bank asks.
export const isUkAccount = (v: string) => /^\d{6,10}$/.test(bare(v))

/** 18 digits; the last is the check digit over the first 17, weighted 3, 7, 1. */
export function isClabe(v: string): boolean {
  const d = bare(v)
  if (!/^\d{18}$/.test(d)) return false
  let sum = 0
  for (let i = 0; i < 17; i++) sum += (Number(d[i]) * [3, 7, 1][i % 3]) % 10
  return (10 - (sum % 10)) % 10 === Number(d[17])
}

/** A US routing number: 9 digits, 3·7·1-weighted sum a multiple of 10. */
export function isAba(v: string): boolean {
  const d = bare(v)
  if (!/^\d{9}$/.test(d)) return false
  const n = (i: number) => Number(d[i])
  return (3 * (n(0) + n(3) + n(6)) + 7 * (n(1) + n(4) + n(7)) + n(2) + n(5) + n(8)) % 10 === 0
}

function isCpf(d: string): boolean {
  if (/^(\d)\1{10}$/.test(d)) return false
  const dv = (n: number) => {
    let sum = 0
    for (let i = 0; i < n; i++) sum += Number(d[i]) * (n + 1 - i)
    const r = (sum * 10) % 11
    return r === 10 ? 0 : r
  }
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10])
}

// Numeric or the alphanumeric form issued since July 2026: a character counts as its code minus 48, so digits keep their value.
function isCnpj(c: string): boolean {
  if (/^(\d)\1{13}$/.test(c)) return false
  const dv = (n: number) => {
    const w = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    let sum = 0
    for (let i = 0; i < n; i++) sum += (c.charCodeAt(i) - 48) * w[i]
    const r = sum % 11
    return r < 2 ? 0 : 11 - r
  }
  return dv(12) === Number(c[12]) && dv(13) === Number(c[13])
}

export type PixKeyKind = 'cpf' | 'cnpj' | 'email' | 'phone' | 'evp'

/** A Pix key in the form the Pix directory holds it, and its kind; null when it is none of the five. */
export function pixKey(v: string): { kind: PixKeyKind; key: string } | null {
  const s = v.trim()
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return { kind: 'evp', key: s.toLowerCase() }
  if (s.length <= 77 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return { kind: 'email', key: s.toLowerCase() }
  const phone = s.replace(/[\s()-]/g, '')
  if (/^\+55\d{10,11}$/.test(phone)) return { kind: 'phone', key: phone }
  const id = s.replace(/[\s./-]/g, '').toUpperCase()
  if (/^\d{11}$/.test(id) && isCpf(id)) return { kind: 'cpf', key: id }
  if (/^[0-9A-Z]{12}\d{2}$/.test(id) && isCnpj(id)) return { kind: 'cnpj', key: id }
  return null
}

function isThaiId(d: string): boolean {
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(d[i]) * (13 - i)
  return (11 - (sum % 11)) % 10 === Number(d[12])
}

/**
 * A PromptPay ID as the code carries it, under its sub-tag: 01 a mobile number (0066 and nine digits), 02 a national
 * ID or tax ID (13 digits, check digit), 03 an e-wallet ID (15 digits).
 */
export function promptpayTarget(v: string): { tag: '01' | '02' | '03'; value: string } | null {
  const d = v.replace(/[\s-]/g, '')
  const mobile = /^(?:\+?66|0)(\d{9})$/.exec(d)
  if (mobile) return { tag: '01', value: `0066${mobile[1]}` }
  if (/^\d{13}$/.test(d) && isThaiId(d)) return { tag: '02', value: d }
  if (/^\d{15}$/.test(d)) return { tag: '03', value: d }
  return null
}

/** A PayNow proxy: type 0 a Singapore mobile number (+65 and eight digits), type 2 a UEN (with any suffix of up to 3). */
export function paynowTarget(v: string): { type: '0' | '2'; value: string } | null {
  const s = v.replace(/[\s-]/g, '').toUpperCase()
  const mobile = /^(?:\+?65)?([89]\d{7})$/.exec(s)
  if (mobile) return { type: '0', value: `+65${mobile[1]}` }
  if (/^(?:\d{8}[A-Z]|\d{9}[A-Z]|[TSR]\d{2}[A-Z]{2}\d{4}[A-Z])[A-Z0-9]{0,3}$/.test(s)) return { type: '2', value: s }
  return null
}

type Rule = readonly [PayeeCheck, (v: string) => boolean]

// What a newer type's fields must be.
const STRICT: Partial<Record<ManualMethodType, Partial<Record<PayeeField, Rule>>>> = {
  sepa: { account: ['sepaIban', isSepaIban], swift: ['bic', isBic] },
  uk_bank: { routing: ['sortCode', isSortCode], account: ['ukAccount', isUkAccount] },
  spei: { account: ['clabe', isClabe] },
  promptpay: { account: ['promptpay', v => !!promptpayTarget(v)] },
  paynow: { account: ['paynow', v => !!paynowTarget(v)] },
}

// A classic bank transfer's routing number, read by the store's country.
const ROUTING: Record<string, Rule> = { US: ['aba', isAba], GB: ['sortCode', isSortCode], AU: ['bsb', isBsb] }

function judge(rules: Partial<Record<PayeeField, Rule>> | undefined, payee: ManualMethod['payee']): Partial<Record<PayeeField, PayeeCheck>> {
  const out: Partial<Record<PayeeField, PayeeCheck>> = {}
  for (const [f, rule] of Object.entries(rules ?? {}) as [PayeeField, Rule][]) {
    const v = payee[f]?.trim()
    if (v && !rule[1](v)) out[f] = rule[0]
  }
  return out
}

/** The newer types' fields whose value is wrong; such a method can't be on. Empty for the classic types. */
export const payeeErrors = (m: Pick<ManualMethod, 'type' | 'payee'>) => judge(STRICT[m.type], m.payee)

/** Doubtful values in a classic method, by the store's country: a hint under the field, never a refusal. */
export function payeeHints(m: Pick<ManualMethod, 'type' | 'payee'>, country: string): Partial<Record<PayeeField, PayeeCheck>> {
  if (m.type === 'pix') return judge({ account: ['pix', v => !!pixKey(v)] }, m.payee)
  if (m.type !== 'intl_bank') return {}
  const rules: Partial<Record<PayeeField, Rule>> = {}
  const account = compactIban(m.payee.account ?? '')
  // Only a value written like an IBAN is read as one; an account number elsewhere is left alone.
  if (/^[A-Z]{2}\d{2}/.test(account)) rules.account = ['iban', isIban]
  else if (country === 'MX' && /^\d{18}$/.test(account)) rules.account = ['clabe', isClabe]
  if (ROUTING[country]) rules.routing = ROUTING[country]
  return judge(rules, m.payee)
}
