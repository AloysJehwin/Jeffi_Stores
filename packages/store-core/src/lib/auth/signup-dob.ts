import { isEuropeanStore } from '@/lib/legals/europe'
import { normalizeDob } from '@/lib/shared/format'

/** A shop in Europe may ask for a birth date but not insist on it: only birthday mails use it (Art. 5(1)(c) GDPR). */
export const birthDateOptional = (country?: string | null): boolean => isEuropeanStore(country)

/** The birth date a sign-up sent: the day, null where it may be left empty, undefined when it is refused. */
export function signupBirthDate(input: unknown, country?: string | null): string | null | undefined {
  const day = normalizeDob(input)
  if (day) return day
  const empty = input == null || (typeof input === 'string' && !input.trim())
  return empty && birthDateOptional(country) ? null : undefined
}
