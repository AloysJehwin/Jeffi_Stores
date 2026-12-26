import { getTranslations } from 'next-intl/server'
import { getAppRegion, getStoreFormatters } from '@/lib/i18n/store-formatters'
import { readDeletionCode } from '@/lib/catalog/meta-privacy'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('marketing.dataDeletion')
  return { title: t('metaTitle'), robots: { index: false, follow: false } }
}

// Abroad the sentence names no zone and the date carries the store's own (dateStyle cannot take timeZoneName).
const ZONED: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }

// Where Meta's data-deletion callback points the person who asked: the outcome behind their confirmation code.
export default async function MetaDataDeletionPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const [{ code }, t, fmt, region] = await Promise.all([searchParams, getTranslations('marketing.dataDeletion'), getStoreFormatters(), getAppRegion()])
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
              {region.isIndia
                ? t('received', { date: fmt.date(status.at, { dateStyle: 'medium', timeStyle: 'short' }) })
                : t('receivedOn', { date: fmt.date(status.at, ZONED) })}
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
