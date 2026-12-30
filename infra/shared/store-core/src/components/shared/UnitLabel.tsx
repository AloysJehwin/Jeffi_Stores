'use client'

import { useLocale, useTranslations } from 'next-intl'
import { unitWords } from '@/lib/catalog/unit-words'

/** A store's unit word in the visitor's language (unitWords). */
export function useUnitWord() {
  return unitWords(useTranslations('ui.units'), useLocale())
}

/** A unit label as the shopper reads it: m2 shows as m², "Pack of 12" as typed (unitSymbol). */
export default function UnitLabel({ label, dimension }: { label: string | null | undefined; dimension?: string | null }) {
  const word = useUnitWord()
  if (!label) return null
  return <>{word(label, dimension)}</>
}
