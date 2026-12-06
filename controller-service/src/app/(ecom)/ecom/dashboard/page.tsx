import Link from 'next/link'
import type { ReactNode } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { getLocale, getTranslations } from 'next-intl/server'
import { formatList, intlTag } from '@jeffi/i18n'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { getTenantBilling, hasService, listPlans, controlPlanePool, type TenantRow } from '@/lib/tenant-registry'
import { loadSetupOutcome } from '@/lib/tenant-registry/provisioning'
import { getSubscription } from '@controller/lib/payments/razorpay-subscriptions'
import { getTenantWallet } from '@/lib/payments/wallet'
import { SHOWCASE_FREE_DAYS, SHOWCASE_PRICE_INR } from '@/lib/showcase/types'
import { StatusPill } from '@controller/components/admin/ecom/EcomUI'
import { TENANT_STATUS } from '@controller/components/admin/ecom/cells'
import { loadKybView } from '@controller/lib/kyb/view'
import { ITEM_LABEL } from '@controller/lib/kyb/requirements'
import SiteReachabilityBadge from './SiteReachabilityBadge'
import PageHeader from './_components/PageHeader'
import { Card, Row, StatTile } from './_components/Card'
import HostText from './_components/HostText'
import SetupProgress from './_components/SetupProgress'
import StoreClosed from './_components/StoreClosed'
import { MoneyTiles, STATUS_PILL, fmt } from './_components/finance'
import AddStoreClient from './add-store/AddStoreClient'
import ServicesClient from './services/ServicesClient'
import type { KybGate } from './business/KybChecklist'
import { primaryBtn, secondaryBtn } from '../onboard/ui'
import { serviceStates, type ApiService, type ServiceState } from '@controller/lib/ecom/service-states'
import { priceList } from '@jeffi/pricing'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('overview.metaTitle') }
}

type T = ReturnType<typeof useTranslations>

// Keys chosen by data below.
// i18n-keys: controller.ecom.shared.serviceName.*
// i18n-keys: controller.ecom.shared.serviceStatus.*
// i18n-keys: controller.ecom.overview.serviceSentence.*
// i18n-keys: controller.ecom.overview.kybItem.*
// i18n-keys: controller.ecom.overview.subStatus.*
// i18n-keys: controller.ecom.overview.interval.*
// i18n-keys: controller.ecom.overview.tenantStatus.*
// i18n-keys: controller.ecom.overview.txStatus.*
// i18n-keys: controller.ecom.overview.links.*
const API_SERVICES = ['messaging', 'documents'] as const
const SUB_STATUSES = ['created', 'authenticated', 'active', 'halted', 'cancelled', 'completed', 'expired']
const INTERVALS = ['monthly', 'yearly']
const TX_STATUS: Record<string, string> = { captured: 'captured', split: 'split', settled: 'settled', partially_refunded: 'partiallyRefunded', refunded: 'refunded', failed: 'failed' }
const TENANT_KEY: Record<string, string> = {
  active: 'active', provisioning: 'provisioning', pending_approval: 'pendingApproval', awaiting_payment: 'awaitingPayment',
  suspended: 'suspended', rejected: 'rejected', terminated: 'terminated',
}
// Names of lib/kyb/requirements' items.
const KYB_KEY: Record<string, string> = {
  profile: 'profile', pan: 'pan', gst: 'gst', registration: 'registration', website: 'website', messaging_use: 'messagingUse', bank: 'bank', licences: 'licences',
}
const STORE_LINKS: [string, string][] = [
  ['/dashboard/domains', 'domains'],
  ['/dashboard/delivery', 'delivery'],
  ['/dashboard/payouts', 'payoutBank'],
  ['/dashboard/api-keys', 'apiKeys'],
]
const linkCls = 'inline-block mt-4 text-sm font-semibold ecom-accent-text hover:underline'

const fmtDay = (d: Date, locale: string) => d.toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric' })
const sentence = (s: string) => (s ? s[0].toUpperCase() + s.slice(1).replace(/_/g, ' ') : s)
const listOf = (t: T, locale: string, xs: string[]) =>
  xs.length > 3 ? t('overview.andMore', { list: xs.slice(0, 3).join(', '), count: xs.length - 3 }) : formatList(xs, locale)

async function loadStore(tenant: TenantRow, ownerId: string, tenants: TenantRow[], isLive: boolean) {
  const [billing, rzpSub, plans, priceRow, outcome] = await Promise.all([
    getTenantBilling(tenant.id, { transactions: { limit: 5 }, ledger: { limit: 0 } }),
    tenant.razorpay_subscription_id && tenant.subscription_status === 'active'
      ? getSubscription(tenant.razorpay_subscription_id).catch(() => null)
      : Promise.resolve(null),
    listPlans('any', { cached: true }).catch(() => []),
    controlPlanePool()
      .query<{ price: string | null }>(`SELECT price_inr_month AS price FROM tenant_compute WHERE tenant_id = $1`, [tenant.id])
      .catch(() => ({ rows: [] as { price: string | null }[] })),
    // Stopped or deprovisioned: say so and what comes next, never a finished build.
    isLive ? Promise.resolve(null) : loadSetupOutcome(tenant, ownerId, tenants).catch(() => null),
  ])
  return { kind: 'store' as const, billing, rzpSub, plans, monthly: Number(priceRow.rows[0]?.price ?? 0), outcome }
}

/** A workspace without a store: where its business verification stands, its API keys and 30 days of API use. */
async function loadWorkspace(tenant: TenantRow, ownerId: string) {
  const [kyb, usage] = await Promise.all([
    loadKybView(tenant, ownerId).catch(() => null),
    controlPlanePool()
      .query<{ keys: number; messages: number; documents: number; spend_paise: string }>(
        `SELECT (SELECT count(*)::int FROM api_keys WHERE tenant_id = $1 AND status = 'active') AS keys,
                COALESCE(SUM(u.messages), 0)::int AS messages, COALESCE(SUM(u.documents), 0)::int AS documents,
                COALESCE(SUM(u.spend_paise), 0)::bigint AS spend_paise
           FROM api_keys k JOIN api_key_usage_daily u ON u.api_key_id = k.id AND u.day >= CURRENT_DATE - 30
          WHERE k.tenant_id = $1`,
        [tenant.id]
      )
      .then(r => r.rows[0] ?? null)
      .catch(() => null),
  ])
  const gate: KybGate | null = kyb && { services: kyb.services, items: kyb.items }
  return { kind: 'workspace' as const, kyb: gate, usage }
}

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ tenant?: string }> }) {
  const { tenant: tenantSlug } = await searchParams
  const { owner, tenants, tenant } = await loadOwnerContext({ tenantSlug })
  const isLive = tenant.status === 'active' && tenant.store_request !== 'provisioning'
  const isStore = hasService(tenant, 'store')

  const [services, wallet, data] = await Promise.all([
    serviceStates(tenant),
    // The prepaid wallet, as the Wallet page reads it (the settlement ledger's balance is a different figure).
    getTenantWallet(tenant.id, 0).catch(() => null),
    isStore ? loadStore(tenant, owner.id, tenants, isLive) : loadWorkspace(tenant, owner.id),
  ])
  const t = await getTranslations('controller.ecom')
  const locale = await getLocale()
  const statusMap = Object.fromEntries(Object.entries(TENANT_STATUS).map(([k, v]) => [k, TENANT_KEY[k] ? { ...v, label: t(`overview.tenantStatus.${TENANT_KEY[k]}`) } : v]))
  const storeUrl = `https://${tenant.slug}.jeffistores.in`
  const serviceCards = <ServicesClient states={services} prices={priceList()} compact kyb={data.kind === 'workspace' ? (data.kyb ?? undefined) : undefined} />

  return (
    <>
      <PageHeader
        eyebrow={t('overview.eyebrow')}
        title={tenant.display_name}
        actions={
          <>
            <StatusPill status={tenant.status} map={statusMap} />
            {isStore && isLive && <SiteReachabilityBadge url={storeUrl} />}
          </>
        }
      />

      <div className="space-y-6">
        {data.kind === 'store' ? (
          <StoreOverview tenant={tenant} isLive={isLive} data={data} balance={Number(wallet?.balance ?? 0)} serviceCards={serviceCards} locale={locale} />
        ) : (
          <WorkspaceOverview
            tenant={tenant}
            services={services}
            data={data}
            balance={Number(wallet?.balance ?? 0)}
            minBalance={Number(wallet?.minBalance ?? 0)}
            serviceCards={serviceCards}
            locale={locale}
          />
        )}
      </div>
    </>
  )
}

function StoreOverview({
  tenant,
  isLive,
  data,
  balance,
  serviceCards,
  locale,
}: {
  tenant: TenantRow
  isLive: boolean
  data: Awaited<ReturnType<typeof loadStore>>
  balance: number
  serviceCards: ReactNode
  locale: string
}) {
  const t = useTranslations('controller.ecom')
  const { billing, rzpSub, plans, monthly, outcome } = data
  const renewalDate = rzpSub?.current_end ? fmtDay(new Date(rzpSub.current_end * 1000), locale) : null
  // The subscription price: plan fee + servers + GST on servers (tenant_compute.price_inr_month). Yearly is 10× the month.
  const price = Math.round(tenant.billing_interval === 'yearly' ? monthly * 10 : monthly)
  const amount = price.toLocaleString('en-IN')
  const priceLabel = price > 0 ? (tenant.billing_interval === 'yearly' ? t('overview.priceYear', { amount }) : t('overview.priceMonth', { amount })) : '—'
  const planName = plans.find(p => p.slug === tenant.plan)?.name ?? tenant.plan ?? '—'
  // With payments off there is no subscription behind the store yet.
  const subStatus = !tenant.razorpay_subscription_id
    ? t('overview.billingStartsLater')
    : SUB_STATUSES.includes(tenant.subscription_status) ? t(`overview.subStatus.${tenant.subscription_status}`) : sentence(tenant.subscription_status)
  const ownRazorpay = tenant.own_razorpay === true
  const building = tenant.status === 'provisioning' || tenant.store_request === 'provisioning'

  return (
    <>
      {/* The store's own next step leads: what stopped it, or how far its setup has got. */}
      {outcome ? (
        <Card>
          <StoreClosed outcome={outcome} slug={tenant.slug} />
        </Card>
      ) : (
        !isLive && (
          <Card title={building ? t('overview.settingUp') : t('overview.storeStatus')}>
            <SetupProgress tenantId={tenant.id} slug={tenant.slug} />
          </Card>
        )
      )}

      <div
        className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${
          ownRazorpay ? 'bg-[var(--console-sage)] text-[var(--console-sage-deep)]' : 'bg-[var(--console-terracotta-soft)] ecom-accent-text'
        }`}
      >
        {ownRazorpay ? t('overview.ownRazorpay') : t('overview.platformRazorpay')}
      </div>

      <MoneyTiles balance={{ label: t('overview.walletBalance'), value: balance }} totals={billing.totals} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title={t('overview.store.title')}>
          <div className="space-y-2.5">
            <Row label={t('overview.store.subdomain')} mono value={<HostText host={`${tenant.slug}.jeffistores.in`} />} />
            {tenant.custom_domain && <Row label={t('overview.store.customDomain')} mono value={<HostText host={tenant.custom_domain} />} />}
            <Row label={t('overview.created')} value={fmtDay(new Date(tenant.created_at), locale)} />
            {tenant.region && <Row label={t('overview.store.region')} value={tenant.region} />}
          </div>
        </Card>

        <Card title={t('overview.subscription.title')}>
          <div className="space-y-2.5">
            <Row label={t('overview.plan')} value={<span className="font-semibold">{planName}</span>} />
            <Row label={t('overview.subscription.billing')} value={INTERVALS.includes(tenant.billing_interval) ? t(`overview.interval.${tenant.billing_interval}`) : sentence(tenant.billing_interval)} />
            <Row label={t('overview.subscription.price')} value={priceLabel} />
            <Row label={t('overview.subscription.status')} value={subStatus} />
            {renewalDate && <Row label={t('overview.subscription.renews')} value={renewalDate} />}
          </div>
          <Link href="/dashboard/billing" className={linkCls}>
            {t('overview.subscription.manage')}
          </Link>
        </Card>

        <Card title={t('overview.quickLinks')}>
          <QuickLinks links={STORE_LINKS.map(([href, k]) => [href, t(`overview.links.${k}`)])} />
        </Card>
      </div>

      {billing.transactions.length > 0 && (
        <Card title={t('overview.recent.title')}>
          <div className="-mx-6 -mb-6 border-t border-border-default">
            {billing.transactions.slice(0, 5).map((tx, i) => (
              <div key={tx.id} className={`flex items-center justify-between gap-3 px-6 py-3 text-sm ${i > 0 ? 'border-t border-border-default/60' : ''}`}>
                <div className="min-w-0 break-words">
                  <span className="font-medium text-foreground">{tx.order_ref ?? tx.id.slice(0, 8)}</span>
                  <span className="ml-2 text-xs text-foreground-secondary">{tx.is_cod ? 'COD' : tx.gateway}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-foreground">{fmt(Number(tx.tenant_share))}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${STATUS_PILL[tx.status] ?? 'bg-surface-secondary text-foreground-muted'}`}>
                    {TX_STATUS[tx.status] ? t(`overview.txStatus.${TX_STATUS[tx.status]}`) : tx.status}
                  </span>
                </div>
              </div>
            ))}
            <Link href="/dashboard/transactions" className="block px-6 py-3 text-sm font-semibold ecom-accent-text hover:underline border-t border-border-default">
              {t('overview.recent.viewAll')}
            </Link>
          </div>
        </Card>
      )}

      {/* Messaging and Documents are add-ons here: offered after the store's own blocks. */}
      {serviceCards}
    </>
  )
}

interface Step {
  title: string
  detail: string
  done: boolean
  href: string
  cta: string
}

/** An API workspace's way to its first send: verified, a service on, money in the wallet, a key. */
function workspaceSteps(t: T, locale: string, services: Record<ApiService, ServiceState>, kyb: KybGate | null, balance: number, minBalance: number, keys: number): Step[] {
  const added = API_SERVICES.filter(s => services[s].status !== 'off')
  const gates = kyb ? added.map(s => kyb.services[s]) : []
  // Nothing added yet: verified enough for at least one service.
  const verified = !!kyb && (added.length ? gates.every(g => g.ready) : API_SERVICES.some(s => kyb.services[s].ready))
  const todo = [...new Set(gates.flatMap(g => g.todo))].map(i => (KYB_KEY[i] ? t(`overview.kybItem.${KYB_KEY[i]}`) : ITEM_LABEL[i]))
  const requested = added.some(s => services[s].status !== 'rejected')
  const funded = balance > minBalance
  return [
    {
      title: t('overview.steps.verify.title'),
      detail: verified
        ? t('overview.steps.verify.done')
        : todo.length
          ? t('overview.steps.verify.needed', { list: listOf(t, locale, todo) })
          : t('overview.steps.verify.why'),
      done: verified,
      href: added.length === 1 ? `/dashboard/business?for=${added[0]}` : '/dashboard/business',
      cta: t('overview.steps.verify.cta'),
    },
    {
      title: t('overview.steps.service.title'),
      detail: added.length
        ? added.map(s => t(`overview.serviceSentence.${services[s].status}`, { service: t(`shared.serviceName.${s}`) })).join(' ')
        : t('overview.steps.service.none'),
      done: requested,
      href: '/dashboard/services',
      cta: added.length && !requested ? t('overview.steps.service.requestAgain') : t('overview.steps.service.choose'),
    },
    {
      title: t('overview.steps.topUp.title'),
      detail: funded
        ? t('overview.steps.topUp.available', { amount: fmt(balance) })
        : balance > 0
          ? t('overview.steps.topUp.below', { amount: fmt(balance), minimum: fmt(minBalance) })
          : t('overview.steps.topUp.paidFrom'),
      done: funded,
      href: '/dashboard/wallet',
      cta: t('overview.steps.topUp.cta'),
    },
    {
      title: t('overview.steps.key.title'),
      detail: keys ? t('overview.steps.key.active', { count: keys }) : t('overview.steps.key.sends'),
      done: keys > 0,
      href: '/dashboard/api-keys',
      cta: t('overview.steps.key.cta'),
    },
  ]
}

function GetStarted({ steps }: { steps: Step[] }) {
  const t = useTranslations('controller.ecom')
  const next = steps.findIndex(s => !s.done)
  const done = steps.filter(s => s.done).length
  return (
    <Card title={t('overview.getStarted')} action={<span className="text-xs font-medium tabular-nums text-foreground-muted">{t('overview.progress', { done, total: steps.length })}</span>}>
      <ol className="-my-3 divide-y divide-border-default">
        {steps.map((s, i) => (
          <li key={s.title} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 sm:flex-nowrap">
            {s.done ? (
              <CheckCircle2 className="h-5 w-5 shrink-0 org-sage-text" aria-hidden />
            ) : (
              <span
                aria-hidden
                className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${
                  i === next ? 'ecom-accent-bg text-white' : 'border border-border-default text-foreground-muted'
                }`}
              >
                {i + 1}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-semibold ${s.done ? 'text-foreground-secondary' : 'text-foreground'}`}>
                {s.done && <span className="sr-only">{t('overview.donePrefix')}{' '}</span>}
                {s.title}
              </p>
              <p className="text-sm text-foreground-secondary">{s.detail}</p>
            </div>
            {!s.done && (
              <Link href={s.href} className={`ml-9 shrink-0 sm:ml-0 ${i === next ? primaryBtn : 'text-sm font-semibold ecom-accent-text hover:underline'}`}>
                {s.cta}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </Card>
  )
}

function WorkspaceOverview({
  tenant,
  services,
  data,
  balance,
  minBalance,
  serviceCards,
  locale,
}: {
  tenant: TenantRow
  services: Record<ApiService, ServiceState>
  data: Awaited<ReturnType<typeof loadWorkspace>>
  balance: number
  minBalance: number
  serviceCards: ReactNode
  locale: string
}) {
  const t = useTranslations('controller.ecom')
  const hasShowcase = hasService(tenant, 'showcase')
  // A Showcase-only workspace's next step is its site, not the API.
  const showcaseOnly = hasShowcase && !API_SERVICES.some(s => hasService(tenant, s))
  const { usage } = data
  const steps = showcaseOnly ? [] : workspaceSteps(t, locale, services, data.kyb, balance, minBalance, usage?.keys ?? 0)
  const ready = steps.every(s => s.done)
  const count = (n: number | undefined) => (usage ? (n ?? 0).toLocaleString('en-IN') : '—')
  const links: [string, string][] = [
    ...(hasShowcase ? [['/dashboard/showcase', t('overview.links.showcaseSites')] as [string, string]] : []),
    ...(showcaseOnly ? [] : [['/dashboard/api-keys', t('overview.links.apiKeys')] as [string, string]]),
    ['/dashboard/wallet', t('overview.links.walletTopUp')],
    ['/dashboard/business', t('overview.links.verification')],
  ]

  return (
    <>
      {!ready && <GetStarted steps={steps} />}
      {showcaseOnly && (
        <Card title={t('overview.website.title')}>
          <p className="text-sm text-foreground-secondary">{t('overview.website.body')}</p>
          <Link href="/dashboard/showcase" className={`${primaryBtn} mt-4`}>
            {t('overview.website.cta')}
          </Link>
        </Card>
      )}
      {/* A store application in progress: where it stands. */}
      {tenant.store_request && <AddStoreClient tenant={tenant} />}
      {!ready && serviceCards}

      {!showcaseOnly && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatTile label={t('overview.walletBalance')} value={fmt(balance)} accent />
          <StatTile label={t('overview.tiles.messages')} value={count(usage?.messages)} />
          <StatTile label={t('overview.tiles.documents')} value={count(usage?.documents)} />
          <StatTile label={t('overview.tiles.spent')} value={usage ? fmt(Number(usage.spend_paise) / 100) : '—'} />
        </div>
      )}

      {ready && serviceCards}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title={t('overview.workspace.title')}>
          <div className="space-y-2.5">
            {API_SERVICES.map(s => (
              <Row key={s} label={t(`shared.serviceName.${s}`)} value={t(`shared.serviceStatus.${services[s].status}`)} />
            ))}
            {hasShowcase && <Row label="Showcase" value={t('overview.workspace.added')} />}
            <Row label={t('overview.created')} value={fmtDay(new Date(tenant.created_at), locale)} />
          </div>
          <Link href="/dashboard/services" className={linkCls}>
            {t('overview.workspace.manage')}
          </Link>
        </Card>

        <Card title={t('overview.billing.title')}>
          <div className="space-y-2.5">
            <Row label={t('overview.plan')} value={<span className="font-semibold">{t('overview.billing.payAsYouGo')}</span>} />
            {showcaseOnly && <Row label={t('overview.walletBalance')} value={fmt(balance)} />}
            {hasShowcase && <Row label={t('overview.billing.showcaseSite')} value={t('overview.priceMonth', { amount: String(SHOWCASE_PRICE_INR) })} />}
          </div>
          <p className="mt-3 text-sm text-foreground-secondary">
            {hasShowcase ? t('overview.billing.noSubscriptionShowcase', { count: SHOWCASE_FREE_DAYS }) : t('overview.billing.noSubscription')}
          </p>
          <Link href="/dashboard/wallet" className={linkCls}>
            {t('overview.billing.topUp')}
          </Link>
        </Card>

        <Card title={t('overview.quickLinks')}>
          <QuickLinks links={links} />
        </Card>
      </div>

      {!tenant.store_request && (
        <Card title={t('overview.addStore.title')}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="max-w-xl text-sm text-foreground-secondary">
              {t('overview.addStore.body', { time: t('shared.reviewTime') })}
            </p>
            <Link href="/dashboard/add-store" className={secondaryBtn}>
              {t('overview.addStore.cta')}
            </Link>
          </div>
        </Card>
      )}
    </>
  )
}

function QuickLinks({ links }: { links: [string, string][] }) {
  return (
    <ul className="space-y-2 text-sm">
      {links.map(([href, label]) => (
        <li key={href}>
          <Link href={href} className="text-foreground hover:ecom-accent-text hover:underline">
            {label} →
          </Link>
        </li>
      ))}
    </ul>
  )
}
