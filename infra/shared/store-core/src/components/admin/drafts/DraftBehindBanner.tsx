'use client'

import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate } from '@jeffi/i18n'
import { GitMerge } from 'lucide-react'

interface Behind {
  behind: number
  last: { by: string | null; at: string; draftTitle: string | null; fields: number } | null
}

/** "Live changed since you started this draft" — publishing merges, overlapping fields ask first. */
export default function DraftBehindBanner({ info, siblings = 0, noun }: { info: Behind | null; siblings?: number; noun?: string }) {
  const t = useTranslations('admin.core')
  const locale = useLocale()
  const region = useStoreConfig().region
  if (!info?.behind && !siblings) return null
  const when = info?.last ? formatDate(info.last.at, locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }, region?.timeZone, region?.country) : ''
  const liveChanged = () => {
    const count = info?.behind ?? 0
    const last = info?.last
    if (!last) return t('drafts.behind.changed', { count })
    const name = last.by ?? t('drafts.anotherAdmin')
    return last.draftTitle
      ? t('drafts.behind.changedByTitled', { count, name, title: last.draftTitle, when })
      : t('drafts.behind.changedBy', { count, name, when })
  }
  return (
    <div className="mb-4 flex items-start gap-2 rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:border-sky-700 dark:bg-sky-900/20 dark:text-sky-200">
      <GitMerge className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 break-words">
        {info?.behind ? <p>{liveChanged()}</p> : null}
        {siblings ? (
          <p className={info?.behind ? 'mt-1 text-xs opacity-80' : ''}>
            {t('drafts.behind.siblings', { count: siblings, noun: noun ?? t('drafts.item') })}
          </p>
        ) : null}
      </div>
    </div>
  )
}
