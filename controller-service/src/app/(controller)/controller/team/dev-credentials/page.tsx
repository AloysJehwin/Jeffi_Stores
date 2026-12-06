import { KeyRound } from 'lucide-react'
import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { TabLinks } from '@/components/admin/kit/core'
import { PageIcon } from '@/components/admin/kit/page-icon'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import { teamTabs } from '../team-text'
import DevCredentialsClient from './DevCredentialsClient'

export const dynamic = 'force-dynamic'

// Gated by its own area, so a developer reaches it without Team & access.
export default async function DevCredentialsPage() {
  const me = await controllerPageArea('devcreds')
  const t = await getTranslations('controller.console')
  return (
    <PageBody>
      <PageHeader
        title={t('devCredentials.title')}
        description={t('devCredentials.description')}
        media={
          <PageIcon>
            <KeyRound className="h-5 w-5" />
          </PageIcon>
        }
      />
      {hasControllerScope(me, 'team:read') && <TabLinks tabs={teamTabs(t)} value="dev-credentials" replace />}
      <DevCredentialsClient userId={me.userId} />
    </PageBody>
  )
}
