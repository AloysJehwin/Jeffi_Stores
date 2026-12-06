'use client'

import { useLocale, useTranslations } from 'next-intl'
import { normUnit } from '@/lib/catalog/selling-unit'

/** A store's unit word in the visitor's language. Symbols (kg, m, L), unknown words and English show as written. */
export function useUnitWord() {
  const t = useTranslations('ui.units')
  const locale = useLocale()
  return (unit: string | null | undefined): string => {
    if (!unit || locale === 'en') return unit ?? ''
    const key = normUnit(unit)
    // i18n-keys: ui.units.*
    return /^[a-z]+$/.test(key) && t.has(key) ? t(key) : unit
  }
}

/** "m2" shows as m². */
export default function UnitLabel({ label }: { label: string | null | undefined }) {
  const word = useUnitWord()
  if (!label) return null
  const match = label.match(/^(.+?)2$/)
  if (match)
    return (
      <>
        {match[1]}
        <sup>2</sup>
      </>
    )
  return <>{word(label)}</>
}
