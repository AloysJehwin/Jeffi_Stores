import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { listPlans, controlPlanePool, hasService } from '@/lib/tenant-registry'
import { billingOverview } from '@controller/lib/billing/overview'
import PageHeader from '../_components/PageHeader'
import BillingClient from './BillingClient'
import AdFreeCard from './AdFreeCard'
import MessagingAddonCard from './MessagingAddonCard'
import { messagingAddonOffer } from '@controller/lib/ecom/messaging-addon-state'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { adFreeState } from '@controller/lib/ecom/ad-free-state'
import { YEARLY_MULTIPLIER } from '@controller/lib/billing/lines'
import { CLOSING_DAYS } from '@controller/lib/billing/closing'
import { getTenantCompute } from '@controller/lib/compute/store'
import { legacySpecFor } from '@/lib/compute/legacy'
import { getTenantS3UsageBytes } from '@jeffi/tenancy'
import Invoices, { type InvoiceRow } from './Invoices'
import BillingCoupons from './BillingCoupons'
import { siteCouponPicks } from '@controller/lib/billing/coupon-apply'
import { storeMoney } from '@controller/lib/region/country-prices'
import { lineMinor, storePlanKey } from '@controller/lib/billing/currency'
import { RUPEE } from '@jeffi/pricing'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('billing.title') }
}

/** The plan's monthly price as a store charged in its own currency pays it (as its bill would charge it), else null. */
async function ownPlanPrice(tenantId: string, inr: number) {
  const m = await storeMoney(tenantId)
  if (m.terms.currency === RUPEE || !m.terms.chargeable) return null
  return { minor: lineMinor(m, 'store_plan', inr, await storePlanKey(tenantId)), currency: m.terms.currency }
}

/** Files stored against the plan's file-storage size (as Plan & servers shows it); null without a limit. */
async function storageUse(tenantId: string, plan: string | null) {
  const [row, bytes] = await Promise.all([getTenantCompute(tenantId), getTenantS3UsageBytes(tenantId)])
  const capGb = (row?.desired ?? row?.applied ?? legacySpecFor(plan))?.storage?.s3Gb ?? 0
  return capGb > 0 ? { usedGb: bytes / 1024 ** 3, capGb } : null
}

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { tenant: tenantSlug } = await searchParams
  const { tenant } = await loadOwnerContext({ tenantSlug })
  const isStore = hasService(tenant, 'store')
  // Ad-free and SMS & WhatsApp are store add-ons.
  const addons = isStore && tenant.status === 'active'
  const [plans, priceRow, overview, adFree, messaging, storage, invoices, sitePicks] = await Promise.all([
    listPlans('any', { cached: true }),
    controlPlanePool()
      .query<{ price: string | null }>(`SELECT price_inr_month AS price FROM tenant_compute WHERE tenant_id = $1`, [tenant.id])
      .catch(() => ({ rows: [] as { price: string | null }[] })),
    billingOverview(tenant.id).catch(() => null),
    addons ? adFreeState(tenant.id).catch(() => null) : null,
    addons ? readTenantRegion(tenant.id).then(r => messagingAddonOffer(tenant.id, r.isIndia)).catch(() => null) : null,
    addons ? storageUse(tenant.id, tenant.plan).catch(() => null) : null,
    controlPlanePool()
      .query<InvoiceRow>(
        `SELECT id, kind, number, view_url, total_inr, currency, total, error, COALESCE(sent_at, created_at) AS issued_at
           FROM platform_invoices WHERE tenant_id = $1 AND (number IS NOT NULL OR error = 'lut_missing') ORDER BY created_at DESC LIMIT 12`,
        [tenant.id]
      )
      .then(r => r.rows)
      .catch(() => null),
    siteCouponPicks(tenant.id).catch(() => []),
  ])
  const t = await getTranslations('controller.ecom')
  const priceInrMonth = priceRow.rows[0]?.price == null ? null : Number(priceRow.rows[0].price)
  const priceOwn = isStore && priceInrMonth ? await ownPlanPrice(tenant.id, priceInrMonth).catch(() => null) : null

  return (
    <>
      <PageHeader eyebrow={t('billing.eyebrow')} title={t('billing.title')} description={t('billing.description')} />
      <BillingClient
        tenant={tenant}
        plans={plans}
        overview={overview}
        isStore={isStore}
        priceInrMonth={priceInrMonth}
        priceOwn={priceOwn}
        storage={storage}
        yearlyMonths={YEARLY_MULTIPLIER}
        closingDays={CLOSING_DAYS}
        coupons={<BillingCoupons picks={sitePicks} tenantSlug={tenant.slug} />}
      >
        {adFree && <AdFreeCard initial={adFree} tenantSlug={tenant.slug} />}
        {messaging && <MessagingAddonCard initial={messaging} tenantSlug={tenant.slug} />}
        {invoices && <Invoices rows={invoices} />}
      </BillingClient>
    </>
  )
}
