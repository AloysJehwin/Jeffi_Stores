import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import AdminTasksClient from './AdminTasksClient'
import TasksTabs from './TasksTabs'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default function AdminTasksPage() {
  const t = useTranslations('admin.customers')
  return (
    <PageBody>
      <PageHeader title={t('tasks.title')} description={t('tasks.description')} />
      <Suspense fallback={null}>
        <TasksTabs>
          <AdminTasksClient />
        </TasksTabs>
      </Suspense>
    </PageBody>
  )
}
