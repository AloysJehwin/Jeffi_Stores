'use client'

import { useTranslations } from 'next-intl'

export default function BusinessCatalogClient() {
  const t = useTranslations('business.catalog')
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-foreground">{t('title')}</h1>
      </div>
      <div className="bg-surface-elevated border border-border-default rounded-xl p-8 max-md:px-4 text-center">
        <p className="text-foreground-muted">{t('comingSoon')}</p>
      </div>
    </div>
  )
}
