'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { StatusBadge } from '@/components/admin/kit/status'
import { EmptyState } from '@/components/admin/kit/states'
import { rfqStatus, fmtDay } from '../../_status'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import Ltr from '@/components/ui/Ltr'

interface RfqItem {
  id: string
  rfq_number: string
  status: string
  item_count: string
  created_at: string
  company_name: string | null
  first_name: string
  last_name: string | null
  email: string
  href: string
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2 border-b border-border-default last:border-b-0">
      <span className="text-xs text-foreground-muted flex-shrink-0">{label}</span>
      <span className="text-sm text-foreground text-end break-all">{value}</span>
    </div>
  )
}

export default function BusinessRfqsMobileList({ rfqs }: { rfqs: RfqItem[] }) {
  const router = useRouter()
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const statuses = rfqStatus(t)
  const [selected, setSelected] = useState<RfqItem | null>(null)
  const [actionsOpen, setActionsOpen] = useState(false)

  if (rfqs.length === 0) {
    return <EmptyState title={t('business.rfqs.empty')} />
  }

  const actions = (r: RfqItem): MobileAction[] => [
    { key: 'view', label: t('business.rfqs.view'), onSelect: () => router.push(r.href) },
  ]

  return (
    <div className="space-y-3">
      {rfqs.map(r => (
        <MobileListCard key={r.id} ownId={r.id} ariaLabel={t('business.openItem', { name: r.rfq_number })} onTap={() => setSelected(r)}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-mono text-xs font-semibold text-foreground [overflow-wrap:anywhere]"><Ltr>{r.rfq_number}</Ltr></p>
              <p className="text-sm text-foreground truncate mt-0.5">{r.company_name || '—'}</p>
            </div>
            <StatusBadge status={r.status} map={statuses} />
          </div>
          <div className="mt-2 text-xs text-foreground-secondary">
            {t('business.rfqs.mobileSummary', { count: Number(r.item_count), n: formatNumber(Number(r.item_count)), date: fmtDay(r.created_at, sf) })}
          </div>
        </MobileListCard>
      ))}

      <MobileDetailSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.rfq_number}
        subtitle={selected?.company_name || undefined}
        footer={
          <button
            type="button"
            onClick={() => setActionsOpen(true)}
            className="control-md w-full bg-accent-500 font-semibold text-white hover:bg-accent-600"
          >
            {t('business.actions')}
          </button>
        }
      >
        {selected && (
          <div className="px-5 py-3">
            <Field label={t('business.col.company')} value={selected.company_name || '—'} />
            <Field label={t('business.col.contact')} value={`${selected.first_name} ${selected.last_name || ''}`.trim()} />
            <Field label={t('business.col.email')} value={selected.email} />
            <Field label={t('business.col.items')} value={selected.item_count} />
            <Field label={t('business.col.status')} value={<StatusBadge status={selected.status} map={statuses} />} />
            <Field label={t('business.col.submitted')} value={fmtDay(selected.created_at, sf)} />
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={actionsOpen && !!selected}
        onClose={() => setActionsOpen(false)}
        title={selected?.rfq_number}
        actions={selected ? actions(selected) : []}
      />
    </div>
  )
}
