// The headlines the scenarios write in English, and how each is said in a recipient's language.
import type { Translate } from '@jeffi/i18n'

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
  ['priceDrop', /^(?<product>.+) is now (?<price>₹[\d,]+)$/],
]

/** Undefined when the headline is not one of ours (the store wrote it). */
export function headlineIn(headline: string, t: Translate): string | undefined {
  for (const [key, pattern] of HEADLINES) {
    const match = pattern.exec(headline)
    if (match) return t(`headline.${key}`, { ...match.groups })
  }
  return undefined
}

export const isOwnHeadline = (headline: string) => HEADLINES.some(([, pattern]) => pattern.test(headline))
