import Link from 'next/link'
import type { ReactNode } from 'react'
import { Globe, KeyRound, Landmark, Receipt, Truck, Wallet } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { TIME_ZONE, intlTag, type StoreRegion } from '@jeffi/i18n'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import type { TenantRow } from '@/lib/tenant-registry'
import { Card, Row } from '../Card'
import HostText from '../HostText'
import SetupProgress from '../SetupProgress'
import StoreClosed from '../StoreClosed'
import { MoneyTiles, STATUS_PILL, fmtIn, paidWith } from '../finance'
import { Reveal } from '../../../_ui/motion'
import ReviewSitePreview from '../../../onboard/_studio/ReviewSitePreview'
import QuickActions, { type QuickAction } from './QuickActions'
import ServiceCards, { type ServiceCardsProps } from './ServiceCards'
import type { StoreData } from './data'

// Keys chosen by data below.
// i18n-keys: controller.ecom.overview.subStatus.*
// i18n-keys: controller.ecom.overview.interval.*
// i18n-keys: controller.ecom.overview.txStatus.*
const SUB_STATUSES = ['created', 'authenticated', 'active', 'halted', 'cancelled', 'completed', 'expired']
const INTERVALS = ['monthly', 'yearly']
const TX_STATUS: Record<string, string> = { captured: 'captured', split: 'split', settled: 'settled', partially_refunded: 'partiallyRefunded', refunded: 'refunded', failed: 'failed' }
const linkCls = 'ecom-accent-text mt-4 inline-block text-sm font-semibold hover:underline max-sm:py-3'

export const fmtDay = (d: Date, locale: string, timeZone: string) => d.toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric', timeZone })
const sentence = (s: string) => (s ? s[0].toUpperCase() + s.slice(1).replace(/_/g, ' ') : s)

export default function StoreOverview({
  tenant,
  region,
  isLive,
  building,
  data,
  planName,
  balance,
  currency,
  cards,
  addOns,
  locale,
}: {
  tenant: TenantRow
  region: StoreRegion
  isLive: boolean
  building: boolean
  data: StoreData
  planName: string
  /** The wallet's balance as the Wallet page shows it, and its currency. */
  balance: number
  currency: string
  cards: ServiceCardsProps
  addOns: ReactNode
  locale: string
}) {
  const t = useTranslations('controller.ecom')
  const { billing, rzpSub, monthly, outcome } = data
  // On Indian time, as on Billing: Razorpay's periods end at midnight in India, the evening before in Europe.
  const renewalDate = rzpSub?.current_end ? fmtDay(new Date(rzpSub.current_end * 1000), locale, TIME_ZONE) : null
  // The subscription price: plan fee + servers + GST on servers (tenant_compute.price_inr_month). Yearly is 10× the month.
  const price = Math.round(tenant.billing_interval === 'yearly' ? monthly * 10 : monthly)
  const amount = formatPlatformMoney(price, { fractionDigits: 0 })
  const priceLabel = price > 0 ? (tenant.billing_interval === 'yearly' ? t('overview.priceYear', { amount }) : t('overview.priceMonth', { amount })) : '—'
  // With payments off there is no subscription behind the store yet.
  const subStatus = !tenant.razorpay_subscription_id
    ? t('overview.billingStartsLater')
    : SUB_STATUSES.includes(tenant.subscription_status) ? t(`overview.subStatus.${tenant.subscription_status}`) : sentence(tenant.subscription_status)
  const ownRazorpay = tenant.own_razorpay === true
  // Abroad: no Delhivery account, no Razorpay Route and no payouts through Jeffi.
  const india = region.isIndia

  const actions: QuickAction[] = [
    { href: '/dashboard/domains', label: t('overview.links.domains'), hint: t('overview.actions.hint.domains'), icon: Globe },
    ...(india
      ? [
          { href: '/dashboard/delivery', label: t('overview.links.delivery'), hint: t('overview.actions.hint.delivery'), icon: Truck },
          { href: '/dashboard/payouts', label: t('overview.links.payoutBank'), hint: t('overview.actions.hint.payoutBank'), icon: Landmark },
        ]
      : []),
    { href: '/dashboard/api-keys', label: t('overview.links.apiKeys'), hint: t('overview.actions.hint.apiKeys'), icon: KeyRound },
    { href: '/dashboard/wallet', label: t('overview.links.walletTopUp'), hint: t('overview.actions.hint.walletTopUp'), icon: Wallet },
    { href: '/dashboard/transactions', label: t('overview.links.transactions'), hint: t('overview.actions.hint.transactions'), icon: Receipt },
  ]

  return (
    <>
      {/* The store's own next step leads: what stopped it, or how far its setup has got. */}
      {outcome ? (
        <Card zari>
          <StoreClosed outcome={outcome} slug={tenant.slug} zone={region.timeZone} />
        </Card>
      ) : (
        !isLive && (
          <>
            <Card zari title={building ? t('overview.settingUp') : t('overview.storeStatus')}>
              <SetupProgress tenantId={tenant.id} slug={tenant.slug} />
            </Card>
            {building && <ReviewSitePreview setup />}
          </>
        )
      )}

      {india && (
        <div className={`w-fit max-w-full break-words rounded-2xl max-md:rounded-xl px-3.5 max-md:px-4 py-1.5 text-xs font-medium ${ownRazorpay ? 'org-sage org-sage-text' : 'org-rose ecom-accent-text'}`}>
          {ownRazorpay ? t('overview.ownRazorpay') : t('overview.platformRazorpay')}
        </div>
      )}

      <MoneyTiles area="portal.overview.store.kpis" balance={{ label: t('overview.walletBalance'), value: balance, currency }} totals={billing.totals} currency={region.currency} />

      <QuickActions title={t('overview.quickLinks')} items={actions} />

      <ServiceCards {...cards} />

      <Reveal>
        <WidgetArea area="portal.overview.store.summary" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card key="store" title={t('overview.store.title')}>
            <div className="space-y-2.5">
              <Row label={t('overview.store.subdomain')} mono value={<HostText host={`${tenant.slug}.jeffistores.in`} />} />
              {tenant.custom_domain && <Row label={t('overview.store.customDomain')} mono value={<HostText host={tenant.custom_domain} />} />}
              <Row label={t('overview.created')} value={fmtDay(new Date(tenant.created_at), locale, region.timeZone)} />
              {tenant.region && <Row label={t('overview.store.region')} value={tenant.region} />}
            </div>
          </Card>

          <Card key="subscription" title={t('overview.subscription.title')}>
            <div className="space-y-2.5">
              <Row label={t('overview.plan')} value={<span className="font-semibold">{planName || '—'}</span>} />
              <Row label={t('overview.subscription.billing')} value={INTERVALS.includes(tenant.billing_interval) ? t(`overview.interval.${tenant.billing_interval}`) : sentence(tenant.billing_interval)} />
              <Row label={t('overview.subscription.price')} value={priceLabel} />
              <Row label={t('overview.subscription.status')} value={subStatus} />
              {renewalDate && <Row label={t('overview.subscription.renews')} value={renewalDate} />}
            </div>
            <Link href="/dashboard/billing" className={linkCls}>
              {t('overview.subscription.manage')}
            </Link>
          </Card>
        </WidgetArea>
      </Reveal>

      {billing.transactions.length > 0 && (
        <Reveal>
          <WidgetArea area="portal.overview.store.recent" kind="blocks" cols={1} className="max-md:space-y-4">
            <Card key="recent_transactions" title={t('overview.recent.title')}>
              <div className="-mx-6 -mb-6 max-md:-mx-4 max-md:-mb-4 border-t border-border-default">
                {billing.transactions.slice(0, 5).map((tx, i) => (
                  <div key={tx.id} className={`ecom-hover flex items-center justify-between gap-3 px-6 max-md:px-4 py-3 text-sm transition-colors ${i > 0 ? 'border-t border-border-default/60' : ''}`}>
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <span className="font-medium text-foreground">{tx.order_ref ?? tx.id.slice(0, 8)}</span>
                      <span className="ms-2 text-xs text-foreground-secondary">{paidWith(t, tx)}</span>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
                      <span className="font-semibold tabular-nums text-foreground">{fmtIn(Number(tx.tenant_share), tx.currency, locale)}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${STATUS_PILL[tx.status] ?? 'bg-surface-secondary text-foreground-muted'}`}>
                        {TX_STATUS[tx.status] ? t(`overview.txStatus.${TX_STATUS[tx.status]}`) : tx.status}
                      </span>
                    </div>
                  </div>
                ))}
                <Link href="/dashboard/transactions" className="ecom-accent-text block border-t border-border-default px-6 py-3 text-sm font-semibold hover:underline">
                  {t('overview.recent.viewAll')}
                </Link>
              </div>
            </Card>
          </WidgetArea>
        </Reveal>
      )}

      {/* Messaging and Documents are add-ons here: offered after the store's own blocks. */}
      {addOns}
    </>
  )
}
