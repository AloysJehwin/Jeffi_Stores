'use client'

import { useTranslations } from 'next-intl'
import { Check, FileText, MessageSquare } from 'lucide-react'
import type { ApiService, ServiceState } from '@controller/lib/ecom/service-states'
import { EmptyState } from '../_components/EmptyState'
import { DOCUMENT_POINT_KEYS, DOCUMENT_POINT_KEYS_ABROAD, MESSAGING_POINT_KEYS } from '../../_ui/service-previews'
import { Reveal, Stagger, StaggerItem } from '../../_ui/motion'
import { useIndiaStore } from '@controller/components/ecom/StoreRegion'

/** The Messaging or Documents page of a workspace without that service: where it stands, and Services as the way on. */
// i18n-keys: controller.ecom.shared.serviceName.*
// i18n-keys: controller.ecom.site.apiPoints.*
export default function ServiceNotOn({ service, state }: { service: ApiService; state: ServiceState }) {
  const t = useTranslations('controller.ecom')
  const india = useIndiaStore()
  const name = t(`shared.serviceName.${service}`)
  const reviewTime = t('shared.reviewTime')
  const copy =
    state.status === 'pending'
      ? { title: t('services.notOn.pendingTitle', { name }), body: t('services.notOn.pendingBody', { reviewTime }), label: t('services.notOn.see') }
      : state.status === 'rejected'
        ? { title: t('services.notOn.rejectedTitle', { name }), body: state.note || t('services.notOn.rejectedBody'), label: t('services.notOn.requestAgain') }
        : { title: t('services.notOn.offTitle', { name }), body: t('services.notOn.offBody', { reviewTime }), label: t('services.add', { name }) }
  return (
    <div className="space-y-3 max-md:space-y-4">
      <Reveal>
        <EmptyState icon={service === 'messaging' ? MessageSquare : FileText} title={copy.title} action={{ href: '/dashboard/services', label: copy.label }}>
          {copy.body}
        </EmptyState>
      </Reveal>
      <Stagger as="ul" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {(service === 'messaging' ? MESSAGING_POINT_KEYS : india ? DOCUMENT_POINT_KEYS : DOCUMENT_POINT_KEYS_ABROAD).map(key => (
          <StaggerItem as="li" key={key} className="flex min-w-0 gap-2 rounded-2xl max-md:rounded-xl bg-surface-elevated px-4 py-3 text-sm text-foreground">
            <Check className="org-accent-text mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{t(key)}</span>
          </StaggerItem>
        ))}
      </Stagger>
    </div>
  )
}
