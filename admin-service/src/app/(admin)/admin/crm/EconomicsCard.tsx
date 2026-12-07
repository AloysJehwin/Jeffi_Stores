'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { CompactStat, rsCompact, rs, numStr, pctStr, daysStr, Chip } from '@/components/admin/dashboard/Primitives'
import { CRM_SEGMENT_KEYS } from '@/lib/shared/crm-insights-shared'
import type { Economics, SegmentRate, SegmentReturn, CrmSegmentKey } from '@/lib/shared/crm-insights-shared'

const byKey = <T extends { key: CrmSegmentKey }>(rows: T[]) => {
  const m = new Map(rows.map(r => [r.key, r]))
  return CRM_SEGMENT_KEYS.map(k => m.get(k)).filter((r): r is T => !!r)
}

export default function EconomicsCard({
  economics,
  aovBySegment,
  returnRateBySegment,
}: {
  economics: Economics
  aovBySegment: SegmentRate[]
  returnRateBySegment: SegmentReturn[]
}) {
  const t = useTranslations('admin.customers')
  const empty = economics.paidOrders === 0 && economics.totalValue === 0 && aovBySegment.length === 0
  if (empty) return null

  const aov = byKey(aovBySegment)
  const returns = byKey(returnRateBySegment)
  const topDecilePct = economics.totalValue > 0 ? (economics.topDecileValue / economics.totalValue) * 100 : null

  return (
    <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-4">{t('crm.economics.title')}</h2>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        <CompactStat
          label={t('crm.economics.aov')}
          value={economics.aov == null ? t('crm.common.na') : rs(economics.aov)}
          sub={t('crm.economics.paidSub', { n: numStr(economics.paidOrders) })}
        />
        <CompactStat label={t('crm.economics.lifetimeValue')} value={rsCompact(economics.totalValue)} />
        <CompactStat
          label={t('crm.economics.topDecile')}
          value={pctStr(topDecilePct, 0)}
          sub={rsCompact(economics.topDecileValue)}
        />
        <CompactStat label={t('crm.economics.avgDays')} value={daysStr(economics.avgDaysBetween)} />
        <CompactStat label={t('crm.economics.newRevenue')} value={rsCompact(economics.newRevenue)} />
        <CompactStat label={t('crm.economics.returningRevenue')} value={rsCompact(economics.returningRevenue)} />
      </div>

      <p className="text-[11px] uppercase tracking-wide text-foreground-muted font-medium mb-2">{t('crm.economics.bands')}</p>
      <div className="space-y-1 mb-4">
        {economics.buckets.map(b => (
          <div key={b.label} className="flex items-center justify-between text-xs">
            <span className="text-foreground-secondary">{b.label}</span>
            <span className="text-foreground font-semibold tabular-nums">{numStr(b.count)}</span>
          </div>
        ))}
      </div>

      {aov.length > 0 && (
        <>
          <p className="text-[11px] uppercase tracking-wide text-foreground-muted font-medium mb-2">
            {t('crm.economics.bySegment')}
          </p>
          <div className="divide-y divide-border-default">
            {aov.map(s => {
              const ret = returns.find(r => r.key === s.key)
              return (
                <Link
                  key={s.key}
                  href={ap(`/admin/customers?segment=${s.key}`)}
                  className="flex items-center gap-3 py-2 group hover:bg-surface-secondary/50 -mx-2 px-2 rounded-lg transition-colors"
                >
                  <span className="text-xs font-medium text-foreground flex-1 truncate group-hover:text-accent-600 transition-colors">
                    {/* i18n-keys: admin.customers.crm.segment.* */}
                    {t(`crm.segment.${s.key}`)}
                  </span>
                  <span className="text-xs text-foreground-secondary tabular-nums">
                    {s.aov == null ? t('crm.common.na') : rs(s.aov)}
                  </span>
                  <span className="min-w-16 shrink-0 text-right">
                    {ret && ret.returnRate != null && (
                      <Chip tone={ret.returnRate >= 15 ? 'bad' : ret.returnRate >= 5 ? 'warn' : 'good'}>
                        {t('crm.economics.returnChip', { pct: pctStr(ret.returnRate, 0) })}
                      </Chip>
                    )}
                  </span>
                </Link>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
