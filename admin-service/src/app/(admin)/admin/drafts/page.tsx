import { getTranslations } from 'next-intl/server'
import MyDrafts from '@/components/admin/drafts/MyDrafts'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'

export const dynamic = 'force-dynamic'

// Every draft the admin holds and the draft requests they sent or were asked; list pages keep their own Drafts tabs.
export default async function MyDraftsPage() {
  const t = await getTranslations('admin.core')
  return (
    <PageBody>
      <PageHeader title={t('draftsPage.title')} description={t('draftsPage.description')} />
      <MyDrafts />
    </PageBody>
  )
}
