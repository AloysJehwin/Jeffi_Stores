import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit'
import DriveBrowser from '@/components/admin/drive/DriveBrowser'
import GoogleWorkspaceButton from '@/components/admin/drive/google/GoogleWorkspaceButton'

export const dynamic = 'force-dynamic'

export default async function DrivePage({ searchParams }: { searchParams: Promise<{ folder?: string; trash?: string; source?: string }> }) {
  const { folder, trash, source } = await searchParams
  const t = await getTranslations('admin.core')
  return (
    <PageBody>
      <PageHeader title={t('drivePage.title')} description={t('drivePage.description')} actions={<GoogleWorkspaceButton />} />
      <DriveBrowser initialFolder={folder ?? 'root'} initialTrash={trash === '1'} initialGoogle={source === 'google'} />
    </PageBody>
  )
}
