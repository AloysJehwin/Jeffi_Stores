import MyDrafts from '@/components/admin/drafts/MyDrafts'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'

export const dynamic = 'force-dynamic'

// Every draft the admin holds and the draft requests they sent or were asked; list pages keep their own Drafts tabs.
export default function MyDraftsPage() {
  return (
    <PageBody>
      <PageHeader title="My drafts" description="Drafts you hold, and requests to hand one over" />
      <MyDrafts />
    </PageBody>
  )
}
