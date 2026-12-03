import { DraftLockBadge } from '@/components/admin/kit/draft-lock'
import { StatusBadge, ACTIVE_STATUS } from '@/components/admin/kit/status'
import type { DraftLockChip } from '@/lib/client/draft-lock-client'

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
  const contact = supplier.contact_name || supplier.phone ? `${supplier.contact_name || ''}${supplier.contact_name && supplier.phone ? ' · ' : ''}${supplier.phone ? `+91 ${supplier.phone}` : ''}` : 'No contact'
  return (
    <>
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="min-w-0 text-sm font-semibold text-foreground truncate" title={supplier.name}>{supplier.name}</div>
            <DraftLockBadge lock={supplier.draft_lock} mine={supplier.draft_lock?.mine} />
          </div>
          <div className="text-xs text-foreground-muted font-mono truncate" title={supplier.gstin || undefined}>{supplier.gstin || 'No GSTIN'}</div>
        </div>
        <span className="flex-shrink-0">
          <StatusBadge status={String(supplier.is_active)} map={ACTIVE_STATUS} />
        </span>
      </div>
      <div className="flex items-center justify-between text-xs text-foreground-muted">
        <span className="min-w-0 truncate" title={contact}>{contact}</span>
        <span className="flex-shrink-0 ml-2">
          {supplier.payment_terms}d · {supplier.po_count} PO{supplier.po_count === 1 ? '' : 's'}
        </span>
      </div>
    </>
  )
}
