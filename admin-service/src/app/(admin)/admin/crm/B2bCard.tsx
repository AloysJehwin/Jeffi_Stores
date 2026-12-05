'use client'

import { useTranslations } from 'next-intl'
import { CompactStat, numStr, rsCompact, pctStr } from '@/components/admin/dashboard/Primitives'
import type { B2b } from '@/lib/shared/crm-insights-shared'

export default function B2bCard({ b2b }: { b2b: B2b }) {
  const t = useTranslations('admin.customers')
  const empty =
    b2b.pendingApprovals === 0 &&
    b2b.openRfqs === 0 &&
    b2b.rfqsInRange === 0 &&
    b2b.openQuotes === 0 &&
    b2b.creditCustomers === 0
  if (empty) return null

  return (
    <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-4">{t('crm.b2b.title')}</h2>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        <CompactStat
          label={t('crm.b2b.pendingApprovals')}
          value={numStr(b2b.pendingApprovals)}
          tone={b2b.pendingApprovals > 0 ? 'text-amber-600 dark:text-amber-400' : undefined}
        />
        <CompactStat label={t('crm.b2b.openRfqs')} value={numStr(b2b.openRfqs)} />
        <CompactStat
          label={t('crm.b2b.rfqConversion')}
          value={pctStr(b2b.conversionRate, 0)}
          sub={t('crm.common.ofCount', { n: numStr(b2b.rfqsConverted), total: numStr(b2b.rfqsInRange) })}
        />
        <CompactStat label={t('crm.b2b.openQuotes')} value={numStr(b2b.openQuotes)} sub={rsCompact(b2b.openQuotesValue)} />
        <CompactStat label={t('crm.b2b.creditCustomers')} value={numStr(b2b.creditCustomers)} />
        <CompactStat label={t('crm.b2b.creditLimit')} value={rsCompact(b2b.creditLimitTotal)} />
        <CompactStat label={t('crm.b2b.creditUsed')} value={rsCompact(b2b.creditUsed)} />
      </div>
    </div>
  )
}
