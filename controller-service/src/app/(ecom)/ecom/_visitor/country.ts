import { HOME_COUNTRY, SIGNUP_ALLOWLIST, normalCountry } from '@controller/lib/region/signup-countries'

/** The country a visitor's prices are for: the one picked (?country=) once sign-ups from abroad are open to it, else India. */
export function visitorCountry(asked: unknown, intlOpen: boolean): string {
  const code = normalCountry(typeof asked === 'string' ? asked : null)
  return intlOpen && SIGNUP_ALLOWLIST.includes(code) ? code : HOME_COUNTRY
}
