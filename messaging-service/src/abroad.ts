import { abroadPriceInr, countryOfNumber, messagePriceInr, senderCountries, smsParts } from '@jeffi/pricing'
import type { TenantSender } from './providers/senders.js'
import { normalizePhone } from './providers/twilio.js'

// SMS and WhatsApp from a store outside India. The platform's own senders are Indian, so such a store needs a number of
// its own: an Amazon SMS sender with the countries it is set up for, or a WhatsApp number. It sends to those countries
// only, at the destination's price, and no marketing, whose consent rules differ from country to country.

/** The countries a sender reaches; none for one that isn't set up for other countries. */
export const countriesOf = (sender: TenantSender | null): readonly string[] =>
  sender ? senderCountries({ ...sender, countries: sender.config.countries }) : []

export interface AbroadCharge {
  country: string
  /** SMS parts, each charged on its own; 1 for WhatsApp. */
  parts: number
  priceInr: number
}

/** Where a message goes and what it costs. Null when the sender doesn't reach the number, or its country has no price. */
export function abroadCharge(sender: TenantSender | null, to: string, body: string, storeCountry: string): AbroadCharge | null {
  const country = countryOfNumber(normalizePhone(to, storeCountry), countriesOf(sender))
  if (!sender || !country) return null
  const parts = sender.channel === 'sms' ? smsParts(body) : 1
  // Meta bills a number the store connected itself, as in India.
  const priceInr = sender.provider === 'meta' ? messagePriceInr(sender.channel, 'meta') : abroadPriceInr(sender.channel, country, parts)
  return priceInr === null ? null : { country, parts, priceInr }
}

const MARKETING = new Set(['marketing', 'promotional', 'campaign', 'automation'])

/** An order update, a code or an answer, never an offer or a reminder to buy: the SMS library's category, Meta's for WhatsApp. */
export const isServiceMessage = (channel: 'sms' | 'whatsapp', category?: string | null): boolean =>
  channel === 'sms' ? !MARKETING.has((category ?? '').toLowerCase()) : ['UTILITY', 'AUTHENTICATION'].includes((category ?? '').toUpperCase())

/** What Amazon's delivery event says an SMS cost, in dollars, with the carrier's fee. Its guide counts in thousandths of a
 *  cent and its sample event in dollars; no SMS costs a dollar, so a figure of 1 or more is read as the first. */
export function eventPriceUsd(price: unknown, carrierFee: unknown): number {
  const [message, fee] = [price, carrierFee].map(v => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0))
  return (message + fee) * (message >= 1 ? 1e-5 : 1)
}
