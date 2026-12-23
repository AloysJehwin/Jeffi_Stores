'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Sparkles } from 'lucide-react'
import { EmptyState, TableSkeleton, badgeCls } from '@/components/admin/kit'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { BankTxnRow } from '@/lib/finance/bank-reconciliation/types'
import { tableWrapCls, theadCls, thCls, thRight } from '../shared'
import { STATUS_TONE, amountCls, amountOf, isCredit, linkHref, rupees, useDay } from './bank-ui'

export function TxnList({ rows, loading, onOpen, showAccount }: { rows: BankTxnRow[] | null; loading: boolean; onOpen: (id: string) => void; showAccount: boolean }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const day = useDay()
  const phone = useIsMobile()
  if (!rows) return loading ? <TableSkeleton rows={8} cols={6} /> : null
  if (!rows.length) return <EmptyState bare title={t('list.empty')} body={t('list.emptyHint')} />

  if (phone) {
    return (
      <div className={`space-y-2 ${loading ? 'opacity-60' : ''}`}>
        {rows.map(r => (
          <div key={r.id} className={`${tableWrapCls} p-3 text-sm`}>
            <button type="button" onClick={() => onOpen(r.id)} className="block w-full space-y-1 text-left">
              <span className="flex items-center justify-between gap-3">
                <span className="text-xs text-foreground-muted">{day(r.txnDate)}</span>
                <span className={`font-semibold tabular-nums ${amountCls(isCredit(r))}`}>
                  {isCredit(r) ? '+' : '−'}
                  {rupees(amountOf(r))}
                </span>
              </span>
              <span className="block text-foreground [overflow-wrap:anywhere]">{r.counterparty || r.description}</span>
              {r.counterparty && <span className="block text-xs text-foreground-muted [overflow-wrap:anywhere]">{r.description}</span>}
            </button>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StatusChip r={r} />
              <Linked r={r} />
            </div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className={`${tableWrapCls} overflow-x-auto ${loading ? 'opacity-60' : ''}`}>
      <table className="w-full text-sm">
        <thead className={theadCls}>
          <tr>
            <th className={thCls}>{t('col.date')}</th>
            <th className={thCls}>{t('col.narration')}</th>
            <th className={thRight}>{t('col.in')}</th>
            <th className={thRight}>{t('col.out')}</th>
            <th className={thCls}>{t('col.status')}</th>
            <th className={thCls}>{t('col.linkedTo')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.id} onClick={() => onOpen(r.id)} className="cursor-pointer border-b border-border-default last:border-0 hover:bg-surface-secondary">
              <td className="whitespace-nowrap px-4 py-2.5 align-top text-foreground-secondary">{day(r.txnDate)}</td>
              <td className="max-w-[28rem] px-4 py-2.5 align-top">
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation()
                    onOpen(r.id)
                  }}
                  className="block max-w-full text-left text-foreground hover:underline"
                >
                  <span className="line-clamp-1 [overflow-wrap:anywhere]">{r.counterparty || r.description}</span>
                </button>
                <span className="line-clamp-1 text-xs text-foreground-muted [overflow-wrap:anywhere]">
                  {[r.counterparty ? r.description : null, r.utr, showAccount ? r.accountLabel : null].filter(Boolean).join(' · ')}
                </span>
              </td>
              <td className="whitespace-nowrap px-4 py-2.5 text-right align-top font-medium tabular-nums text-green-600 dark:text-green-400">{r.creditPaise > 0 ? rupees(r.creditPaise) : ''}</td>
              <td className="whitespace-nowrap px-4 py-2.5 text-right align-top font-medium tabular-nums text-red-600 dark:text-red-400">{r.debitPaise > 0 ? rupees(r.debitPaise) : ''}</td>
              <td className="whitespace-nowrap px-4 py-2.5 align-top">
                <StatusChip r={r} />
              </td>
              <td className="max-w-[16rem] px-4 py-2.5 align-top">
                <Linked r={r} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function StatusChip({ r }: { r: BankTxnRow }) {
  const t = useTranslations('admin.commerce.financial.bank')
  // i18n-keys: admin.commerce.financial.bank.status.*
  return <span className={badgeCls(STATUS_TONE[r.status])}>{t(`status.${r.status}`)}</span>
}

/** The record the line is linked to, its category, or the suggestion waiting for a click. */
function Linked({ r }: { r: BankTxnRow }) {
  const t = useTranslations('admin.commerce.financial.bank')
  if (r.firstLink) {
    const href = linkHref(r.firstLink.href)
    // i18n-keys: admin.commerce.financial.bank.records.*
    const label = `${t(`records.${r.firstLink.type}`)}: ${r.firstLink.label}`
    return (
      <span className="flex min-w-0 items-center gap-1 text-xs">
        {href ? (
          <Link href={href} onClick={e => e.stopPropagation()} className="truncate text-accent-600 hover:underline" title={label}>
            {label}
          </Link>
        ) : (
          <span className="truncate text-foreground-secondary" title={label}>
            {label}
          </span>
        )}
        {r.firstLink.more > 0 && <span className="shrink-0 text-foreground-muted">{t('col.more', { count: r.firstLink.more })}</span>}
      </span>
    )
  }
  if (r.category) {
    // i18n-keys: admin.commerce.financial.bank.categories.*
    return <span className="text-xs text-foreground-secondary">{t(`categories.${r.category}`)}</span>
  }
  const first = r.suggestion?.records[0]
  if (first && r.status === 'suggested') {
    return (
      <span className="flex min-w-0 items-center gap-1 text-xs text-amber-700 dark:text-amber-400" title={first.label}>
        <Sparkles aria-hidden className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{t('list.suggestion', { label: first.label })}</span>
      </span>
    )
  }
  return <span className="text-xs text-foreground-muted">-</span>
}
