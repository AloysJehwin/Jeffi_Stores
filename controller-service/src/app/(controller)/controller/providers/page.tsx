import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import ProvidersPage from '@/components/admin/providers/ProvidersPage'
import ProviderTabs from '@controller/components/controller/numbers/ProviderTabs'

export const dynamic = 'force-dynamic'

export default async function ProvidersRoute({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await controllerPageArea('providers')
  const t = await getTranslations('controller.console')
  const { tab: raw } = await searchParams
  const tab = raw === 'overrides' ? 'overrides' : 'platform'
  return (
    <PageBody>
      <PageHeader title={t('nav.providers')} description={t('providers.description')} />
      <ProviderTabs value={tab} />
      <ProvidersPage variant={tab} />
    </PageBody>
  )
}
