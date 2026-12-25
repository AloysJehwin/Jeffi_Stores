import type { ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, formatMoney, intlTag } from '@jeffi/i18n'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import type { TenantTransaction, LedgerEntry, LinkedPayout } from '@/lib/tenant-registry'
import { aiFeatureText } from '@/lib/ai/feature-labels'
import type { CodeTranslator } from '@/lib/i18n/code-label'
import { StatTile } from './Card'
import { CountUp, Stagger, StaggerItem } from '../../_ui/motion'

type T = ReturnType<typeof useTranslations>

export const STATUS_PILL: Record<string, string> = {
  captured: 'org-sage org-sage-text',
  settled: 'org-sage org-sage-text',
  split: 'org-gold-soft org-brown',
  refunded: 'org-rose text-[var(--org-burgundy-deep)]',
  failed: 'org-rose text-[var(--org-burgundy-deep)]',
}

const LEDGER_COLORS: Record<string, string> = {
  order_capture: 'org-sage-text',
  payout: 'org-burgundy-text',
  commission: 'org-gold-text',
  gateway_fee: 'org-gold-text',
  subscription_charge: 'org-brown',
  refund: 'org-burgundy-text',
  adjustment: 'text-foreground-secondary',
  cod_remittance: 'org-brown',
}

/** An amount that is always in rupees, unsigned: Jeffi's charges and the settlement and payouts of its Indian payment route. */
export function fmt(n: number) {
  return formatPlatformMoney(Math.abs(n))
}
/** fmt in a store's currency: rupees read exactly as fmt. */
export function fmtIn(n: number, currency?: string | null, locale?: string) {
  const c = currency?.trim().toUpperCase() || DEFAULT_CURRENCY
  return c === DEFAULT_CURRENCY ? fmt(n) : formatMoney(Math.abs(n), { currency: c, locale })
}
/** Like fmt, without ".00" on whole rupees (₹1,180; ₹1,234.12 keeps its paise). */
export function fmtWhole(n: number) {
  const a = Math.abs(n)
  return formatPlatformMoney(a, { fractionDigits: Math.round(a * 100) % 100 ? 2 : 0 })
}
export function fmtDate(s: string, locale = 'en') {
  return new Date(s).toLocaleDateString(intlTag(locale), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const humanize = (s: string) => {
  const t = s.replace(/_/g, ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

// Label keys for the stored values, in one place: wallet_ledger categories (entry_type when a row has none),
// settlement_ledger entry types, transaction and payout statuses, and transaction gateways.
// i18n-keys: controller.ecom.wallet.entry.*
const WALLET_LABEL: Record<string, string> = {
  recharge: 'wallet.entry.recharge',
  debit: 'wallet.entry.debit',
  adjustment: 'wallet.entry.adjustment',
  goodwill_credit: 'wallet.entry.goodwillCredit',
  shipping_forward: 'wallet.entry.shippingForward',
  shipping_rvp: 'wallet.entry.shippingRvp',
  shipping_correction: 'wallet.entry.shippingCorrection',
  shipping_cancel_credit: 'wallet.entry.shippingCancelCredit',
  campaign: 'wallet.entry.campaign',
  ai: 'wallet.entry.ai',
  sms: 'wallet.entry.sms',
  whatsapp: 'wallet.entry.whatsapp',
  email: 'wallet.entry.email',
  media: 'wallet.entry.media',
  ad_free: 'wallet.entry.adFree',
  messaging_addon: 'wallet.entry.messagingAddon',
  domain: 'wallet.entry.domain',
  infra: 'wallet.entry.infra',
  showcase: 'wallet.entry.showcase',
}
// i18n-keys: controller.ecom.ledger.entry.*
const LEDGER_LABEL: Record<string, string> = {
  order_capture: 'ledger.entry.orderCapture',
  commission: 'ledger.entry.commission',
  gateway_fee: 'ledger.entry.gatewayFee',
  subscription_charge: 'ledger.entry.subscriptionCharge',
  cod_remittance: 'ledger.entry.codRemittance',
  delhivery_correction: 'ledger.entry.delhiveryCorrection',
  refund: 'ledger.entry.refund',
  payout: 'ledger.entry.payout',
  adjustment: 'ledger.entry.adjustment',
}
// i18n-keys: controller.ecom.transactions.status.*
const TXN_STATUS: Record<string, string> = {
  captured: 'transactions.status.captured',
  split: 'transactions.status.split',
  settled: 'transactions.status.settled',
  partially_refunded: 'transactions.status.partiallyRefunded',
  refunded: 'transactions.status.refunded',
  failed: 'transactions.status.failed',
}
// i18n-keys: controller.ecom.payouts.status.*
const PAYOUT_STATUS: Record<string, string> = {
  created: 'payouts.status.created',
  processed: 'payouts.status.processed',
  failed: 'payouts.status.failed',
}
const GATEWAY_LABEL: Record<string, string> = { razorpay: 'Razorpay', phonepe: 'PhonePe', upi: 'UPI', cashfree: 'Cashfree' }

const labelFor = (t: T, map: Record<string, string>, k: string) => (map[k] ? t(map[k]) : humanize(k))

export function walletEntryLabel(t: T, e: { entry_type: string; category: string | null }) {
  return labelFor(t, WALLET_LABEL, e.category || e.entry_type)
}
// i18n-keys: controller.ecom.aiFeatures.*
/** An 'ai' entry's note in the reader's language (billing writes `AI: <feature>`, older rows `AI <feature>`); other notes as stored. */
export function walletEntryNote(t: T, e: { category: string | null; note: string | null }) {
  if (e.category !== 'ai') return e.note
  const feature = e.note?.match(/^AI[: ]\s*([a-z0-9_]+)$/)?.[1]
  if (feature) return t('wallet.aiNote', { label: aiFeatureText(t as unknown as CodeTranslator, feature) })
  return e.note ?? t('wallet.aiUsage')
}
export function ledgerEntryLabel(t: T, type: string) {
  return labelFor(t, LEDGER_LABEL, type)
}

/** Where an empty sales list points next: add a store, follow its setup, or open the live store. */
export function salesNextStep(t: T, tenant: { slug: string; status: string; service_types?: string[] | null }) {
  if (!(tenant.service_types ?? ['store']).includes('store')) return { href: '/dashboard/add-store', label: t('transactions.next.addStore') }
  if (tenant.status !== 'active') return { href: '/dashboard', label: t('transactions.next.setup') }
  return { href: `https://${tenant.slug}.jeffistores.in`, label: t('transactions.next.openStore') }
}

const TH = 'px-4 py-3 text-xs font-semibold text-foreground-muted uppercase tracking-widest'
const TR = 'border-t border-border-default/60 ecom-hover transition-colors'
const WRAP = 'rounded-2xl border border-border-default bg-surface-elevated overflow-x-auto'

/** `fmt`, counting up; another currency than rupees is printed as it is. */
export function Money({ value, currency, locale }: { value: number; currency?: string | null; locale?: string }) {
  const c = currency?.trim().toUpperCase() || DEFAULT_CURRENCY
  if (c !== DEFAULT_CURRENCY) return <span className="tabular-nums">{fmtIn(value, c, locale)}</span>
  return <CountUp format="inr" decimals={2} value={Math.abs(value)} />
}

/**
 * The store's money at a glance. `balance` names its own label: Overview shows the prepaid wallet (tenant_wallets,
 * as the Wallet page does); the settlement ledger shows its settlement balance.
 */
export function MoneyTiles({
  balance,
  totals,
  currency,
}: {
  balance: { label: string; value: number }
  totals: { gross: number; tenantShare: number; commission: number; fees: number }
  /** The totals' currency, the store's; the balance stays in rupees. */
  currency?: string | null
}) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const tiles = [
    { label: balance.label, value: balance.value, accent: true },
    { label: t('transactions.tiles.gross'), value: totals.gross, currency },
    { label: t('transactions.tiles.earnings'), value: totals.tenantShare, currency },
    { label: t('transactions.tiles.fees'), value: totals.commission + totals.fees, currency },
  ]
  return (
    <Stagger className="grid grid-cols-2 xl:grid-cols-4 gap-4">
      {tiles.map(tile => (
        <StaggerItem key={tile.label} className="min-w-0">
          <StatTile className="h-full" label={tile.label} value={<Money value={tile.value} currency={tile.currency} locale={locale} />} accent={tile.accent} />
        </StaggerItem>
      ))}
    </Stagger>
  )
}

export function TransactionsTable({
  transactions,
  totals,
  currency,
  empty,
}: {
  transactions: TenantTransaction[]
  totals: { gross: number; tenantShare: number; commission: number; fees: number }
  /** The totals' currency, the store's; each row prints its own. */
  currency?: string | null
  /** Shown when there are no rows (an EmptyState with the next step). */
  empty: ReactNode
}) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  if (transactions.length === 0) return <>{empty}</>
  // i18n-keys: controller.ecom.transactions.col.*
  const columns = ['orderRef', 'date', 'gross', 'share', 'commission', 'gatewayFee', 'method', 'status', 'paidOut']
  return (
    <div className={WRAP}>
      <table className="w-full text-sm min-w-[700px]">
        <thead>
          <tr className="bg-surface-secondary text-start">
            {columns.map(h => (
              <th key={h} className={TH}>{t(`transactions.col.${h}`)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {transactions.map(tx => (
            <tr key={tx.id} className={TR}>
              <td className="px-4 py-3 font-medium text-foreground">
                {tx.order_ref ?? <span className="text-foreground-secondary font-mono text-xs">{tx.id.slice(0, 8)}</span>}
              </td>
              <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap">{fmtDate(tx.occurred_at, locale)}</td>
              <td className="px-4 py-3 font-medium">{fmtIn(Number(tx.gross_amount), tx.currency, locale)}</td>
              <td className="px-4 py-3 font-semibold org-sage-text">{fmtIn(Number(tx.tenant_share), tx.currency, locale)}</td>
              <td className="px-4 py-3 text-foreground-secondary">{fmtIn(Number(tx.platform_commission), tx.currency, locale)}</td>
              <td className="px-4 py-3 text-foreground-secondary">{fmtIn(Number(tx.gateway_fee), tx.currency, locale)}</td>
              <td className="px-4 py-3 text-foreground-secondary">{tx.is_cod ? 'COD' : tx.gateway ? (GATEWAY_LABEL[tx.gateway] ?? humanize(tx.gateway)) : '-'}</td>
              <td className="px-4 py-3">
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${STATUS_PILL[tx.status] ?? 'bg-surface-secondary text-foreground-muted'}`}>
                  {labelFor(t, TXN_STATUS, tx.status)}
                </span>
              </td>
              <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap">
                {tx.payout_at ? (
                  <>
                    {fmtDate(tx.payout_at, locale)}
                    {tx.payout_utr && <span className="block font-mono text-[10px] text-foreground-muted">UTR {tx.payout_utr}</span>}
                  </>
                ) : (
                  '-'
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-border-default bg-surface-secondary">
          <tr>
            <td className="px-4 py-3 font-semibold text-foreground-secondary" colSpan={2}>{t('transactions.totals')}</td>
            <td className="px-4 py-3 font-bold">{fmtIn(totals.gross, currency, locale)}</td>
            <td className="px-4 py-3 font-bold org-sage-text">{fmtIn(totals.tenantShare, currency, locale)}</td>
            <td className="px-4 py-3 font-bold text-foreground-secondary">{fmtIn(totals.commission, currency, locale)}</td>
            <td className="px-4 py-3 font-bold text-foreground-secondary">{fmtIn(totals.fees, currency, locale)}</td>
            <td colSpan={3} />
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export function LedgerTable({ ledger, balance, empty }: { ledger: LedgerEntry[]; balance: number; empty: ReactNode }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  if (ledger.length === 0) return <>{empty}</>
  // i18n-keys: controller.ecom.ledger.col.*
  const columns = ['date', 'type', 'amount', 'note']
  return (
    <div className={WRAP}>
      <table className="w-full text-sm min-w-[500px]">
        <thead>
          <tr className="bg-surface-secondary text-start">
            {columns.map(h => (
              <th key={h} className={TH}>{t(`ledger.col.${h}`)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ledger.map(e => {
            const amt = Number(e.amount)
            return (
              <tr key={e.id} className={TR}>
                <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap">{fmtDate(e.occurred_at, locale)}</td>
                <td className="px-4 py-3">
                  <span className={`font-medium ${LEDGER_COLORS[e.entry_type] ?? 'text-foreground-secondary'}`}>
                    {ledgerEntryLabel(t, e.entry_type)}
                  </span>
                </td>
                <td className={`px-4 py-3 font-semibold ${amt >= 0 ? 'org-sage-text' : 'org-burgundy-text'}`}>
                  {amt >= 0 ? '+' : '-'}{fmt(amt)}
                </td>
                <td className="px-4 py-3 text-foreground-secondary text-xs">{e.note ?? '—'}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot className="border-t-2 border-border-default bg-surface-secondary">
          <tr>
            <td className="px-4 py-3 font-semibold text-foreground-secondary" colSpan={2}>{t('ledger.settlementBalance')}</td>
            <td className={`px-4 py-3 font-bold ${balance >= 0 ? 'org-sage-text' : 'org-burgundy-text'}`}>
              {balance >= 0 ? '+' : '-'}{fmt(balance)}
            </td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

/** What the payment provider paid into the store's bank, newest first. A table inside a Card (sand heading row). */
export function PayoutsTable({ payouts, empty }: { payouts: LinkedPayout[]; empty: ReactNode }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  if (payouts.length === 0) return <>{empty}</>
  // i18n-keys: controller.ecom.payouts.col.*
  const columns = ['paidOn', 'amount', 'fees', 'utr', 'status']
  return (
    <div className="-mx-6 -mb-6 overflow-x-auto">
      <table className="w-full text-sm min-w-[500px]">
        <thead className="org-sand text-foreground-secondary">
          <tr>
            {columns.map(h => (
              <th key={h} className="px-6 py-2 text-start text-xs font-semibold">{t(`payouts.col.${h}`)}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border-default">
          {payouts.map(p => (
            <tr key={p.id} className="ecom-hover transition-colors">
              <td className="px-6 py-2.5 text-foreground-secondary whitespace-nowrap">{p.settled_at ? fmtDate(p.settled_at, locale) : '-'}</td>
              <td className="px-6 py-2.5 font-semibold tabular-nums org-sage-text">{fmt(Number(p.amount))}</td>
              <td className="px-6 py-2.5 tabular-nums text-foreground-secondary">{fmt(Number(p.fees))}</td>
              <td className="px-6 py-2.5 font-mono text-xs">{p.utr || '-'}</td>
              <td className="px-6 py-2.5 text-foreground-secondary">{p.status ? labelFor(t, PAYOUT_STATUS, p.status) : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
