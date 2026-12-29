'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { StatusBadge } from '@/components/admin/kit/status'
import { EmptyState } from '@/components/admin/kit/states'
import { approvalStatus, fmtDay } from '../../_status'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import Ltr from '@/components/ui/Ltr'

interface BusinessCustomerItem {
  user_id: string
  email: string
  first_name: string
  last_name: string | null
  company_name: string
  gst_number: string
  industry: string
  approval_status: string
  created_at: string
  href: string
}

function Field({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2 border-b border-border-default last:border-b-0">
      <span className="text-xs text-foreground-muted flex-shrink-0">{label}</span>
      <span className={`text-sm text-foreground text-end break-all ${mono ? 'font-mono text-xs' : ''}`}>{value}</span>
    </div>
  )
}

export default function BusinessCustomersMobileList({ customers }: { customers: BusinessCustomerItem[] }) {
  const t = useTranslations('admin.customers')
  const india = useStoreIsIndia()
  const sf = useStoreFormatters()
  const router = useRouter()
  const [selected, setSelected] = useState<BusinessCustomerItem | null>(null)
  const [actionsOpen, setActionsOpen] = useState(false)

  if (customers.length === 0) {
    return <EmptyState title={t('business.customers.empty')} />
  }

  const actions = (c: BusinessCustomerItem): MobileAction[] => [
    { key: 'view', label: t('business.customers.view'), onSelect: () => router.push(c.href) },
  ]

  return (
    <div className="space-y-3">
      {customers.map(c => (
        <MobileListCard key={c.user_id} ownId={c.user_id} ariaLabel={t('business.openItem', { name: c.company_name })} onTap={() => setSelected(c)}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-medium text-foreground truncate">{c.company_name}</p>
              <p className="text-xs text-foreground-muted truncate mt-0.5">
                {c.first_name} {c.last_name || ''}
              </p>
            </div>
            <StatusBadge status={c.approval_status} map={approvalStatus(t)} />
          </div>
          <div className="mt-2 text-xs text-foreground-secondary truncate"><Ltr>{c.email}</Ltr></div>
        </MobileListCard>
      ))}

      <MobileDetailSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.company_name}
        subtitle={selected ? `${selected.first_name} ${selected.last_name || ''}`.trim() : undefined}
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
            <Field label={t('business.col.email')} value={selected.email} />
            <Field label={india ? t('business.col.gst') : t('business.abroad.taxId')} mono value={selected.gst_number} />
            <Field label={t('business.col.industry')} value={selected.industry} />
            <Field label={t('business.col.status')} value={<StatusBadge status={selected.approval_status} map={approvalStatus(t)} />} />
            <Field label={t('business.col.joined')} value={fmtDay(selected.created_at, sf)} />
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={actionsOpen && !!selected}
        onClose={() => setActionsOpen(false)}
        title={selected?.company_name}
        actions={selected ? actions(selected) : []}
      />
    </div>
  )
}
