import { getLocale, getTranslations } from 'next-intl/server'
import { controlPlanePool, getTenantBilling, getTenantUpiId } from '@/lib/tenant-registry'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { getTenantWallet } from '@/lib/payments/wallet'
import { billingOverview } from '@controller/lib/billing/overview'
import { currentSubscription, pendingReplacement, type BillingSubscription } from '@controller/lib/billing/subscription'
import { getTenantBillingCharges } from '@controller/lib/overviews/ecom-billing'
import { hasOwnDelhiveryToken, hasOwnShiprocketAuth, storedPhonePeCreds, storedRazorpayKeys } from '@/lib/integrations/resolve'
import { isIndiaStore } from '@/lib/region/country-policy'
import { DETAIL_PAGE_SIZE, loadTenantDetail, pageParam } from '@controller/lib/ecom/detail'
import TenantObjectHeader from '@controller/components/admin/ecom/TenantObjectHeader'
import { Field, FieldGrid, Section } from '@controller/components/admin/ecom/EcomUI'
import { BillingTile } from '@controller/components/admin/ecom/EcomCards'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { dateIN, inr, inrHr, money, rowRegion } from '@controller/components/admin/ecom/cells'
import {
  BillingChargesTable,
  BillingLinesTable,
  LedgerTable,
  SubscriptionBadge,
  TransactionsTable,
  WalletTable,
} from '@controller/components/admin/ecom/detail/BillingTables'
import SettingRow from '@controller/components/admin/ecom/detail/SettingRow'
import Copyable from '@controller/components/admin/ecom/detail/Copyable'
import AccountModeToggle from '@controller/components/admin/ecom/detail/AccountModeToggle'
import DeliveryModeToggle from '@controller/components/admin/ecom/detail/DeliveryModeToggle'
import UpiModeToggle from '@controller/components/admin/ecom/detail/UpiModeToggle'
import PayoutSetupButton from '@controller/components/admin/ecom/detail/PayoutSetupButton'
import ReconcileButton from '@controller/components/admin/ecom/detail/ReconcileButton'
import UnlimitedWalletToggle from '@controller/components/admin/ecom/detail/UnlimitedWalletToggle'
import WalletCredit from '@controller/components/admin/ecom/detail/WalletCredit'

export const dynamic = 'force-dynamic'

type Search = { tp?: string; lp?: string; wp?: string; cp?: string }

// The wallet ledger has no count or offset, so a page reads every row up to it (capped like before at 1,000).
const WALLET_PAGES = 100

const cap = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '—')

const METHODS = ['upi', 'card', 'emandate', 'nach']
const INTERVALS = ['monthly', 'yearly']
const PAYING = ['authenticated', 'active', 'pending']
const paise = (v: number) => inr(v / 100, 2)
/** The next charge of a subscription it is paying on: the end of the current cycle, or its first charge. */
const nextCharge = (s: BillingSubscription | null) => (s && PAYING.includes(s.status) ? (s.currentEnd ?? s.startAt) : null)

/** What the wallet has paid out: the last 30 days and all time (debits and their adjustments, as rupees spent). */
async function walletSpend(tenantId: string): Promise<{ month: number; total: number }> {
  const r = await controlPlanePool().query(
    `SELECT -COALESCE(SUM(amount) FILTER (WHERE occurred_at > now() - interval '30 days'), 0)::float8 AS month, -COALESCE(SUM(amount), 0)::float8 AS total
       FROM wallet_ledger WHERE tenant_id = $1 AND entry_type IN ('debit', 'adjustment')`,
    [tenantId]
  )
  return { month: Number(r.rows[0]?.month ?? 0), total: Number(r.rows[0]?.total ?? 0) }
}

/** The workspace subscription (lib/billing): current, a replacement waiting for the owner, lines and one page of charges. */
async function loadSubscription(tenantId: string, cp: number) {
  const [overview, current, pending, charges] = await Promise.all([
    billingOverview(tenantId),
    currentSubscription(tenantId),
    pendingReplacement(tenantId),
    getTenantBillingCharges(controlPlanePool(), tenantId, { limit: DETAIL_PAGE_SIZE, offset: (cp - 1) * DETAIL_PAGE_SIZE }),
  ])
  return { overview, current, pending, charges }
}

/** Billing detail page: money in, the accounts it is collected and shipped on, its subscription and wallet. */
export default async function TenantBillingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  await controllerPageArea('billing')
  const [{ id }, sp] = await Promise.all([params, searchParams])
  const d = await loadTenantDetail(id)
  const [tr, locale] = await Promise.all([getTranslations('controller.console'), getLocale()])
  const { t, cost, row } = d
  const tp = pageParam(sp.tp)
  const lp = pageParam(sp.lp)
  const wp = Math.min(WALLET_PAGES, pageParam(sp.wp))
  const cp = pageParam(sp.cp)
  // A store's sales add up in its own currency; the settlement balance, wallet and plan are rupees.
  const region = rowRegion(t)
  const currency = region.currency
  const sales = (v: number) => money(v, currency, 2)
  // Abroad: no Razorpay, UPI, Delhivery or Shiprocket account to switch, and no payouts through the platform.
  const india = isIndiaStore(region)

  const [billing, wallet, spend, ownRazorpayCreds, ownDelhiveryCreds, ownShiprocketCreds, phonePeCreds, upiId, sub] = await Promise.all([
    getTenantBilling(id, {
      transactions: { limit: DETAIL_PAGE_SIZE, offset: (tp - 1) * DETAIL_PAGE_SIZE },
      ledger: { limit: DETAIL_PAGE_SIZE, offset: (lp - 1) * DETAIL_PAGE_SIZE },
      currency,
    }),
    getTenantWallet(id, wp * DETAIL_PAGE_SIZE + 1).catch(() => null),
    walletSpend(id).catch(() => null),
    storedRazorpayKeys(id)
      .then(k => !!k)
      .catch(() => false),
    hasOwnDelhiveryToken(id).catch(() => false),
    hasOwnShiprocketAuth(id).catch(() => false),
    storedPhonePeCreds(id)
      .then(c => !!c)
      .catch(() => false),
    getTenantUpiId(id).catch(() => null),
    loadSubscription(id, cp).catch(() => null),
  ])
  const { transactions, ledger, balance, totals } = billing
  const walletRows = wallet?.ledger.slice((wp - 1) * DETAIL_PAGE_SIZE, wp * DETAIL_PAGE_SIZE) ?? []
  const walletNext = wp < WALLET_PAGES && (wallet?.ledger.length ?? 0) > wp * DETAIL_PAGE_SIZE
  const price = row?.price_inr_month ?? cost.priceMonth
  const cur = sub?.current ?? null
  const due = nextCharge(cur)
  // i18n-keys: controller.console.billing.storeStatus.*
  // i18n-keys: controller.console.billing.paymentMethods.*
  // i18n-keys: controller.console.billing.intervals.*
  const storeStatus = t.subscription_status && tr.has(`billing.storeStatus.${t.subscription_status}`) ? tr(`billing.storeStatus.${t.subscription_status}`) : cap(t.subscription_status)
  const interval = cur && INTERVALS.includes(cur.interval) ? tr(`billing.intervals.${cur.interval}`) : cap(cur?.interval)

  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4 w-full max-w-full min-w-0 overflow-x-hidden">
      <TenantObjectHeader d={d} back={{ href: '/billing', label: tr('nav.billing') }} section="billing" />

      <WidgetArea area="console.billing.tenant.kpis" className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2 sm:gap-3">
        <BillingTile key="settlement_balance" label={tr('billing.detail.settlementBalance')} value={inr(balance, 2)} tone={balance >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'} />
        <BillingTile key="gmv" label={tr('billing.detail.gmv')} value={sales(totals.gross)} />
        <BillingTile key="tenant_share" label={tr('billing.tables.tenantShare')} value={sales(totals.tenantShare)} />
        <BillingTile key="commission" label={tr('billing.detail.yourCommission')} value={sales(totals.commission)} tone="text-accent-600" />
        <BillingTile key="gateway_fees" label={tr('billing.detail.gatewayFees')} value={sales(totals.fees)} />
        <BillingTile key="cod" label={tr('billing.tables.cod')} value={sales(totals.codGross)} />
      </WidgetArea>

      <div className={`grid grid-cols-1 gap-5 sm:gap-6 max-md:gap-4 ${india ? 'lg:grid-cols-2' : ''}`}>
        {india && (
          <Section title={tr('billing.detail.accounts')}>
            <div className="divide-y divide-border-default">
              <AccountModeToggle tenantId={id} initial={t.own_razorpay === true} hasOwnCreds={ownRazorpayCreds} />
              {d.isStore && <UpiModeToggle tenantId={id} initial={t.upi_mode ?? 'auto'} hasPhonePe={phonePeCreds} upiId={upiId} />}
              {d.isStore && <DeliveryModeToggle tenantId={id} initial={t.own_delhivery === true} hasOwnCreds={ownDelhiveryCreds} />}
              {d.isStore && <DeliveryModeToggle tenantId={id} carrier="shiprocket" initial={t.own_shiprocket === true} hasOwnCreds={ownShiprocketCreds} />}
              <SettingRow title={tr('billing.detail.settlements')} value={tr('billing.detail.reconcileCaptured')} hint={tr('billing.detail.reconcileHint')}>
                <ReconcileButton tenantId={id} />
              </SettingRow>
              {d.isStore && (
                <SettingRow title={tr('billing.detail.payoutAccount')} value={t.razorpay_linked_account_id ?? tr('billing.detail.payoutMissing')} hint={tr('billing.detail.payoutHint')}>
                  <PayoutSetupButton tenantId={id} />
                </SettingRow>
              )}
            </div>
          </Section>
        )}

        {d.isStore && (
          <Section title={tr('billing.detail.storePlan')}>
            <FieldGrid>
              <Field label={tr('billing.detail.plan')} value={cap(t.plan)} />
              <Field label={tr('billing.detail.storeStatusLabel')} value={storeStatus} />
              <Field label={cost.actualMtd != null ? tr('billing.cost.planFeeChargedMonth') : tr('billing.cost.pricePerMonth')} value={<span className="tabular-nums">{price == null ? '—' : inr(price)}</span>} />
              {cost.actualMtd != null && <Field label={tr('billing.cost.actualMtd')} value={<span className="tabular-nums">{inr(cost.actualMtd)} <span className="text-xs text-foreground-muted">{tr('billing.detail.projected', { amount: inr(cost.actualMonth) })}</span></span>} />}
              <Field label={tr('billing.cost.planFee')} value={<span className="tabular-nums">{t.monthly_price_inr ? inr(t.monthly_price_inr) : '—'}</span>} />
              <Field label={tr('billing.cost.infraRate')} value={<span className="tabular-nums">{inrHr(cost.priceHour)}</span>} />
              <Field label={tr('billing.detail.infraThisMonth')} value={<span className="tabular-nums">{cost.mtdEstimate == null ? '—' : tr('billing.cost.estimate', { amount: inr(cost.mtdEstimate) })}</span>} />
              {india && <Field label={tr('billing.detail.payout')} value={t.daily_payout ? tr('billing.detail.daily') : tr('billing.detail.weekly')} />}
              {india && <Field wide label={tr('billing.detail.linkedAccount')} value={<Copyable value={t.razorpay_linked_account_id} />} />}
            </FieldGrid>
            <p className="mt-3 text-xs text-foreground-muted">{tr('billing.detail.planNote')}</p>
          </Section>
        )}
      </div>

      <Section title={tr('billing.detail.subscription')}>
        {!sub ? (
          <p className="text-sm text-foreground-muted">{tr('billing.detail.subscriptionUnreadable')}</p>
        ) : (
          <div className="space-y-5 max-md:space-y-4 min-w-0">
            {cur ? (
              <FieldGrid>
                <Field label={tr('billing.tables.status')} value={<SubscriptionBadge status={cur.status} />} />
                <Field label={tr('billing.detail.billing')} value={cur.mode === 'test' ? tr('billing.detail.testMode', { interval }) : interval} />
                <Field label={tr('billing.detail.monthlyTotal')} value={<span className="tabular-nums">{paise(sub.overview.monthlyPaise)}</span>} />
                <Field label={tr('billing.detail.nextCharge')} value={due ? <span className="tabular-nums">{tr('billing.detail.amountOn', { amount: paise(cur.amountPaise), date: dateIN(due, locale) })}</span> : '—'} />
                <Field label={tr('billing.detail.paymentMethod')} value={cur.paymentMethod ? (METHODS.includes(cur.paymentMethod) ? tr(`billing.paymentMethods.${cur.paymentMethod}`) : cap(cur.paymentMethod)) : '—'} />
                <Field label={tr('billing.detail.graceUntil')} value={cur.graceUntil ? <span className="text-red-600 dark:text-red-400">{dateIN(cur.graceUntil, locale)}</span> : '—'} />
                <Field wide label={tr('billing.detail.razorpaySubscription')} value={<Copyable value={cur.razorpaySubscriptionId} />} />
                {cur.checkoutUrl && !PAYING.includes(cur.status) && (
                  <Field
                    wide
                    label={tr('billing.detail.checkoutLink')}
                    value={
                      <a href={cur.checkoutUrl} target="_blank" rel="noopener noreferrer" className="text-accent-600 hover:underline break-all">
                        {tr('billing.detail.open')}
                      </a>
                    }
                  />
                )}
              </FieldGrid>
            ) : (
              <p className="text-sm text-foreground-muted">
                {tr('billing.detail.noSubscription')}
                {sub.overview.legacy > 0 && ` ${tr('billing.detail.legacyLines', { count: sub.overview.legacy })}`}
              </p>
            )}

            {sub.pending && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 sm:p-4 space-y-3 min-w-0">
                <p className="text-sm font-medium text-foreground">{tr('billing.detail.changeWaiting')}</p>
                <FieldGrid>
                  <Field label={tr('billing.detail.newAmount')} value={<span className="tabular-nums">{tr(sub.pending.interval === 'yearly' ? 'billing.detail.perYear' : 'billing.detail.perMonth', { amount: paise(sub.pending.amountPaise) })}</span>} />
                  <Field label={tr('billing.detail.upfront')} value={<span className="tabular-nums">{sub.pending.upfrontPaise ? paise(sub.pending.upfrontPaise) : '—'}</span>} />
                  <Field label={tr('billing.detail.starts')} value={dateIN(sub.pending.startAt, locale)} />
                  <Field label={tr('billing.detail.created')} value={dateIN(sub.pending.createdAt, locale)} />
                  <Field wide label={tr('billing.detail.razorpaySubscription')} value={<Copyable value={sub.pending.razorpaySubscriptionId} />} />
                  {sub.pending.checkoutUrl && (
                    <Field
                      wide
                      label={tr('billing.detail.approvalLink')}
                      value={
                        <a href={sub.pending.checkoutUrl} target="_blank" rel="noopener noreferrer" className="text-accent-600 hover:underline break-all">
                          {tr('billing.detail.open')}
                        </a>
                      }
                    />
                  )}
                </FieldGrid>
              </div>
            )}

            <BillingLinesTable rows={sub.overview.lines} />
          </div>
        )}
      </Section>

      <Section title={tr('billing.detail.subscriptionCharges')}>
        {!sub ? (
          <p className="text-sm text-foreground-muted">{tr('billing.detail.chargesUnreadable')}</p>
        ) : (
          <div className="space-y-3 min-w-0">
            <BillingChargesTable rows={sub.charges.rows} total={sub.charges.total} paging={{ page: cp, pageSize: DETAIL_PAGE_SIZE, param: 'cp' }} />
            <p className="text-xs text-foreground-muted">
              {tr('billing.detail.chargesNote')}
            </p>
          </div>
        )}
      </Section>

      <Section title={india ? tr('billing.detail.shippingWallet') : tr('tenantDetail.kpi.wallet')} action={<WalletCredit tenantId={id} />}>
        {!wallet ? (
          <p className="text-sm text-foreground-muted">{tr('billing.detail.walletUnreadable')}</p>
        ) : (
          <div className="space-y-4 min-w-0">
            <WidgetArea area="console.billing.tenant.wallet" className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
              <BillingTile
                key="balance"
                label={tr('billing.tables.balance')}
                value={wallet.unlimited ? tr('billing.detail.unlimited') : inr(wallet.balance, 2)}
                tone={wallet.unlimited || wallet.balance >= wallet.minBalance ? 'text-foreground' : 'text-red-600 dark:text-red-400'}
              />
              {wallet.unlimited ? <BillingTile key="net_balance" label={tr('billing.detail.netBalance')} value={inr(wallet.balance, 2)} /> : <BillingTile key="minimum" label={tr('billing.detail.minimum')} value={inr(wallet.minBalance, 2)} />}
              <BillingTile key="spent_30d" label={tr('billing.detail.spent30')} value={spend ? inr(spend.month, 2) : '—'} />
              <BillingTile key="spent_all" label={tr('billing.detail.spentAll')} value={spend ? inr(spend.total, 2) : '—'} />
              {india && <BillingTile key="ships_on" label={tr('billing.detail.shipsOn')} value={`Delhivery: ${t.own_delhivery ? tr('billing.detail.own') : tr('billing.detail.platform')} · Shiprocket: ${t.own_shiprocket ? tr('billing.detail.own') : tr('billing.detail.platform')}`} />}
            </WidgetArea>
            <UnlimitedWalletToggle tenantId={id} initial={wallet.unlimited} locked={t.kind === 'flagship'} />
            {india && <p className="text-xs text-foreground-muted">{tr('billing.detail.walletNote')}</p>}
            <WalletTable rows={walletRows} hasNext={walletNext} paging={{ page: wp, pageSize: DETAIL_PAGE_SIZE, param: 'wp' }} />
          </div>
        )}
      </Section>

      <Section title={tr('billing.detail.transactionsSplits')}>
        <TransactionsTable rows={transactions} total={billing.transactionCount} paging={{ page: tp, pageSize: DETAIL_PAGE_SIZE, param: 'tp' }} />
      </Section>

      <Section title={tr('billing.detail.settlementLedger')}>
        <LedgerTable rows={ledger} total={billing.ledgerCount} balance={balance} paging={{ page: lp, pageSize: DETAIL_PAGE_SIZE, param: 'lp' }} />
      </Section>
    </div>
  )
}
