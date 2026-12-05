import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { TabLinks } from '@/components/admin/kit/core'
import ProvidersPage from '@/components/admin/providers/ProvidersPage'

export const dynamic = 'force-dynamic'

export default async function ProvidersRoute({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await controllerPageArea('providers')
  const t = await getTranslations('controller.console')
  const tabs = [
    { id: 'platform', label: t('searchTabs.providers.platform'), href: '/providers' },
    { id: 'overrides', label: t('searchTabs.providers.overrides'), href: '/providers?tab=overrides' },
  ] as const
  const { tab: raw } = await searchParams
  const tab = raw === 'overrides' ? 'overrides' : 'platform'
  return (
    <PageBody>
      <PageHeader title={t('nav.providers')} description={t('providers.description')} />
      <TabLinks tabs={tabs} value={tab} replace />
      <ProvidersPage variant={tab} />
    </PageBody>
  )
}
