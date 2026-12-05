import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import CentralProviders from '@controller/components/controller/CentralProviders'

export const dynamic = 'force-dynamic'

export default async function CentralProvidersRoute() {
  const session = await controllerPageArea('providers')
  const t = await getTranslations('controller.console')
  return (
    <PageBody>
      <PageHeader
        title={t('nav.providersCentral')}
        description={t('providers.centralDescription')}
      />
      <CentralProviders canWrite={hasControllerScope(session, 'providers:write')} />
    </PageBody>
  )
}
