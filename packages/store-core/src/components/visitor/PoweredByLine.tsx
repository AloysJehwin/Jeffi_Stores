'use client'

import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { poweredByHref } from '@/lib/branding/powered-by'

/**
 * The "Made with Jeffi Commerce" link under a store's footer, whichever footer it has (built-in, theme or AI-written).
 * Nothing when the plan or the store's Site controls switch hides it. Link shape: lib/branding/powered-by.ts.
 */
export default function PoweredByLine({
  className = 'bg-surface px-4 pb-3 pt-1 text-center text-[11px] sm:text-xs text-foreground-muted',
  linkClassName = 'inline-flex min-h-[24px] max-md:relative max-md:hit-44 items-center opacity-80 hover:opacity-100 hover:underline',
}: {
  className?: string
  linkClassName?: string
}) {
  const { flags, slug, ecomOrigin } = useStoreConfig()
  const locale = useLocale()
  const t = useTranslations('storefront.chrome')
  if (!flags.poweredBy) return null
  return (
    <p className={className} data-powered-by="">
      <a
        href={poweredByHref({ surface: 'store', slug: slug ?? 'flagship', locale, origin: ecomOrigin })}
        target="_blank"
        rel="nofollow noopener"
        className={linkClassName}
      >
        {t('footer.poweredBy')}
      </a>
    </p>
  )
}
