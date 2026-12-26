import { useTranslations } from 'next-intl'

// The page is static, so its loading screen is the page itself.
export default function Loading() {
  const t = useTranslations('business.catalog')
  return (
    <div className="container mx-auto px-4 py-4 sm:py-6 lg:py-8">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold text-foreground">{t('title')}</h1>
        </div>
        <div className="bg-surface-elevated border border-border-default rounded-xl p-8 max-md:px-4 text-center">
          <p className="text-foreground-muted">{t('comingSoon')}</p>
        </div>
      </div>
    </div>
  )
}
