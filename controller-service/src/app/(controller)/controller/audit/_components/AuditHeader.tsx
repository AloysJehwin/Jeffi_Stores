import { useTranslations } from 'next-intl'
import { ScrollText } from 'lucide-react'
import { PageHeader } from '@/components/admin/kit/layout'
import { PageIcon } from '@/components/admin/kit/page-icon'

export const AUDIT_COLUMNS = ['When', 'Actor', 'Action', 'Summary', 'Store']

export default function AuditHeader() {
  const t = useTranslations('controller.console')
  return (
    <PageHeader
      title={t('nav.audit')}
      description={t('audit.description')}
      media={
        <PageIcon>
          <ScrollText className="h-5 w-5" />
        </PageIcon>
      }
    />
  )
}
