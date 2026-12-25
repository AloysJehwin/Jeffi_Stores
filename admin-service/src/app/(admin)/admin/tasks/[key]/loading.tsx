import { useTranslations } from 'next-intl'
import { LoadingLines, PageLoading, Sk } from '@/components/admin/kit/skeleton'

// The issue page's placeholder, on the same white card: title, the main column's sections and the details column.

export default function Loading() {
  const t = useTranslations('admin.tasks')
  return (
    <PageLoading back={t('issue.page.back')}>
      <div className="space-y-5 max-md:space-y-4 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-6">
        <Sk className="h-7 w-2/3 max-w-xl" />
        <div className="grid grid-cols-1 gap-6 max-md:gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 space-y-7 lg:order-1">
            {([['issue.field.description', 3], ['issue.subtasks.title', 2], ['issue.activity.title', 5]] as const).map(([key, lines]) => (
              <div key={key} className="space-y-3">
                <h3 className="text-sm font-semibold text-foreground">{t(key)}</h3>
                <LoadingLines lines={lines} />
              </div>
            ))}
          </div>
          <div className="min-w-0 space-y-4 rounded-xl border border-border-default p-4 lg:order-2">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="space-y-1.5">
                <Sk className="h-2.5 w-16" />
                <Sk className="h-7 w-full" />
              </div>
            ))}
            <LoadingLines lines={2} />
          </div>
        </div>
      </div>
    </PageLoading>
  )
}
