'use client'

import { forwardRef, type ComponentProps } from 'react'
import Link from 'next/link'
import { announceNavigation } from '@/lib/shared/navigation-start'
import { useLocaleRouting, useLocalizedHref } from './LocaleRouting'

type Props = ComponentProps<typeof Link>

/** next/link that keeps the visitor's language on storefront URLs, and announces the navigation it starts. */
const LocaleLink = forwardRef<HTMLAnchorElement, Props>(function LocaleLink({ href, onNavigate, ...props }, ref) {
  const localize = useLocalizedHref()
  // Shown inside another site, most pages are only looked at once: nothing is fetched ahead.
  const ahead = useLocaleRouting().base ? { prefetch: false } : undefined
  const target = typeof href === 'string' ? localize(href) : href.pathname ? { ...href, pathname: localize(href.pathname) } : href
  const navigate = (e: { preventDefault: () => void }) => {
    let stopped = false
    onNavigate?.({
      preventDefault: () => {
        stopped = true
        e.preventDefault()
      },
    })
    if (!stopped) announceNavigation(typeof target === 'string' ? target : (target.pathname ?? ''))
  }
  return <Link ref={ref} href={target} onNavigate={navigate} {...ahead} {...props} />
})

export default LocaleLink
