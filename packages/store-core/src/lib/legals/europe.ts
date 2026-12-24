import { countryInfo } from '@jeffi/i18n'

// One rule for the policies, the footer, the withdrawal page, returns and new accounts: a store in the EU, the EEA
// or the UK. The store's phone number on its legal pages is the exception: EU members only. No policy text here, so
// browser code can import it.

// EEA states outside the EU apply the same consumer rules, and the UK kept them.
const OUTSIDE_EU = new Set(['GB', 'IS', 'LI', 'NO'])

export function isEuropeanStore(country?: string | null): boolean {
  const code = (country ?? '').trim().toUpperCase()
  return !!code && (!!countryInfo(code)?.eu || OUTSIDE_EU.has(code))
}

/** A member state of the EU: not Iceland, Liechtenstein, Norway or the UK. */
export function isEuMember(country?: string | null): boolean {
  const code = (country ?? '').trim().toUpperCase()
  return !!code && !!countryInfo(code)?.eu
}

/** A store in Europe's legal notice page (§ 5 DDG), linked from the footer beside the withdrawal button. */
export const LEGAL_NOTICE = 'legal-notice'
