'use client'

import { useCallback, type ComponentProps } from 'react'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { ecomHref } from '@/lib/i18n/ecom-paths'

/** A same-site href in the page's language; the console and checkout pages take no prefix. */
export function useEcomHref() {
  const locale = useLocale()
  return useCallback((href: string) => ecomHref(href, locale), [locale])
}

/** next/link for the public ecom pages: keeps the visitor's language in the address. */
export default function EcomLink({ href, ...props }: ComponentProps<typeof Link>) {
  const localize = useEcomHref()
  return <Link href={typeof href === 'string' ? localize(href) : href} {...props} />
}
