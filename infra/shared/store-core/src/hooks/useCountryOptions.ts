'use client'

import { useMemo } from 'react'
import { useLocale } from 'next-intl'
import { COUNTRIES } from '@jeffi/i18n'

/** Every country for an AdminSelect: its ISO code, named and sorted in the reader's language. */
export function useCountryOptions(): { value: string; label: string }[] {
  const locale = useLocale()
  return useMemo(() => {
    let display: Intl.DisplayNames | null = null
    try {
      display = new Intl.DisplayNames([locale], { type: 'region' })
    } catch {
      display = null
    }
    return Object.values(COUNTRIES)
      .map(c => ({ value: c.code, label: display?.of(c.code) ?? c.english }))
      .sort((a, b) => a.label.localeCompare(b.label, locale))
  }, [locale])
}
