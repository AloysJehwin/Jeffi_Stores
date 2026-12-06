import { useTranslations } from 'next-intl'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { EmptyState } from '@/components/admin/kit/states'

export default function ComingSoon({ title, description, body }: { title: string; description: string; body: string }) {
  const t = useTranslations('controller.console')
  return (
    <PageBody>
      <PageHeader title={title} description={description} />
      <EmptyState title={t('comingSoon.title')} body={body} />
    </PageBody>
  )
}
