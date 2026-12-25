'use client'

import { useTranslations } from 'next-intl'
import { Banner, Field, Fields, count } from '@/components/admin/kit'
import type { StatementPreview } from '@/lib/finance/bank-reconciliation/imports'
import { amountCls, rupees, useDay } from './bank-ui'

/** What the statement holds before anything is saved: bank, account, period, counts, overlaps and the first lines. */
export function UploadPreview({ p }: { p: StatementPreview }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const day = useDay()
  return (
    <div className="space-y-4">
      {p.alreadyImported && <Banner ok={false}>{t('upload.already', { date: day(p.alreadyImported.importedAt.slice(0, 10)) })}</Banner>}
      <Fields cols={2}>
        <Field label={t('upload.detected')} value={p.bank.name} hint={p.format} />
        <Field label={t('upload.accountNo')} value={p.accountMasked} hint={p.ifsc ?? undefined} mono />
        <Field label={t('upload.period')} value={p.periodFrom && p.periodTo ? t('upload.periodValue', { from: day(p.periodFrom), to: day(p.periodTo) }) : null} />
        <Field label={t('upload.willGo')} value={p.account?.label ?? t('upload.newAccount')} />
        <Field label={t('upload.lines')} value={t('upload.linesValue', { credits: count(p.credits), debits: count(p.debits) })} />
        <Field label={t('upload.totals')} value={t('upload.totalsValue', { in: rupees(p.creditPaise), out: rupees(p.debitPaise) })} />
        {(p.openingBalancePaise != null || p.closingBalancePaise != null) && (
          <Field label={t('upload.balances')} value={t('upload.balancesValue', { opening: rupees(p.openingBalancePaise), closing: rupees(p.closingBalancePaise) })} span={2} />
        )}
      </Fields>
      {p.duplicates > 0 && <p className="text-sm text-foreground-secondary">{t('upload.duplicates', { count: p.duplicates })}</p>}
      {p.skipped > 0 && <p className="text-sm text-amber-700 dark:text-amber-400">{t('upload.skipped', { count: p.skipped })}</p>}
      {p.warnings.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-foreground-secondary">{t('upload.warnings')}</p>
          <ul className="list-disc space-y-0.5 ps-5 text-xs text-foreground-muted">
            {p.warnings.map((w, i) => (
              <li key={i} className="[overflow-wrap:anywhere]">
                {w}
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.sample.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-foreground-secondary">{t('upload.sample')}</p>
          <ul className="divide-y divide-border-default rounded-lg border border-border-default text-xs">
            {p.sample.map((l, i) => (
              <li key={i} className="flex items-start gap-3 px-3 py-2">
                <span className="w-20 shrink-0 text-foreground-muted">{day(l.txnDate)}</span>
                <span className="min-w-0 flex-1 truncate text-foreground" title={l.description}>
                  {l.description}
                </span>
                <span className={`shrink-0 tabular-nums ${amountCls(l.creditPaise > 0)}`}>{rupees(l.creditPaise > 0 ? l.creditPaise : l.debitPaise)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
