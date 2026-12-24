import { getLocale, getTranslations } from 'next-intl/server'
import { formatDate } from '@jeffi/i18n'
import { readDeletionCode } from '@/lib/catalog/meta-privacy'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('marketing.dataDeletion')
  return { title: t('metaTitle'), robots: { index: false, follow: false } }
}

// Where Meta's data-deletion callback points the person who asked: the outcome behind their confirmation code.
export default async function MetaDataDeletionPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const [{ code }, t, locale] = await Promise.all([searchParams, getTranslations('marketing.dataDeletion'), getLocale()])
  let status: ReturnType<typeof readDeletionCode> = null
  try {
    status = code ? readDeletionCode(code) : null
  } catch {}

  return (
    <div className="bg-surface min-h-screen">
      <div className="container mx-auto max-w-2xl px-4 py-10 space-y-4">
        <h1 className="ui-heading text-2xl font-bold text-foreground">{t('title')}</h1>
        {status ? (
          <>
            <p className="text-sm text-foreground">
              {t('received', { date: formatDate(status.at, locale, { dateStyle: 'medium', timeStyle: 'short' }) })}
            </p>
            <p className="text-sm text-foreground">
              {status.deleted > 0 ? t('deleted', { count: status.deleted }) : t('nothing')}
            </p>
            <p className="text-xs text-foreground-muted break-all">{t('code', { code: code! })}</p>
          </>
        ) : (
          <p className="text-sm text-foreground">{t('invalid')}</p>
        )}
      </div>
    </div>
  )
}
