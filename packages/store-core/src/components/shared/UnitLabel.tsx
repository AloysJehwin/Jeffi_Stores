'use client'

import { useLocale, useTranslations } from 'next-intl'
import { isUnitSymbol, unitSymbol } from '@jeffi/api-contracts'
import { normUnit } from '@/lib/catalog/selling-unit'

/** A store's unit word in the visitor's language. Symbols (kg, m, m², L), unknown words and English show as written. */
export function useUnitWord() {
  const t = useTranslations('ui.units')
  const locale = useLocale()
  return (unit: string | null | undefined, dimension?: string | null): string => {
    if (isUnitSymbol(unit, dimension)) return unitSymbol(unit, dimension)
    if (!unit || locale === 'en') return unit ?? ''
    const key = normUnit(unit)
    // i18n-keys: ui.units.*
    return /^[a-z]+$/.test(key) && t.has(key) ? t(key) : unit
  }
}

/** A unit label as the shopper reads it: m2 shows as m², "Pack of 12" as typed (unitSymbol). */
export default function UnitLabel({ label, dimension }: { label: string | null | undefined; dimension?: string | null }) {
  const word = useUnitWord()
  if (!label) return null
  return <>{word(label, dimension)}</>
}
