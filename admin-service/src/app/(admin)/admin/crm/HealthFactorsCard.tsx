'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { CompactStat, numStr, Chip } from '@/components/admin/dashboard/Primitives'
import type { Health, HealthTransitions, HealthGain } from '@/lib/shared/crm-insights-shared'

const scoreStr = (v: number | null, na: string) => (v == null ? na : v.toFixed(1))

export default function HealthFactorsCard({
  health,
  transitions,
  gains,
}: {
  health: Health
  transitions: HealthTransitions
  gains: HealthGain[]
}) {
  const t = useTranslations('admin.customers')
  const na = t('crm.common.na')
  const empty = health.scored === 0 && transitions.compared === 0 && gains.length === 0
  if (empty) return null

  return (
    <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-4">{t('crm.healthFactors.title')}</h2>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4">
        <CompactStat label={t('crm.healthFactors.recency')} value={scoreStr(health.recency, na)} />
        <CompactStat label={t('crm.healthFactors.frequency')} value={scoreStr(health.frequency, na)} />
        <CompactStat label={t('crm.healthFactors.monetary')} value={scoreStr(health.monetary, na)} />
        <CompactStat label={t('crm.healthFactors.engagement')} value={scoreStr(health.engagement, na)} />
        <CompactStat label={t('crm.healthFactors.satisfaction')} value={scoreStr(health.satisfaction, na)} />
        <CompactStat label={t('crm.healthFactors.scored')} value={numStr(health.scored)} />
      </div>

      {transitions.compared > 0 && (
        <div className="flex flex-wrap gap-2 mb-4">
          <Chip tone="bad">{t('crm.healthFactors.healthyToHigh', { n: numStr(transitions.healthyToHigh) })}</Chip>
          <Chip tone="warn">{t('crm.healthFactors.healthyToRising', { n: numStr(transitions.healthyToRising) })}</Chip>
          <Chip tone="warn">{t('crm.healthFactors.risingToHigh', { n: numStr(transitions.risingToHigh) })}</Chip>
          <Chip tone="good">{t('crm.healthFactors.recovered', { n: numStr(transitions.recovered) })}</Chip>
        </div>
      )}

      {gains.length > 0 && (
        <>
          <p className="text-[11px] uppercase tracking-wide text-foreground-muted font-medium mb-2">
            {t('crm.healthFactors.gains')}
          </p>
          <div className="divide-y divide-border-default">
            {gains.map(g => (
              <Link
                key={g.id}
                href={ap(`/admin/customers/${g.id}/view`)}
                className="flex items-center gap-3 py-2 group hover:bg-surface-secondary/50 -mx-2 px-2 rounded-lg transition-colors"
              >
                <span className="min-w-0 text-xs font-medium text-foreground flex-1 truncate group-hover:text-accent-600 transition-colors" title={g.name}>
                  {g.name}
                </span>
                <span className="text-xs text-foreground-secondary tabular-nums">{t('crm.healthFactors.score', { score: scoreStr(g.score, na) })}</span>
                <Chip tone="good">+{g.delta == null ? 0 : Math.round(g.delta)}</Chip>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
