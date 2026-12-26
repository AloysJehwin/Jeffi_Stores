'use client'

// The store's change of an order's items waiting for the customer: the lines before and after, what it means for the money,
// Confirm and Decline. The shop's and the business portal's order pages; each page sends the answer itself.
import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ownWayText } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

export interface PendingOrderChange {
  id: string
  status: string
  settlement_type: 'refund' | 'collect' | 'cod_adjust' | 'none'
  net_diff: string | number
  old_total?: string | number
  new_total: string | number
  /** Not paid yet: they pay new_total instead of old_total. */
  unpaid?: boolean
  lines: Array<{
    action: 'switch' | 'remove' | 'quantity'
    old: { name: string; quantity: number; unit: string | null }
    new: { productName: string; quantity: number; unit: string | null; total: number } | null
  }> | null
}

const bold = (chunks: ReactNode) => <strong>{chunks}</strong>
const struck = (chunks: ReactNode) => <bdi className="line-through">{chunks}</bdi>
const becomes = <span aria-hidden className="inline-block rtl:-scale-x-100">→</span>
const qty = (q: number, u: string | null) => `${q}${u ? ` ${u}` : ''}`

export default function OrderChangeCard({
  change: a,
  busy,
  onConfirm,
  onDecline,
  payment,
}: {
  change: PendingOrderChange
  busy: boolean
  onConfirm: (id: string) => void
  onDecline: (id: string) => void
  /** How to pay an extra, shown when there is one to pay. */
  payment?: ReactNode
}) {
  const t = useTranslations('account')
  const locale = useLocale()
  const f = useStoreFormatters()
  const amt = f.money(Math.abs(Number(a.net_diff)))
  return (
    <div className="bg-orange-50 dark:bg-orange-900/30 border border-orange-200 dark:border-orange-800 rounded-lg p-4">
      <h3 className="ui-heading font-semibold text-foreground">
        {a.status === 'awaiting_payment' ? t('orderDetail.adjustment.awaitingPayment') : t('orderDetail.adjustment.needsApproval')}
      </h3>
      <ul className="mt-2 space-y-1 text-sm text-foreground-secondary">
        {(a.lines || []).map((l, i) => (
          <li key={i}>
            {l.action === 'remove' ? (
              t.rich('orderDetail.adjustment.removeLine', { name: l.old.name, quantity: ownWayText(qty(l.old.quantity, l.old.unit), locale), s: struck })
            ) : l.action === 'quantity' ? (
              <><bdi>{l.old.name}</bdi>: <bdi>{qty(l.old.quantity, l.old.unit)}</bdi> {becomes} <strong><bdi>{qty(l.new!.quantity, l.new!.unit)}</bdi></strong></>
            ) : (
              <>{struck(l.old.name)} {becomes} <strong><bdi>{l.new!.productName}</bdi></strong> (<bdi>{qty(l.new!.quantity, l.new!.unit)}</bdi>)</>
            )}
          </li>
        ))}
      </ul>
      <p className="text-sm mt-2">
        {a.settlement_type === 'refund' ? t.rich('orderDetail.settlement.refund', { amount: amt, b: bold })
          : a.settlement_type === 'collect' ? t.rich('orderDetail.settlement.collect', { amount: amt, b: bold })
          : a.settlement_type === 'cod_adjust' ? t.rich('orderDetail.settlement.codTotal', { amount: f.money(Number(a.new_total)), b: bold })
          : a.unpaid && Number(a.old_total) !== Number(a.new_total)
            ? t.rich('orderDetail.settlement.unpaidPays', { amount: f.money(Number(a.new_total)), before: f.money(Number(a.old_total)), b: bold })
            : t('orderDetail.settlement.nonePay')}
      </p>
      {a.settlement_type === 'collect' && payment && <div className="mt-3 max-w-md">{payment}</div>}
      <div className="flex flex-wrap gap-2 mt-3">
        <button onClick={() => onConfirm(a.id)} disabled={busy}
          className="ui-btn px-4 py-2 max-md:min-h-control text-sm font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg disabled:opacity-50">
          {busy ? t('orderDetail.processingShort') : a.settlement_type === 'collect' ? t('orderDetail.adjustment.confirmAndPay', { amount: amt }) : t('orderDetail.adjustment.confirm')}
        </button>
        <button onClick={() => onDecline(a.id)} disabled={busy}
          className="px-4 py-2 max-md:min-h-control text-sm text-foreground-muted hover:text-foreground disabled:opacity-50">
          {t('orderDetail.decline')}
        </button>
      </div>
    </div>
  )
}
