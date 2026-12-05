'use client'

import { forwardRef, type ComponentProps } from 'react'
import Link from 'next/link'
import { useLocalizedHref } from './LocaleRouting'

/** next/link that keeps the visitor's language on storefront URLs. */
const LocaleLink = forwardRef<HTMLAnchorElement, ComponentProps<typeof Link>>(function LocaleLink({ href, ...props }, ref) {
  const localize = useLocalizedHref()
  const target = typeof href === 'string' ? localize(href) : href.pathname ? { ...href, pathname: localize(href.pathname) } : href
  return <Link ref={ref} href={target} {...props} />
})

export default LocaleLink
