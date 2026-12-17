import { getTranslations } from 'next-intl/server'
import OfflineRetryButton from '@/components/admin/pwa/OfflineRetryButton'

// Static and data-free: the service worker keeps a copy of it, and it renders with no session.
export default async function OfflinePage() {
  const t = await getTranslations('admin.core')
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-surface p-6 text-center">
      <h1 className="text-xl font-semibold text-foreground">{t('pwa.offline.title')}</h1>
      <p className="max-w-sm text-sm text-foreground-secondary">{t('pwa.offline.body')}</p>
      <OfflineRetryButton label={t('pwa.offline.retry')} />
    </main>
  )
}
