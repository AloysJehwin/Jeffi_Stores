import { useTranslations } from 'next-intl'
import { StatusBadge, ACTIVE_STATUS } from '@/components/admin/kit/status'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

interface Props {
  supplier: {
    name: string
    gstin: string | null
    contact_name: string | null
    phone: string | null
    email: string | null
    payment_terms: number
    po_count: number
    is_active: boolean
    address: string | null
    bank_name: string | null
    account_number: string | null
    ifsc: string | null
    upi_id: string | null
  }
}

function Row({ label, value }: { label: string; value: string | null }) {
  if (!value) return null
  return (
    <div className="flex items-start justify-between gap-4 py-2 border-b border-border-default last:border-0">
      <span className="text-xs font-medium text-foreground-muted flex-shrink-0">{label}</span>
      <span className="text-sm text-foreground text-right break-words min-w-0">{value}</span>
    </div>
  )
}

export default function SupplierMobileDetailBody({ supplier }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const india = useStoreIsIndia()
  return (
    <div className="px-5 py-4">
      <div className="mb-3">
        <StatusBadge status={String(supplier.is_active)} map={ACTIVE_STATUS} label={supplier.is_active ? tc('status.active') : tc('status.inactive')} />
      </div>
      <Row label={india ? 'GSTIN' : t('suppliers.form.taxId')} value={supplier.gstin} />
      <Row label={t('suppliers.mobile.contact')} value={supplier.contact_name} />
      <Row label={t('suppliers.mobile.phone')} value={supplier.phone ? (india ? `+91 ${supplier.phone}` : supplier.phone) : null} />
      <Row label={t('suppliers.mobile.email')} value={supplier.email} />
      <Row label={t('suppliers.mobile.paymentTerms')} value={t('suppliers.mobile.days', { days: supplier.payment_terms })} />
      <Row label={t('suppliers.mobile.purchaseOrders')} value={String(supplier.po_count)} />
      <Row label={t('suppliers.mobile.address')} value={supplier.address} />
      <Row label={t('suppliers.mobile.bank')} value={supplier.bank_name} />
      <Row label={t('suppliers.mobile.account')} value={supplier.account_number} />
      <Row label={india ? 'IFSC' : t('suppliers.form.bic')} value={supplier.ifsc} />
      {india && <Row label="UPI" value={supplier.upi_id} />}
    </div>
  )
}
