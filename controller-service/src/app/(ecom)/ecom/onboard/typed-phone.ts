import { dropTrunkPrefix, keepsZero, phoneCountry, readBracketedZero } from '@/lib/shared/phone'

// What IntlPhoneInput holds: "+" and digits, as lib/kyb/intl.ts isE164 and the server read them.

// The longest national number, where a country's lengths are not known.
const LONGEST = 11
// Codes that ten digits or more always follow; behind the others a number may have eight.
const TEN_DIGITS = new Set(['1', '7', '52', '55', '91'])

const plain = (text: string) => text && `+${text.replace(/\D/g, '').slice(0, 15)}`

/** A number put in as a whole. The country's code stands in the field from the start, so a whole number pasted behind
 *  it counts alone, and one as dialled at home (030 …) gets the code in place of its 0. */
function whole(text: string, country: string): string {
  const { iso, code, len } = phoneCountry(country)
  const longest = len ? Math.max(...len) : LONGEST
  const read = readBracketedZero(text, iso)
  const plus = read.lastIndexOf('+')
  let digits = read.slice(plus + 1).replace(/\D/g, '')
  if (!digits) return plus < 0 ? '' : '+'
  if (plus < 0) {
    // No "+": a home number, unless it is too long for one or reads as one with the country's code in front.
    const coded = digits.startsWith(code) && digits.length >= code.length + (TEN_DIGITS.has(code) ? 10 : 8) && !keepsZero(iso)
    if (digits.startsWith('0') || (digits.length > 6 && digits.length <= longest && !coded)) digits = code + digits
  }
  if (!digits.startsWith(code)) return `+${digits.slice(0, 15)}`
  const own = digits.slice(code.length)
  // Another country's, dialled with 00; or the code stands there twice.
  if (/^00\d/.test(own)) return whole(`+${own.slice(2)}`, country)
  if (own.length > longest && own.startsWith(code)) return whole(`+${own}`, country)
  return `+${code}${/^00?$/.test(own) ? own : dropTrunkPrefix(own, iso)}`.slice(0, 16)
}

/** The field's next value: `from` is what it held, `to` the text now in it. Where digits only went, or one key was
 *  pressed inside the number, the other digits stay; anything else is read as a whole number. */
export function typedPhone(from: string, to: string, country: string): string {
  let head = 0
  while (head < from.length && from[head] === to[head]) head++
  let tail = 0
  while (tail < Math.min(from.length, to.length) - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++
  const added = to.length - head - tail
  // With only its "+" deleted a number gets it back; with the code gone too, the rest is a number without one.
  const cut = added === 0 && (head > 0 || to === from.slice(1))
  // Behind the last digit only where a deletion left a number the rules would change; a "+" there starts a new one.
  const inside = added === 1 && head > 0 && !to.endsWith('+') && (head < from.length || whole(from, country) !== plain(from))
  return cut || inside ? plain(to) : whole(to, country)
}
