import { getTranslations } from 'next-intl/server'
import { INDIA_REGION } from '@jeffi/i18n'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { requireStore } from '@controller/lib/ecom/require-store'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { computeSpecEnabled, computePlans } from '@controller/lib/compute/catalog'
import { legacySpecFor } from '@/lib/compute/legacy'
import { getTenantCompute } from '@controller/lib/compute/store'
import { priceInrMonthForPlan } from '@controller/lib/compute/pricing-month'
import { planFeatureMatrix } from '@/lib/tenant-registry'
import { comparisonRowsFor } from '@/lib/tenant-registry/owners'
import { paymentRequired } from '@/lib/billing/payment-required'
import { loadUsdInr } from '@/lib/billing/fx'
import { getTenantS3UsageBytes } from '@jeffi/tenancy'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import PageHeader from '../_components/PageHeader'
import { Card } from '../_components/Card'
import { EmptyState } from '../_components/EmptyState'
import { Server } from 'lucide-react'
import ComputeClient from './ComputeClient'
import Meter from '../billing/Meter'
import { YEARLY_MULTIPLIER } from '@controller/lib/billing/lines'
import { storeMoney } from '@controller/lib/region/country-prices'
import { lineMinor, storePlanKey } from '@controller/lib/billing/currency'
import { RUPEE, type CountryPriceRule } from '@jeffi/pricing'

// A store billed in its own currency sees its prices in it: the running plan's as its bill has it, and the rule to price a pick.
async function ownCompute(tenantId: string, inr: number): Promise<{ rule: CountryPriceRule; priceMinor: number } | null> {
  const m = await storeMoney(tenantId)
  if (m.terms.currency === RUPEE || !m.terms.chargeable || !m.rule) return null
  const { country, currency, rate, rateAsOf, factor, rounding, planPrices } = m.rule
  return { rule: { country, currency, rate, rateAsOf, factor, rounding, planPrices }, priceMinor: lineMinor(m, 'store_plan', inr, await storePlanKey(tenantId)) }
}

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('compute.metaTitle') }
}

export default async function ComputePage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { tenant: tenantSlug } = await searchParams
  const { tenant } = await loadOwnerContext({ tenantSlug })
  requireStore(tenant)
  const t = await getTranslations('controller.ecom')
  const header = <PageHeader eyebrow={t('compute.eyebrow')} title={t('compute.title')} description={t('compute.description')} />
  if (tenant.status !== 'active') {
    return (
      <>
        {header}
        <EmptyState icon={Server} title={t('compute.notLive.title')} action={{ href: '/dashboard', label: t('compute.notLive.action') }}>
          {t('compute.notLive.text')}
        </EmptyState>
      </>
    )
  }
  if (!computeSpecEnabled()) {
    return (
      <>
        {header}
        <EmptyState icon={Server} title={t('compute.unavailable.title')} action={{ href: '/dashboard/billing', label: t('compute.unavailable.action') }}>
          {t('compute.unavailable.text')}
        </EmptyState>
      </>
    )
  }
  const [row, plans, matrix, s3Bytes, region] = await Promise.all([
    getTenantCompute(tenant.id),
    computePlans(),
    planFeatureMatrix(),
    getTenantS3UsageBytes(tenant.id).catch(() => 0),
    readTenantRegion(tenant.id).catch(() => INDIA_REGION),
  ])
  const current = row?.applied ?? legacySpecFor(tenant.plan)
  const priceInrMonth = await priceInrMonthForPlan(tenant.plan ?? 'basic', current).catch(() => null)
  const usdRate = region.isIndia ? null : await loadUsdInr().then(f => f.rate, () => null)
  const own = region.isIndia || priceInrMonth == null ? null : await ownCompute(tenant.id, priceInrMonth).catch(() => null)
  const featureMatrix = Object.fromEntries(Object.entries(matrix).map(([k, v]) => [k, Array.from(v)]))
  const s3CapGb = (row?.desired ?? current)?.storage?.s3Gb ?? 0
  const s3UsedGb = s3Bytes / (1024 * 1024 * 1024)
  const s3Pct = s3CapGb > 0 ? Math.min(100, Math.round((s3UsedGb / s3CapGb) * 100)) : 0
  return (
    <>
      {header}
      <div className="space-y-6 max-md:space-y-4">
        <ComputeClient
          tenantId={tenant.id}
          planSlug={tenant.plan ?? 'basic'}
          billingInterval={tenant.billing_interval === 'yearly' ? 'yearly' : 'monthly'}
          current={current}
          change={
            row && row.status !== 'applied' && row.status !== 'paused'
              ? { desired: row.desired, status: row.status, error: row.last_error, applyMode: row.apply_mode }
              : null
          }
          priceInrMonth={priceInrMonth}
          paymentRequired={paymentRequired(tenant)}
          paused={row?.status === 'paused'}
          plans={plans.map(p => ({ slug: p.slug, name: p.name }))}
          featureMatrix={featureMatrix}
          comparisonRows={comparisonRowsFor(region)}
          yearlyMonths={YEARLY_MULTIPLIER}
          usdRate={usdRate}
          own={own}
        />
        {s3CapGb > 0 ? (
          <WidgetArea area="portal.compute.files" kind="blocks" cols={1} className="max-md:space-y-4">
            <Card key="files">
              <Meter label={t('compute.files.title')} detail={t('compute.files.used', { used: s3UsedGb.toFixed(2), cap: s3CapGb, pct: s3Pct })} pct={s3Pct} />
            </Card>
          </WidgetArea>
        ) : null}
      </div>
    </>
  )
}
