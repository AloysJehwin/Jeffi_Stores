import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { TabLinks } from '@/components/admin/kit/core'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import ProviderRegistry from '@controller/components/controller/registry/ProviderRegistry'
import { PROVIDER_KINDS, type ProviderKind } from '@controller/lib/provider-registry/model'

export const dynamic = 'force-dynamic'

export default async function ProviderRegistryRoute({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const session = await controllerPageArea('providers')
  const t = await getTranslations('controller.console')
  const { kind: raw } = await searchParams
  const kind: ProviderKind = PROVIDER_KINDS.find(k => k === raw) ?? 'ai'
  const tabs = PROVIDER_KINDS.map(k => ({ id: k, label: t(`providers.registry.kinds.${k}`), href: k === 'ai' ? '/providers/registry' : `/providers/registry?kind=${k}` }))
  return (
    <PageBody>
      <PageHeader title={t('nav.providersRegistry')} description={t('providers.registry.description')} />
      <TabLinks tabs={tabs} value={kind} replace />
      <ProviderRegistry key={kind} kind={kind} canWrite={hasControllerScope(session, 'providers:write')} />
    </PageBody>
  )
}
