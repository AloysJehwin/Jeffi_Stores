import { KeyRound } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { TabLinks } from '@/components/admin/kit/core'
import { PageIcon } from '@/components/admin/kit/page-icon'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import { TEAM_TABS } from '../tabs'
import DevCredentialsClient from './DevCredentialsClient'

export const dynamic = 'force-dynamic'

// Gated by its own area, so a developer reaches it without Team & access.
export default async function DevCredentialsPage() {
  const me = await controllerPageArea('devcreds')
  return (
    <PageBody>
      <PageHeader
        title="Dev credentials"
        description="The development credentials a signed-in terminal receives. Only names are shown here: values are never displayed."
        media={
          <PageIcon>
            <KeyRound className="h-5 w-5" />
          </PageIcon>
        }
      />
      {hasControllerScope(me, 'team:read') && <TabLinks tabs={TEAM_TABS} value="dev-credentials" replace />}
      <DevCredentialsClient userId={me.userId} />
    </PageBody>
  )
}
