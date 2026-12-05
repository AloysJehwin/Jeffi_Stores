import { useTranslations } from 'next-intl'
import type { TenantDetailData } from '@controller/lib/ecom/detail'
import { Field, FieldGrid, Section } from '../EcomUI'
import { inr, inrHr } from '../cells'

/** Price to the owner, AWS's bill, Jeffi's margin and this month so far. */
export default function CostSummary({ d }: { d: TenantDetailData }) {
  const t = useTranslations('controller.console')
  const { cost, row } = d
  const price = row?.price_inr_month ?? cost.priceMonth
  const compute = row?.compute_status
  return (
    <Section title={t('billing.cost.title')}>
      {cost.actualMtd != null ? (
        <FieldGrid>
          <Field label={t('billing.cost.actualMtd')} value={<span className="tabular-nums">{inr(cost.actualMtd)}</span>} />
          <Field label={t('billing.cost.projectedMonth')} value={<span className="tabular-nums">{inr(cost.actualMonth)}</span>} />
          <Field label={t('billing.cost.planFeeChargedMonth')} value={<span className="tabular-nums">{price == null ? '—' : inr(price)}</span>} />
          <Field label={t('billing.cost.marginMonth')} value={<span className={`tabular-nums ${(cost.marginMonth ?? 0) < 0 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'}`}>{inr(cost.marginMonth)}</span>} />
        </FieldGrid>
      ) : cost.priceHour == null && price == null ? (
        <p className="text-sm text-foreground-muted">{t('billing.cost.nothingToPrice')}</p>
      ) : (
        <FieldGrid>
          <Field label={t('billing.cost.pricePerMonth')} value={<span className="tabular-nums">{price == null ? '—' : inr(price)}</span>} />
          <Field label={t('billing.cost.infraRate')} value={<span className="tabular-nums">{inrHr(cost.priceHour)}</span>} />
          <Field label={t('billing.cost.awsPerMonth')} value={<span className="tabular-nums">{inr(cost.awsMonth)}</span>} />
          <Field label={t('billing.cost.marginMonth')} value={<span className="tabular-nums text-green-600 dark:text-green-400">{inr(cost.marginMonth)}</span>} />
          <Field label={t('billing.cost.soFar')} value={<span className="tabular-nums">{cost.mtdEstimate == null ? '—' : t('billing.cost.estimate', { amount: inr(cost.mtdEstimate) })}</span>} />
          {/* i18n-keys: controller.console.billing.computeStatus.* */}
          <Field label={t('billing.cost.compute')} value={<span className="capitalize">{compute ? (t.has(`billing.computeStatus.${compute}`) ? t(`billing.computeStatus.${compute}`) : compute) : '—'}</span>} />
        </FieldGrid>
      )}
    </Section>
  )
}
