import { useTranslations } from 'next-intl'
import { LoadingLines, LoadingSection, PageLoading, Sk } from '@/components/admin/kit/skeleton'

// The issue page's placeholder: title, the main column's sections and the details column.

export default function Loading() {
  const t = useTranslations('admin.tasks')
  return (
    <PageLoading back={t('issue.page.back')}>
      <div className="space-y-5">
        <Sk className="h-7 w-2/3 max-w-xl" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 space-y-4 lg:order-1">
            <LoadingSection title={t('issue.field.description')} lines={3} />
            <LoadingSection title={t('issue.subtasks.title')} lines={2} />
            <LoadingSection title={t('issue.activity.title')} lines={5} />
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
