// The headlines the scenarios write in English, and how each is said in a recipient's language.
import type { Translate } from '@jeffi/i18n'

// A price, with the pack it is for: "₹236 / box".
const PRICE = String.raw`(?<price>[^\s\d]{1,4}\s?\d[\d,.]*(?: / .+)?)`

// i18n-keys: messaging.headline.*
const HEADLINES: Array<[string, RegExp]> = [
  ['offer', /^A special offer for you$/],
  ['winback', /^We miss you!$/],
  ['birthday', /^Happy birthday from all of us$/],
  ['firstOrder', /^Welcome! Here is a little something for your first order$/],
  ['nextOrder', /^Come back for more$/],
  ['anniversary', /^Happy anniversary with us$/],
  ['points', /^You have (?<points>[\d,]+) points to spend$/],
  ['tier', /^You reached (?<tier>.+)!$/],
  ['referral', /^Refer a friend and earn (?<points>[\d,]+) points: (?<url>\S+)$/],
  ['priceDropFrom', new RegExp(`^(?<product>.+) is now from ${PRICE}$`)],
  ['priceDrop', new RegExp(`^(?<product>.+) is now ${PRICE}$`)],
]

/** Undefined when the headline is not one of ours (the store wrote it). `values` replace matched parts
 *  that are set (a product name in their language). */
export function headlineIn(headline: string, t: Translate, values: Record<string, string | undefined> = {}): string | undefined {
  for (const [key, pattern] of HEADLINES) {
    const match = pattern.exec(headline)
    if (!match) continue
    const set = Object.fromEntries(Object.entries(values).filter(([k, v]) => !!v && match.groups && k in match.groups))
    return t(`headline.${key}`, { ...match.groups, ...set })
  }
  return undefined
}

export const isOwnHeadline = (headline: string) => HEADLINES.some(([, pattern]) => pattern.test(headline))
