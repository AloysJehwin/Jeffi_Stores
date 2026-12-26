import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import AdminTasksClient from './AdminTasksClient'
import TasksTabs from './TasksTabs'
import NewTaskAction from './_components/NewTaskAction'
import DashboardSettingsAction from './_components/dashboard/DashboardSettingsAction'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default function AdminTasksPage() {
  const t = useTranslations('admin.tasks')
  return (
    <PageBody>
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <Suspense fallback={null}>
            <NewTaskAction />
            <DashboardSettingsAction />
          </Suspense>
        }
      />
      <Suspense fallback={null}>
        <TasksTabs>
          <AdminTasksClient />
        </TasksTabs>
      </Suspense>
    </PageBody>
  )
}
