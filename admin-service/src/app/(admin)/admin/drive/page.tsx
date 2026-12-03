import { PageBody, PageHeader } from '@/components/admin/kit'
import DriveBrowser from '@/components/admin/drive/DriveBrowser'
import GoogleWorkspaceButton from '@/components/admin/drive/google/GoogleWorkspaceButton'

export const dynamic = 'force-dynamic'

export default async function DrivePage({ searchParams }: { searchParams: Promise<{ folder?: string; trash?: string; source?: string }> }) {
  const { folder, trash, source } = await searchParams
  return (
    <PageBody>
      <PageHeader title="Drive" description="Private files for your team: folders, sharing, and the public gallery. Chat and assistant attachments land here too." actions={<GoogleWorkspaceButton />} />
      <DriveBrowser initialFolder={folder ?? 'root'} initialTrash={trash === '1'} initialGoogle={source === 'google'} />
    </PageBody>
  )
}
