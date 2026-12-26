import { countryInfo } from '@jeffi/i18n'

// A store in the EU, the EEA or the UK: the web's lib/legals/europe.ts rule, which the app cannot import. EEA states
// outside the EU apply the same consumer rules, and the UK kept them.
const OUTSIDE_EU = new Set(['GB', 'IS', 'LI', 'NO'])

export function isEuropeanStore(country?: string | null): boolean {
  const code = (country ?? '').trim().toUpperCase()
  return !!(code && countryInfo(code)?.eu) || OUTSIDE_EU.has(code)
}

/** The fewest days a shopper has to send goods back: 14 in Europe, where they may withdraw from the purchase. */
export const minReturnDays = (country?: string | null): number => (isEuropeanStore(country) ? 14 : 0)

/** Whether a delivery crosses a customs border, so the buyer may owe import duties on arrival: another country, unless
 *  both are in the EU (store-core lib/shipping/zones.ts). */
export function crossesCustoms(storeCountry: string, destination: string): boolean {
  const from = String(storeCountry ?? '').trim().toUpperCase()
  const to = String(destination ?? '').trim().toUpperCase()
  if (!from || !to || from === to) return false
  return !(countryInfo(from)?.eu && countryInfo(to)?.eu)
}

export type PerkTile = 'free' | 'returns' | 'replacement' | 'faulty' | 'genuine'

/** The product page's tiles. In Europe nothing is promised that nobody has set: no number of days for faulty goods, no
 *  "100% Genuine". Abroad with no free-delivery threshold the "free above" tile is left out. */
export function perkTiles({ abroad, europe, freeAbove }: { abroad: boolean; europe: boolean; freeAbove: number }): PerkTile[] {
  const tiles: PerkTile[] = europe ? ['free', 'returns', 'faulty'] : ['free', 'returns', 'replacement', 'genuine']
  return abroad && freeAbove <= 0 ? tiles.slice(1) : tiles
}

/** A shop in Europe may ask for a birth date but not insist on it. */
export const birthDateOptional = (country?: string | null): boolean => isEuropeanStore(country)
