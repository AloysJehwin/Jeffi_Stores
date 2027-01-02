import { getTranslations } from 'next-intl/server'
import { priceList } from '@jeffi/pricing'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { serviceStates } from '@controller/lib/ecom/service-states'
import { loadKybView } from '@controller/lib/kyb/view'
import PageHeader from '../_components/PageHeader'
import ServicesClient from './ServicesClient'
import { Stagger, StaggerItem } from '../../_ui/motion'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('services.title') }
}

// i18n-keys: controller.ecom.services.flow.*
const FLOW = ['verify', 'add', 'review', 'send'] as const

export default async function ServicesPage() {
  const { owner, tenant } = await loadOwnerContext()
  const [states, kyb] = await Promise.all([serviceStates(tenant), loadKybView(tenant, owner.id).catch(() => null)])
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader eyebrow={t('services.eyebrow')} title={t('services.title')} description={t('services.description', { reviewTime: t('shared.reviewTime') })} />
      <Stagger as="ol" className="mb-6 max-md:mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {FLOW.map((step, i) => (
          <StaggerItem as="li" key={step} className="flex min-w-0 items-start gap-3 rounded-2xl bg-surface-elevated max-md:rounded-xl p-4">
            <span className="org-ink-bg inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold">{i + 1}</span>
            <span className="min-w-0 break-words text-sm text-foreground">{t(`services.flow.${step}`, { reviewTime: t('shared.reviewTime') })}</span>
          </StaggerItem>
        ))}
      </Stagger>
      <ServicesClient states={states} prices={priceList()} kyb={kyb && { services: kyb.services, items: kyb.items }} />
    </>
  )
}
