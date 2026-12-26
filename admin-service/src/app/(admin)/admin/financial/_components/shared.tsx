'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { formatDate as formatDateBase } from '@/lib/shared/format'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { Kpi, badgeCls, fieldInputCls, type StatusMap, type Tone } from '@/components/admin/kit'

export type Tab =
  | 'overview'
  | 'receivables'
  | 'payables'
  | 'transactions'
  | 'bank'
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

export const paymentMethodOptions = (t: T, india = true) => [
  { value: 'bank_transfer', label: t('financial.payMethod.bankTransfer') },
  ...(india ? [{ value: 'upi', label: 'UPI' }] : []),
  { value: 'cash', label: t('financial.payMethod.cash') },
  { value: 'cheque', label: t('financial.payMethod.cheque') },
]

// The ways money comes in and goes out, as lib/finance/money-in.ts names them.
const payWays = (t: T): Record<string, [label: string, color: string]> => ({
  bank_transfer: [t('financial.txnMethod.bankTransfer'), 'rgb(59 130 246)'],
  manual_method: [t('manualPay.txnMethod'), 'rgb(20 184 166)'],
  upi: ['UPI', 'rgb(16 185 129)'],
  cash: [t('financial.payMethod.cash'), 'rgb(234 179 8)'],
  cheque: [t('financial.payMethod.cheque'), 'rgb(168 85 247)'],
  card: [t('financial.method.card'), 'rgb(236 72 153)'],
  online: [t('financial.txnMethod.online'), 'rgb(14 165 233)'],
  cod: [t('financial.method.cod'), 'rgb(249 115 22)'],
  marketplace: [t('financial.col.marketplace'), 'rgb(132 204 22)'],
  credit: [t('invoices.paymentModes.credit'), 'rgb(100 116 139)'],
  wallet: [t('financial.txnMethod.wallet'), 'rgb(148 163 184)'],
  unknown: [t('financial.txnMethod.unknown'), 'rgb(148 163 184)'],
})

/** A way of paying with its name and its colour in a chart, the same in the Overview and Transactions. */
export function payWay(t: T, way: string): { label: string; color: string } {
  const [label, color] = payWays(t)[way] ?? [way.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()), 'rgb(148 163 184)']
  return { label, color }
}

/** Whole amounts in the store's currency (whole rupees in India, as before). */
export function useWholeMoney() {
  const f = useStoreFormatters()
  return useCallback((n: number) => f.money(n, { fractionDigits: 0 }), [f])
}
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

export const thCls = 'px-4 py-2.5 text-start text-xs font-medium text-foreground-muted whitespace-nowrap'
export const thRight = 'px-4 py-2.5 text-end text-xs font-medium text-foreground-muted whitespace-nowrap'
export const thCenter = 'px-4 py-2.5 text-center text-xs font-medium text-foreground-muted whitespace-nowrap'
export const theadCls = 'border-b border-border-default bg-surface-secondary/50'
export const tableWrapCls = 'rounded-xl border border-border-default bg-surface-elevated'
export const tableWrapClippedCls = `${tableWrapCls} overflow-hidden`
export const pagerBtn = 'control-sm border border-border-default text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40 disabled:cursor-not-allowed transition-colors'
