import { useTranslations } from 'next-intl'
import type { InfraDetail } from '@controller/lib/ecom/detail'
import type { StoreCost } from '@controller/lib/ecom/cost'
import { Section } from '../EcomUI'
import { inr } from '../cells'

/** Each priced part of the spec: AWS's cost beside the owner's price at the plan's margin, then the monthly total. */
export default function CostBreakdown({ infra }: { infra: InfraDetail }) {
  const t = useTranslations('controller.console')
  const b = infra.breakdown
  return (
    <Section title={t('billing.cost.breakdownTitle')}>
      {!b ? (
        <p className="text-sm text-foreground-muted">{infra.breakdownNote}</p>
      ) : (
        <div className="space-y-3 min-w-0">
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-3 sm:gap-x-6 text-sm">
            <span className="text-xs text-foreground-muted">{t('billing.cost.part')}</span>
            <span className="text-xs text-foreground-muted text-end">{t('billing.cost.awsMo')}</span>
            <span className="text-xs text-foreground-muted text-end">{t('billing.cost.priceMo')}</span>
            {b.quote.lines.map(l => (
              <div key={l.key} className="contents">
                <div className="min-w-0 border-t border-border-default py-2">
                  <p className="text-foreground">{l.label}</p>
                  <p className="text-xs text-foreground-muted break-words">{l.detail}</p>
                </div>
                <span className="border-t border-border-default py-2 text-end tabular-nums text-foreground-secondary">{inr(l.awsUsdMonth * b.usdInr)}</span>
                <span className="border-t border-border-default py-2 text-end tabular-nums text-foreground">{inr(l.inrMonth)}</span>
              </div>
            ))}
            <span className="border-t border-border-default pt-2 font-semibold text-foreground">{t('billing.cost.infrastructure')}</span>
            <span className="border-t border-border-default pt-2 text-end font-semibold tabular-nums text-foreground-secondary">{inr(b.quote.awsInrMonth)}</span>
            <span className="border-t border-border-default pt-2 text-end font-semibold tabular-nums text-foreground">{inr(b.quote.inrMonth)}</span>
          </div>
          <dl data-card="" className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg bg-surface-secondary p-3 text-sm">
            <div className="min-w-0">
              <dt className="text-xs text-foreground-muted">{t('billing.cost.margin')}</dt>
              <dd className="tabular-nums text-green-600 dark:text-green-400">
                {inr(b.quote.marginInrMonth)} <span className="text-xs text-foreground-muted">({Math.round(b.margin * 100)}%)</span>
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-foreground-muted">{t('billing.cost.gstOnInfra')}</dt>
              <dd className="tabular-nums text-foreground">{inr(b.total.gstOnInfra)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-foreground-muted">{t('billing.cost.planFee')}</dt>
              <dd className="tabular-nums text-foreground">{inr(b.total.planFee)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-foreground-muted">{t('billing.cost.ownerPays')}</dt>
              <dd className="font-semibold tabular-nums text-foreground">{inr(b.total.total)}</dd>
            </div>
          </dl>
          <p className="text-xs text-foreground-muted">{t('billing.cost.pricesNote', { rate: b.usdInr })}</p>
        </div>
      )}
    </Section>
  )
}

/** What a tenant without a priced spec (Jeffi Stores) really costs: this month's bills by service, apart from the plan fee it is charged. */
export function ActualCost({ cost }: { cost: StoreCost }) {
  const t = useTranslations('controller.console')
  const rows = cost.actualByService ?? []
  return (
    <Section title={t('billing.cost.actualTitle')}>
      {cost.actualMtd == null ? (
        <p className="text-sm text-foreground-muted">
          {t('billing.cost.noBills')}
        </p>
      ) : (
        <div className="space-y-3 min-w-0">
          <dl data-card="" className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg bg-surface-secondary p-3 text-sm">
            <div className="min-w-0">
              <dt className="text-xs text-foreground-muted">{t('billing.cost.monthToDate')}</dt>
              <dd className="font-semibold tabular-nums text-foreground">{inr(cost.actualMtd)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-foreground-muted">{t('billing.cost.projectedMonth')}</dt>
              <dd className="font-semibold tabular-nums text-foreground">{inr(cost.actualMonth)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-foreground-muted">{t('billing.cost.planFeeCharged')}</dt>
              <dd className="tabular-nums text-foreground-secondary">{inr(cost.priceMonth)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-foreground-muted">{t('billing.cost.marginMonth')}</dt>
              <dd className={`tabular-nums ${(cost.marginMonth ?? 0) < 0 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'}`}>{inr(cost.marginMonth)}</dd>
            </div>
          </dl>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 sm:gap-x-6 text-sm">
            <span className="text-xs text-foreground-muted">{t('billing.cost.service')}</span>
            <span className="text-xs text-foreground-muted text-end">{t('billing.cost.monthToDate')}</span>
            {rows.map(r => (
              <div key={`${r.provider}/${r.service}`} className="contents">
                <div className="min-w-0 border-t border-border-default py-2">
                  <p className="text-foreground break-words">{r.service}</p>
                  <p className="text-xs text-foreground-muted capitalize">{r.provider}</p>
                </div>
                <span className="border-t border-border-default py-2 text-end tabular-nums text-foreground">{inr(r.inr)}</span>
              </div>
            ))}
          </div>
          <p className="text-xs text-foreground-muted">
            {t('billing.cost.fromBill', { sources: (cost.actualSources ?? []).join(` ${t('billing.cost.and')} `) })}
          </p>
        </div>
      )}
    </Section>
  )
}
