import { COUNTRIES } from '@jeffi/i18n'
import { isEuMember } from '@/lib/legals/europe'
import { toE164 } from '@/lib/shared/phone'

// Shoppers are never shown a store's phone number, except on the legal pages of a store in an EU member state.

// Longest first: calling codes don't overlap, so the first one a number starts with is its own.
const CODES = Array.from(new Set(Object.values(COUNTRIES).map(c => c.callingCode))).sort((a, b) => b.length - a.length)

/** The number those pages print, in international form ('+49 891234567'); undefined for any other store and for
 *  anything that isn't a phone number. A number without '+' or '00' is read as one of the store's country. */
export function legalPhone(raw: string | null | undefined, country?: string | null): string | undefined {
  const code = (country ?? '').trim().toUpperCase()
  if (!isEuMember(code)) return undefined
  const e164 = toE164(raw, code)
  if (!e164) return undefined
  const digits = e164.slice(1)
  const calling = CODES.find(c => digits.startsWith(c))
  return calling ? `+${calling} ${digits.slice(calling.length)}` : e164
}
