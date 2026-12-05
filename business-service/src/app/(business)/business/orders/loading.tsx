// The page is static, so its loading screen is the page itself.
import { useTranslations } from 'next-intl'

export default function Loading() {
  const t = useTranslations('business')
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-foreground">{t('orders.stub.title')}</h1>
      <div className="bg-surface-elevated border border-border-default rounded-xl p-8 text-center">
        <p className="text-foreground-muted">{t('orders.stub.empty')}</p>
      </div>
    </div>
  )
}
