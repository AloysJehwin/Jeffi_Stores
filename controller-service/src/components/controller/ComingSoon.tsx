import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { EmptyState } from '@/components/admin/kit/states'

export default function ComingSoon({ title, description, body }: { title: string; description: string; body: string }) {
  return (
    <PageBody>
      <PageHeader title={title} description={description} />
      <EmptyState title="Coming soon" body={body} />
    </PageBody>
  )
}
