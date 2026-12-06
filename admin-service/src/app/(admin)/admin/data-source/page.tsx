import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import DataSourceClient from './_components/DataSourceClient'
import { resolveImportTenantId, getGsheetStatus } from '@/lib/import/jobs'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default async function DataSourcePage() {
  // The client refetches the status, so a failure here leaves the tab to load it instead of a 500.
  const initialGsheet = await getGsheetStatus(await resolveImportTenantId()).catch(e => {
    console.error('[data-source] status failed', { message: (e as Error)?.message })
    return undefined
  })
  const t = await getTranslations('admin.core')
  return (
    <PageBody>
      <PageHeader title={t('dataSource.title')} description={t('dataSource.description')} />
      <DataSourceClient initialGsheet={initialGsheet} />
    </PageBody>
  )
}
