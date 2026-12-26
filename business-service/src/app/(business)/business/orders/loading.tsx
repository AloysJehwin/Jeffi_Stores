// The page is static, so its loading screen is the page itself.
import { useTranslations } from 'next-intl'

export default function Loading() {
  const t = useTranslations('business')
  return (
    <div className="container mx-auto px-4 py-6 space-y-4">
      <h1 className="text-xl font-bold text-foreground">{t('orders.stub.title')}</h1>
      <div className="bg-surface-elevated border border-border-default rounded-xl p-6 max-md:px-4 sm:p-8 text-center">
        <p className="text-foreground-muted">{t('orders.stub.empty')}</p>
      </div>
    </div>
  )
}
