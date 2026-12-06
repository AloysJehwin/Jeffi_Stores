'use client'

import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { codeLabel } from '@/lib/i18n/code-label'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import type { AdminSubscriptionCycle } from '@/lib/queries/subscriptions'
import { formatters } from '../_status'

export type CycleRow = AdminSubscriptionCycle & { orderHref: string | null }

// The subscription's charged cycles, 10 at a time.
export default function SubscriptionCycles({ cycles }: { cycles: CycleRow[] }) {
  const { shown, pager } = usePagedRows(cycles)
  const t = useTranslations('admin.commerce')
  const { inr, fmtDate } = formatters(useLocale())
  const th = 'px-4 sm:px-5 py-2.5 text-left text-xs font-medium'
  return (
    <>
      <div className="overflow-x-auto">
        <table className="table-stack w-full text-sm">
          <thead>
            <tr className="border-y border-border-default bg-surface-secondary/50 text-xs text-foreground-muted">
              <th className={th}>{t('subscriptions.cols.cycle')}</th>
              <th className={th}>{t('subscriptions.cols.charged')}</th>
              <th className="px-4 sm:px-5 py-2.5 text-right text-xs font-medium">{t('subscriptions.cols.amount')}</th>
              <th className={th}>{t('subscriptions.cols.payment')}</th>
              <th className={th}>{t('subscriptions.cols.order')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(c => (
              <tr key={c.id} className="border-b border-border-default/60 last:border-0">
                <td className="px-4 sm:px-5 py-2.5">#{c.cycleNumber}</td>
                <td data-label={t('subscriptions.cols.charged')} className="px-4 sm:px-5 py-2.5">{fmtDate(c.createdAt)}</td>
                <td data-label={t('subscriptions.cols.amount')} className="px-4 sm:px-5 py-2.5 text-right tabular-nums">{inr(c.amount)}</td>
                <td data-label={t('subscriptions.cols.payment')} className="px-4 sm:px-5 py-2.5 font-mono text-xs">{c.razorpayPaymentId}</td>
                <td data-label={t('subscriptions.cols.order')} className="px-4 sm:px-5 py-2.5">
                  {c.order && c.orderHref ? (
                    <Link href={c.orderHref} className="text-accent-500 hover:underline">
                      {c.order.orderNumber}
                    </Link>
                  ) : (
                    <span className="text-foreground-muted">{codeLabel(t, 'orders.paymentStatus', c.status)}</span>
                  )}
                  {c.order && <span className="ml-2 text-xs text-foreground-muted">{codeLabel(t, 'orders.status', c.order.status)}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager control={pager} noun={t('subscriptions.detail.cyclesNoun')} className="px-4 sm:px-5 pb-3" />
    </>
  )
}
