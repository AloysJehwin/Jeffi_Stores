import { useTranslations } from 'next-intl'
import { DraftLockBadge } from '@/components/admin/kit/draft-lock'
import { StatusBadge, ACTIVE_STATUS } from '@/components/admin/kit/status'
import type { DraftLockChip } from '@/lib/client/draft-lock-client'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

interface Props {
  supplier: {
    name: string
    gstin: string | null
    contact_name: string | null
    phone: string | null
    payment_terms: number
    po_count: number
    is_active: boolean
    draft_lock?: DraftLockChip | null
  }
}

export default function SupplierMobileCardBody({ supplier }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const india = useStoreIsIndia()
  const contact = supplier.contact_name || supplier.phone ? `${supplier.contact_name || ''}${supplier.contact_name && supplier.phone ? ' · ' : ''}${supplier.phone ? (india ? `+91 ${supplier.phone}` : supplier.phone) : ''}` : t('suppliers.mobile.noContact')
  return (
    <>
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="min-w-0 text-sm font-semibold text-foreground truncate" title={supplier.name}>{supplier.name}</div>
            <DraftLockBadge lock={supplier.draft_lock} mine={supplier.draft_lock?.mine} />
          </div>
          <div className="text-xs text-foreground-muted font-mono truncate" title={supplier.gstin || undefined}>{supplier.gstin || (india ? t('suppliers.mobile.noGstin') : t('suppliers.mobile.noTaxId'))}</div>
        </div>
        <span className="flex-shrink-0">
          <StatusBadge status={String(supplier.is_active)} map={ACTIVE_STATUS} label={supplier.is_active ? tc('status.active') : tc('status.inactive')} />
        </span>
      </div>
      <div className="flex items-center justify-between text-xs text-foreground-muted">
        <span className="min-w-0 truncate" title={contact}>{contact}</span>
        <span className="flex-shrink-0 ml-2">
          {t('suppliers.mobile.termsAndPos', { days: supplier.payment_terms, count: Number(supplier.po_count) })}
        </span>
      </div>
    </>
  )
}
