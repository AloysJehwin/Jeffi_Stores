'use client'

import { Clock } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { EmptyState } from '@/components/admin/kit/states'
import { LoadingToolbar, PageLoading } from '@/components/admin/kit/skeleton'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { HistoryRowsSkeleton } from './_components/ControlsLoadingParts'

const head = 'flex items-center gap-3 px-4 py-3 border-b border-border-default bg-surface-secondary/50'

export default function Loading() {
  const t = useTranslations('admin.core')
  const india = useStoreIsIndia()
  return (
    <PageLoading
      title={t('controls.title')}
      description={india ? t('controls.description') : t('controls.abroad.description')}
    >
      <section className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden">
        <div className={head}>
          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-accent-500 text-white text-xs font-bold shrink-0">1</span>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground flex-1">{t('controls.filter.title')}</h2>
        </div>
        <div className="p-4">
          <LoadingToolbar filters={4} />
        </div>
      </section>
      <EmptyState
        title={t('controls.empty.title')}
        body={t.rich('controls.empty.example', { b: chunks => <strong>{chunks}</strong> })}
      />
      <div className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden">
        <div className={`${head} justify-between`}>
          <div className="flex items-center gap-3">
            <span className="flex items-center justify-center w-6 h-6 rounded-full bg-surface-secondary text-foreground-secondary shrink-0">
              <Clock className="w-3.5 h-3.5" />
            </span>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('controls.history.title')}</h2>
          </div>
          <span className="text-xs text-foreground-muted">{t('controls.history.refresh')}</span>
        </div>
        <HistoryRowsSkeleton />
      </div>
    </PageLoading>
  )
}
