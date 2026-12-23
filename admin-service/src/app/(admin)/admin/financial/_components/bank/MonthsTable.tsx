'use client'

import { useTranslations } from 'next-intl'
import { Section } from '@/components/admin/kit'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { BankMonthRow } from '@/lib/finance/bank-reconciliation/types'
import { tableWrapCls, theadCls, thCls, thRight } from '../shared'
import { rupees, useMonth } from './bank-ui'

/** Money in and out per month, and what is still unmatched. */
export function MonthsTable({ months }: { months: BankMonthRow[] }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const month = useMonth()
  const phone = useIsMobile()
  const td = 'whitespace-nowrap px-4 py-2.5 text-right tabular-nums'
  return (
    <Section title={t('months.title')}>
      {phone ? (
        <div className="space-y-2">
          {months.map(m => (
            <div key={m.month} className={`${tableWrapCls} p-3 text-sm`}>
              <p className="font-medium text-foreground">{month(m.month)}</p>
              <p className="mt-1 flex justify-between text-xs text-foreground-secondary">
                <span>{t('months.in')}</span>
                <span className="tabular-nums text-green-600 dark:text-green-400">{rupees(m.creditPaise)}</span>
              </p>
              <p className="flex justify-between text-xs text-foreground-secondary">
                <span>{t('months.out')}</span>
                <span className="tabular-nums text-red-600 dark:text-red-400">{rupees(m.debitPaise)}</span>
              </p>
              {(m.unmatchedInPaise > 0 || m.unmatchedOutPaise > 0) && (
                <p className="flex justify-between text-xs text-amber-700 dark:text-amber-400">
                  <span>{t('months.unmatched')}</span>
                  <span className="tabular-nums">
                    {rupees(m.unmatchedInPaise)} / {rupees(m.unmatchedOutPaise)}
                  </span>
                </p>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className={`${tableWrapCls} overflow-x-auto`}>
          <table className="w-full text-sm">
            <thead className={theadCls}>
              <tr>
                <th className={thCls}>{t('months.month')}</th>
                <th className={thRight}>{t('months.in')}</th>
                <th className={thRight}>{t('months.out')}</th>
                <th className={thRight}>{t('months.unmatchedIn')}</th>
                <th className={thRight}>{t('months.unmatchedOut')}</th>
                <th className={thRight}>{t('months.closing')}</th>
              </tr>
            </thead>
            <tbody>
              {months.map(m => (
                <tr key={m.month} className="border-b border-border-default last:border-0">
                  <td className="whitespace-nowrap px-4 py-2.5 text-foreground">{month(m.month)}</td>
                  <td className={`${td} text-green-600 dark:text-green-400`}>{rupees(m.creditPaise)}</td>
                  <td className={`${td} text-red-600 dark:text-red-400`}>{rupees(m.debitPaise)}</td>
                  <td className={`${td} ${m.unmatchedInPaise ? 'text-amber-700 dark:text-amber-400' : 'text-foreground-muted'}`}>{rupees(m.unmatchedInPaise)}</td>
                  <td className={`${td} ${m.unmatchedOutPaise ? 'text-amber-700 dark:text-amber-400' : 'text-foreground-muted'}`}>{rupees(m.unmatchedOutPaise)}</td>
                  <td className={`${td} text-foreground`}>{m.closingPaise != null ? rupees(m.closingPaise) : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}
