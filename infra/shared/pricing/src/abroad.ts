// What a message to another country costs us, in dollars, from the public price lists of October 2026:
//   sms       Amazon End User Messaging, per message part, with the carrier's fee where there is one (US, Canada)
//   whatsapp  Meta's rate for one utility, authentication or service message; the provider's own fee comes on top
// India is not in the list: its messages keep the fixed prices of RATE_ROWS. The platform administrator edits the list on
// the message price page, and a country without a price can't be sent to.

export interface AbroadRate {
  smsUsd: number
  whatsappUsd: number
}

/** Amazon's fee per WhatsApp message, on top of Meta's rate. */
export const WHATSAPP_FEE_USD = 0.005

// [calling code, SMS, WhatsApp]: the countries a store can sign up from, the rest of the EU, and Switzerland, Norway,
// Iceland and Liechtenstein.
const ROWS: Record<string, readonly [string, number, number]> = {
  AE: ['971', 0.10809, 0.0118],
  AT: ['43', 0.10526, 0.0129],
  AU: ['61', 0.04, 0.0085],
  BE: ['32', 0.10124, 0.0129],
  BG: ['359', 0.136, 0.0159],
  CA: ['1', 0.01545, 0.0026],
  CH: ['41', 0.05124, 0.0129],
  CY: ['357', 0.02995, 0.0058],
  CZ: ['420', 0.06609, 0.0159],
  DE: ['49', 0.10719, 0.0415],
  DK: ['45', 0.06206, 0.0129],
  EE: ['372', 0.07687, 0.0058],
  ES: ['34', 0.07, 0.0151],
  FI: ['358', 0.10009, 0.0129],
  FR: ['33', 0.07401, 0.0226],
  GB: ['44', 0.05, 0.0166],
  GR: ['30', 0.08621, 0.0159],
  HR: ['385', 0.12335, 0.0159],
  HU: ['36', 0.10824, 0.0263],
  IE: ['353', 0.09556, 0.0129],
  IS: ['354', 0.0964, 0.0058],
  IT: ['39', 0.08, 0.0226],
  LI: ['423', 0.02929, 0.0058],
  LT: ['370', 0.04358, 0.0159],
  LU: ['352', 0.08412, 0.0058],
  LV: ['371', 0.06848, 0.0159],
  MT: ['356', 0.0698, 0.0058],
  MY: ['60', 0.25286, 0.0106],
  NL: ['31', 0.1189, 0.0377],
  NO: ['47', 0.08675, 0.0129],
  NZ: ['64', 0.09416, 0.0085],
  PL: ['48', 0.03222, 0.0092],
  PT: ['351', 0.03031, 0.0129],
  RO: ['40', 0.07804, 0.0218],
  SE: ['46', 0.07256, 0.0129],
  SG: ['65', 0.05814, 0.0121],
  SI: ['386', 0.18671, 0.0159],
  SK: ['421', 0.08212, 0.0159],
  US: ['1', 0.01195, 0.0026],
}

export const ABROAD_COUNTRIES: readonly string[] = Object.freeze(Object.keys(ROWS))
export const DEFAULT_ABROAD_RATES: Readonly<Record<string, AbroadRate>> = Object.freeze(
  Object.fromEntries(Object.entries(ROWS).map(([country, [, smsUsd, whatsappUsd]]) => [country, { smsUsd, whatsappUsd }]))
)

// +1 numbers of the Caribbean and the Pacific, which are neither the United States nor Canada.
const OTHER_PLUS_ONE = /^\+1(242|246|264|268|284|340|345|441|473|649|658|664|670|671|684|721|758|767|784|787|809|829|849|868|869|876|939)/

/** The country an E.164 number is in, among `countries` (the whole list when left out); null when it is in none of them.
 *  The United States and Canada share +1: the one named first counts. */
export function countryOfNumber(e164: string, countries: readonly string[] = ABROAD_COUNTRIES): string | null {
  if (!/^\+\d{8,15}$/.test(e164) || OTHER_PLUS_ONE.test(e164)) return null
  return countries.find(c => ROWS[c] && e164.startsWith(`+${ROWS[c][0]}`)) ?? null
}

/** "DE,AT" as an SMS sender keeps the countries it reaches; codes that aren't in the list drop out. */
export const countryList = (value: string | null | undefined): string[] =>
  [...new Set((value ?? '').toUpperCase().split(/[^A-Z]+/))].filter(c => ROWS[c])

/** The countries a store's own number reaches: WhatsApp any with a price, an Amazon SMS sender those it is set up for.
 *  Others none, nor does the number of the store's own WhatsApp inbox, which only answers its chats. */
export function senderCountries(s: { channel: string; provider: string; audience: string; countries?: unknown }): readonly string[] {
  if (s.audience === 'inbox') return []
  if (s.channel === 'whatsapp') return ABROAD_COUNTRIES
  return s.channel === 'sms' && s.provider === 'aws' ? countryList(typeof s.countries === 'string' ? s.countries : '') : []
}

// GSM 03.38: the characters a phone company sends in 7 bits. Any other makes the whole text UCS-2.
const GSM_BASIC = new Set('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà')
const GSM_EXT = new Set('^{}\\[~]|€\f')

/** How many parts an SMS goes out in, each charged on its own: 160 characters, or 70 with one GSM doesn't have; a longer
 *  text loses 7 or 3 of them per part to the joining. */
export function smsParts(text: string): number {
  const gsm = [...text].every(ch => GSM_BASIC.has(ch) || GSM_EXT.has(ch))
  const length = gsm ? [...text].reduce((n, ch) => n + (GSM_EXT.has(ch) ? 2 : 1), 0) : text.length
  const [one, more] = gsm ? [160, 153] : [70, 67]
  return length <= one ? 1 : Math.ceil(length / more)
}
