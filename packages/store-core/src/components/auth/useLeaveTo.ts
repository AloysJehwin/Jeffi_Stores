'use client'

import { useCallback, useState } from 'react'
import { useLocaleRouter, useLocalizedHref } from '@/components/i18n/LocaleRouting'

/** Navigate away after a successful sign-in and keep `leaving` true until the next page replaces this one. */
export function useLeaveTo() {
  const router = useLocaleRouter()
  const localize = useLocalizedHref()
  const [leaving, setLeaving] = useState(false)
  const go = useCallback(
    (href: string, how: 'push' | 'replace' | 'hard' = 'push') => {
      setLeaving(true)
      if (how === 'hard') window.location.href = localize(href)
      else if (how === 'replace') router.replace(href)
      else router.push(href)
    },
    [router, localize]
  )
  return { leaving, go }
}
