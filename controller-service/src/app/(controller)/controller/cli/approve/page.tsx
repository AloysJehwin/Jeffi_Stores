import { Terminal } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { PageIcon } from '@/components/admin/kit/page-icon'
import ApproveClient from './ApproveClient'

export const dynamic = 'force-dynamic'

// infra/scripts/team-env.mjs login opens this page. Any signed-in member; the code is typed here, never taken from the URL.
export default function ApproveTerminalPage() {
  const t = useTranslations('controller.console')
  return (
    <PageBody>
      <PageHeader
        title={t('cli.title')}
        description={t('cli.description')}
        media={
          <PageIcon>
            <Terminal className="h-5 w-5" />
          </PageIcon>
        }
      />
      <ApproveClient />
    </PageBody>
  )
}
