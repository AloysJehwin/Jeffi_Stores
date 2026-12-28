'use client'

import { ArrowLeft, ExternalLink, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import type { SupportSession } from '@/lib/support/types'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import { HandoffDetails } from './HandoffNote'
import type { SupportBus } from './support-bus'
import SupportOpsPanel from './SupportOpsPanel'
import Ltr from '@/components/ui/Ltr'

/** The inbox's right pane: who the customer is, the assistant's handover note in full, then the operations panel (AI,
 *  orders, quotations, notes). */
export default function SupportInfoPane({ session, bus, onClose }: { session: SupportSession; bus: SupportBus; onClose: () => void }) {
  const t = useTranslations('admin.customers')
  const c = session.customer
  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-surface">
      <div className="flex shrink-0 items-center gap-2 border-b border-border-default bg-surface-secondary px-2 py-2.5">
        <button type="button" onClick={onClose} aria-label={t('support.info.close')} className="flex h-9 max-md:h-control w-9 max-md:w-control items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-elevated">
          <ArrowLeft className="h-5 w-5 lg:hidden" />
          <X className="hidden h-5 w-5 lg:block" />
        </button>
        <h2 className="text-base font-semibold text-foreground">{t('support.info.title')}</h2>
      </div>
      <div className="flex shrink-0 flex-col items-center gap-1 border-b border-border-default px-4 py-4 text-center">
        <WaAvatar name={c.name} colorKey={c.phone ?? c.id ?? session.id} size="lg" />
        <p className="mt-2 max-w-full truncate text-lg font-semibold text-foreground">{c.name}</p>
        {c.phone && <p className="text-sm text-foreground-muted"><Ltr>{c.phone}</Ltr></p>}
        {c.id && (
          <a href={ap(`/admin/customers/${c.id}/view`)} className="mt-1 inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-primary-600 hover:underline dark:text-primary-400">
            {t('support.info.account')} <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
      <HandoffDetails session={session} />
      <SupportOpsPanel sessionId={session.id} session={session} subscribe={bus.subscribe} className="flex-1" />
    </div>
  )
}
