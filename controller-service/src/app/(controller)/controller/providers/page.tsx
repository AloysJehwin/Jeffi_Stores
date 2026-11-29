import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { TabLinks } from '@/components/admin/kit/core'
import ProvidersPage from '@/components/admin/providers/ProvidersPage'

export const dynamic = 'force-dynamic'

const TABS = [
  { id: 'platform', label: 'Platform default', href: '/providers' },
  { id: 'overrides', label: 'Store overrides', href: '/providers?tab=overrides' },
] as const

export default async function ProvidersRoute({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await controllerPageArea('providers')
  const { tab: raw } = await searchParams
  const tab = raw === 'overrides' ? 'overrides' : 'platform'
  return (
    <PageBody>
      <PageHeader title="Providers" description="Which providers send SMS and WhatsApp and serve AI by default, and the stores that use their own." />
      <TabLinks tabs={TABS} value={tab} replace />
      <ProvidersPage variant={tab} />
    </PageBody>
  )
}
