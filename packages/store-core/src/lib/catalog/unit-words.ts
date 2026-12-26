import type { UnitWord } from '@jeffi/api-contracts/src/sold-as'
import { isUnitSymbol, normUnit, unitSymbol } from '@jeffi/api-contracts/src/unit-symbol'

/** A store's unit word in the visitor's language (`t`: ui.units). Symbols (kg, m, m², L), unknown words and English show as written. */
export function unitWords(t: { (key: string): string; has(key: string): boolean }, locale: string): UnitWord {
  return (unit, dimension) => {
    if (isUnitSymbol(unit, dimension)) return unitSymbol(unit, dimension)
    if (!unit || locale === 'en') return unit ?? ''
    const key = normUnit(unit)
    // i18n-keys: ui.units.*
    return /^[a-z]+$/.test(key) && t.has(key) ? t(key) : unit
  }
}
