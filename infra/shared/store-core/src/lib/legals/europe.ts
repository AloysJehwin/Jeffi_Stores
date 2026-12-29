// One rule for the policies, the footer, the withdrawal page, returns and new accounts: a store in the EU, the EEA
// or the UK. The store's phone number on its legal pages is the exception: EU members only. No policy text here, so
// browser code can import it.

// Written out rather than read from @jeffi/i18n: the footer imports this file, and the country table would come
// with it into every shop page. A test keeps it equal to countryInfo(code).eu.
const EU = new Set(['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'])
// EEA states outside the EU apply the same consumer rules, and the UK kept them.
const OUTSIDE_EU = new Set(['GB', 'IS', 'LI', 'NO'])

const codeOf = (country?: string | null) => (country ?? '').trim().toUpperCase()

export function isEuropeanStore(country?: string | null): boolean {
  const code = codeOf(country)
  return EU.has(code) || OUTSIDE_EU.has(code)
}

/** A member state of the EU: not Iceland, Liechtenstein, Norway or the UK. */
export function isEuMember(country?: string | null): boolean {
  return EU.has(codeOf(country))
}

/** The fewest days a shopper has to send goods back: 14 in a store in Europe, where they may withdraw from the purchase. */
export const minReturnDays = (country?: string | null): number => (isEuropeanStore(country) ? 14 : 0)

/** A store in Europe's legal notice page (§ 5 DDG), linked from the footer beside the withdrawal button. */
export const LEGAL_NOTICE = 'legal-notice'
