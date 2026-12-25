// The platform switch for payments through a store's own PayPal account, the currencies PayPal takes and how it writes
// their amounts. Read on the server only. Off by default: no card in the admin, no option at checkout, the routes 404.
// Written against developer.paypal.com (currency codes, locale codes, webhook event names).
import { currencyDigits } from '@jeffi/i18n'

export type PaypalMode = 'off' | 'sandbox' | 'live'

/** PAYPAL_PAYMENTS=off|sandbox|live; anything else is off. */
export function paypalMode(env: Record<string, string | undefined> = process.env): PaypalMode {
  const v = (env.PAYPAL_PAYMENTS ?? '').trim().toLowerCase()
  return v === 'sandbox' || v === 'live' ? v : 'off'
}

/** Each mode talks to its own host only: a sandbox key fails against live and the other way round. */
export const paypalApiBase = (mode: Exclude<PaypalMode, 'off'>): string => (mode === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com')

/** Only stores outside India ever see PayPal. */
export const paypalAllowedFor = (region: { isIndia: boolean } | null | undefined, mode: PaypalMode = paypalMode()): boolean =>
  mode !== 'off' && region?.isIndia === false

/**
 * The currencies PayPal takes, with the decimals it accepts. Forint, Taiwan dollar and yen take none ("a decimal amount
 * is an error"), though forint and Taiwan dollar have two elsewhere. Real, renminbi and ringgit work for an account in
 * their own country only; PayPal refuses them otherwise, at the store's first payment.
 */
export const PAYPAL_CURRENCIES: Readonly<Record<string, 0 | 2>> = Object.freeze({
  AUD: 2, BRL: 2, CAD: 2, CNY: 2, CZK: 2, DKK: 2, EUR: 2, HKD: 2, HUF: 0, ILS: 2, JPY: 0, MYR: 2, MXN: 2, TWD: 0,
  NZD: 2, NOK: 2, PHP: 2, PLN: 2, GBP: 2, RUB: 2, SGD: 2, SEK: 2, CHF: 2, THB: 2, USD: 2,
})

export const paypalTakes = (currency: string | null | undefined): boolean => !!currency && currency.toUpperCase() in PAYPAL_CURRENCIES

export type PaypalAmount = { ok: true; value: string } | { ok: false; reason: 'currency' | 'not_whole' }

/**
 * An amount in the store's currency's smallest unit, as PayPal writes it: "33.00", "3300" for yen. A total PayPal can't
 * take whole (1234.50 forint) is refused, never rounded.
 */
export function paypalAmount(minor: number, currency: string): PaypalAmount {
  const code = currency.toUpperCase()
  const pp = PAYPAL_CURRENCIES[code]
  if (pp === undefined) return { ok: false, reason: 'currency' }
  const own = currencyDigits(code)
  const n = Math.round(Number(minor))
  if (!Number.isFinite(n) || n < 0) return { ok: false, reason: 'not_whole' }
  const drop = 10 ** Math.max(0, own - pp)
  if (n % drop !== 0) return { ok: false, reason: 'not_whole' }
  const units = n / drop
  if (pp === 0) return { ok: true, value: String(units * 10 ** Math.max(0, pp - own)) }
  const s = String(units * 10 ** Math.max(0, pp - own)).padStart(pp + 1, '0')
  return { ok: true, value: `${s.slice(0, -pp)}.${s.slice(-pp)}` }
}

/** PayPal's amount text back in the store's smallest unit ("12.50" EUR is 1250, "1234" HUF is 123400); NaN when unreadable. */
export function minorFromPaypal(value: unknown, currency: string): number {
  const v = String(value ?? '')
  if (!/^\d+(\.\d+)?$/.test(v)) return NaN
  const own = currencyDigits(currency.toUpperCase())
  const [whole, frac = ''] = v.split('.')
  if (frac.length > own && /[1-9]/.test(frac.slice(own))) return NaN
  return Number(whole) * 10 ** own + Number((frac + '0'.repeat(own)).slice(0, own) || '0')
}

// The language and country pairs PayPal's pages speak (its locale codes, BCP-47 column).
const PAYPAL_LOCALES: Record<string, string> = {
  ar: 'AE BH DZ EG JO KW MA OM QA SA TN YE',
  cs: 'CZ',
  da: 'DK FO GL',
  de: 'AT CH DE LU',
  el: 'GR',
  en: 'AD AE AG AI AL AM AO AR AT AU AW AZ BA BB BE BF BG BH BI BJ BM BN BO BR BS BT BW BY BZ CA CD CG CH CI CK CL CM CN CO CR CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GI GL GM GN GP GR GT GW GY HK HN HR HU ID IE IL IN IS IT JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LC LI LK LS LT LU LV MA MC MD ME MG MH MK ML MN MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PL PM PN PT PW PY QA RE RO RS RU RW SA SB SC SE SG SH SI SJ SK SL SM SN SO SR ST SV SZ TC TD TG TH TJ TM TN TO TT TV TW TZ UA UG US UY VA VC VE VG VN VU WF WS YE YT ZA ZM ZW',
  es: 'AD AE AG AI AM AO AR AW AZ BB BF BH BI BJ BM BO BS BW BZ CD CG CK CL CO CR CV CZ DJ DM DO DZ EC EE EG ER ES ET FI FJ FK FO GA GD GE GF GI GL GM GN GP GR GT GW GY HN HU IE JM JO KE KG KI KM KN KW KY KZ LC LI LS LT LU LV MA MG MH ML MQ MR MS MU MW MX MZ NA NC NE NF NI NR NU NZ OM PA PE PF PG PM PN PW PY QA RE RO RS RW SA SB SC SH SI SJ SK SL SM SN SO SR ST SV SZ TC TD TG TJ TM TN TT TV TZ UA UG US UY VA VC VE VG VU WF YE YT ZA ZM',
  fi: 'FI',
  fr: 'AD AE AG AI AM AO AW AZ BB BE BF BH BI BJ BM BO BS BW BZ CA CD CG CH CI CK CL CM CO CR CV CZ DJ DM DO DZ EC EE EG ER ET FI FJ FK FO FR GA GD GE GF GI GL GM GN GP GR GT GW GY HN HU IE JM JO KE KG KI KM KN KW KY KZ LC LI LS LT LU LV MA MC MG MH ML MQ MR MS MU MW MZ NA NC NE NF NI NR NU NZ OM PA PE PF PG PM PN PW QA RE RO RS RW SA SB SC SH SI SJ SK SL SM SN SO SR ST SV SZ TC TD TG TJ TM TN TT TV TZ UA UG US UY VA VC VE VG VU WF YE YT ZA ZM',
  he: 'IL',
  hu: 'HU',
  id: 'ID',
  it: 'IT',
  ja: 'JP',
  ko: 'KR',
  nl: 'BE NL',
  no: 'NO',
  pl: 'PL',
  pt: 'BR PT',
  ru: 'EE LT LV RU UA',
  sk: 'SK',
  sv: 'SE',
  th: 'TH',
  zh: 'AD AE AG AI AM AO AW AZ BB BF BH BI BJ BM BO BS BW BZ CD CG CK CL CN CO CR CV CZ DJ DM DO DZ EC EE EG ER ET FI FJ FK FO GA GD GE GF GI GL GM GN GP GR GT GW GY HK HN HU IE JM JO KE KG KI KM KN KW KY KZ LC LI LS LT LU LV MA MG MH ML MQ MR MS MU MW MZ NA NC NE NF NI NR NU NZ OM PA PE PF PG PM PN PW QA RE RO RS RW SA SB SC SH SI SJ SK SL SM SN SO SR ST SV SZ TC TD TG TJ TM TN TT TV TW TZ UA UG US UY VA VC VE VG VU WF YE YT ZA ZM',
}

/** A locale PayPal knows for the shopper's language in the store's country, else its English for that country; null leaves it to PayPal. */
export function paypalLocale(language: string | null | undefined, country: string | null | undefined): string | null {
  const lang = (language ?? '').slice(0, 2).toLowerCase()
  const cc = (country ?? '').toUpperCase()
  if (!/^[A-Z]{2}$/.test(cc)) return null
  const has = (l: string) => (PAYPAL_LOCALES[l] ?? '').split(' ').includes(cc)
  if (has(lang)) return `${lang}-${cc}`
  return has('en') ? `en-${cc}` : null
}

/** The events the store's webhook is registered for. */
export const PAYPAL_WEBHOOK_EVENTS = [
  'CHECKOUT.ORDER.APPROVED',
  'PAYMENT.CAPTURE.COMPLETED',
  'PAYMENT.CAPTURE.PENDING',
  'PAYMENT.CAPTURE.DECLINED',
  'PAYMENT.CAPTURE.DENIED',
  'PAYMENT.CAPTURE.REFUNDED',
  'PAYMENT.CAPTURE.REVERSED',
  'PAYMENT.REFUND.FAILED',
  'CUSTOMER.DISPUTE.CREATED',
] as const

/** The store's webhook address, on its own host. */
export const paypalWebhookUrl = (storeBase: string, slug: string): string =>
  `${storeBase.replace(/\/$/, '')}/api/webhooks/paypal/${encodeURIComponent(slug)}`
