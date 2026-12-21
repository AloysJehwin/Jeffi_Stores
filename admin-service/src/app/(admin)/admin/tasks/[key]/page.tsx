import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import IssuePage from '../_components/issue/IssuePage'

export const dynamic = 'force-dynamic'

// One issue on its own page (the panel's "open full page"); the layout above supplies admin.tasks.

export default async function TaskIssuePage({ params }: { params: Promise<{ key: string }> }) {
  const raw = decodeURIComponent((await params).key)
  const key = /^[a-z][a-z0-9]{1,9}-\d{1,9}$/i.test(raw) ? raw.toUpperCase() : raw
  const [t, host] = await Promise.all([getTranslations('admin.tasks'), getHost()])
  return (
    <PageBody>
      <PageHeader title={key} back={{ href: ap('/admin/tasks?tab=list', host), label: t('issue.page.back') }} />
      <IssuePage issueKey={key} />
    </PageBody>
  )
}
