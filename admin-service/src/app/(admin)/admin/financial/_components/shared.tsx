'use client'

import { useTranslations } from 'next-intl'
import { formatINR as formatINRBase, formatDate as formatDateBase } from '@/lib/shared/format'
import { Kpi, badgeCls, fieldInputCls, type StatusMap, type Tone } from '@/components/admin/kit'

export type Tab =
  | 'overview'
  | 'receivables'
  | 'payables'
  | 'transactions'
  | 'pl'
  | 'cashflow'
  | 'cod_remittance'
  | 'razorpay'
  | 'marketplaces'
  | 'disputes'
  | 'messaging'
  | 'ai_costs'

export const inputCls = fieldInputCls
export const labelCls = 'block text-xs font-medium text-foreground-secondary mb-1.5'
export const btnPrimary = 'control-md bg-accent-500 text-white font-medium hover:bg-accent-600 transition-colors disabled:opacity-50'
export const btnSecondary = 'control-md border border-border-default bg-surface-elevated text-foreground font-medium hover:bg-surface-secondary transition-colors disabled:opacity-50'

export type T = (key: string, values?: Record<string, string | number>) => string

export const paymentMethodOptions = (t: T) => [
  { value: 'bank_transfer', label: t('financial.payMethod.bankTransfer') },
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: t('financial.payMethod.cash') },
  { value: 'cheque', label: t('financial.payMethod.cheque') },
]

export const formatINR = (n: number) => formatINRBase(n, 0)
export const formatDate = (s: string) => formatDateBase(s, '')

export function agingBadge(bucket: string) {
  const tone = bucket === '0-30' ? 'green' : bucket === '31-60' ? 'amber' : 'red'
  return <span className={badgeCls(tone)}>{tone === 'red' ? '60+' : bucket}d</span>
}

// Receivable/payable settlement statuses (paid | partial | unpaid).
export const settlementStatus = (t: T): StatusMap => ({
  paid: { label: t('financial.settlement.paid'), tone: 'green' },
  partial: { label: t('financial.settlement.partial'), tone: 'amber' },
  unpaid: { label: t('financial.settlement.unpaid'), tone: 'red' },
})

export function StatusBadge({ status }: { status: string }) {
  const t = useTranslations('admin.commerce')
  const hit = settlementStatus(t)[status]
  return <span className={badgeCls(hit?.tone ?? 'red')}>{hit?.label ?? status}</span>
}

const PAYOUT_STATUSES = ['queued', 'pending', 'processing', 'processed', 'rejected', 'cancelled', 'reversed', 'failed']

// i18n-keys: admin.commerce.financial.payoutStatus.*
export const payoutStatusLabel = (t: T, status: string) => (PAYOUT_STATUSES.includes(status) ? t(`financial.payoutStatus.${status}`) : status)

// Status of a past RazorpayX payout (payouts are now recorded manually).
export function payoutBadge(t: T, status?: string | null) {
  if (!status) return <span className="text-xs text-foreground-muted">-</span>
  const tone = status === 'processed' ? 'green' : status === 'failed' || status === 'reversed' ? 'red' : 'amber'
  return <span className={badgeCls(tone)}>{payoutStatusLabel(t, status)}</span>
}

// COD remittance: cod_pending -> cod_collected -> paid (remitted).
export const codTone = (s?: string): Tone => (s === 'cod_pending' ? 'amber' : s === 'cod_collected' ? 'blue' : 'green')

export function SummaryCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <Kpi label={label} value={value} sub={sub} />
}

export const thCls = 'px-4 py-2.5 text-left text-xs font-medium text-foreground-muted whitespace-nowrap'
export const thRight = 'px-4 py-2.5 text-right text-xs font-medium text-foreground-muted whitespace-nowrap'
export const thCenter = 'px-4 py-2.5 text-center text-xs font-medium text-foreground-muted whitespace-nowrap'
export const theadCls = 'border-b border-border-default bg-surface-secondary/50'
export const tableWrapCls = 'rounded-xl border border-border-default bg-surface-elevated'
// Phones: pin the row-action column so it stays on screen while the table scrolls.
export const pinLastCol = 'min-w-0 max-md:[&_td:last-child]:sticky max-md:[&_td:last-child]:right-0 max-md:[&_td:last-child]:bg-surface-elevated max-md:[&_td:last-child]:pl-3'
export const tableWrapClippedCls = `${tableWrapCls} overflow-hidden`
export const pagerBtn = 'control-sm border border-border-default text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40 disabled:cursor-not-allowed transition-colors'
