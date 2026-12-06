import { useTranslations } from 'next-intl'
import { FileText, MessageSquare } from 'lucide-react'
import type { ApiService, ServiceState } from '@controller/lib/ecom/service-states'
import { EmptyState } from '../_components/EmptyState'

/** The Messaging or Documents page of a workspace without that service: where it stands, and Services as the way on. */
// i18n-keys: controller.ecom.shared.serviceName.*
export default function ServiceNotOn({ service, state }: { service: ApiService; state: ServiceState }) {
  const t = useTranslations('controller.ecom')
  const name = t(`shared.serviceName.${service}`)
  const reviewTime = t('shared.reviewTime')
  const copy =
    state.status === 'pending'
      ? { title: t('services.notOn.pendingTitle', { name }), body: t('services.notOn.pendingBody', { reviewTime }), label: t('services.notOn.see') }
      : state.status === 'rejected'
        ? { title: t('services.notOn.rejectedTitle', { name }), body: state.note || t('services.notOn.rejectedBody'), label: t('services.notOn.requestAgain') }
        : { title: t('services.notOn.offTitle', { name }), body: t('services.notOn.offBody', { reviewTime }), label: t('services.add', { name }) }
  return (
    <EmptyState icon={service === 'messaging' ? MessageSquare : FileText} title={copy.title} action={{ href: '/dashboard/services', label: copy.label }}>
      {copy.body}
    </EmptyState>
  )
}
