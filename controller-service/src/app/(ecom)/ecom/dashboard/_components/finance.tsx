import { useLocale, useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, formatMoney, intlTag } from '@jeffi/i18n'
import { minorDigits, shownMinor } from '@jeffi/pricing'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { aiFeatureText } from '@/lib/ai/feature-labels'
import type { CodeTranslator } from '@/lib/i18n/code-label'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { StaggerStat } from './Card'
import { CountUp, Stagger } from '../../_ui/motion'

type T = ReturnType<typeof useTranslations>

export const STATUS_PILL: Record<string, string> = {
  captured: 'org-mint org-mint-text',
  settled: 'org-mint org-mint-text',
  split: 'org-amber-soft org-ink-soft',
  refunded: 'org-blush text-[var(--org-accent-deep)]',
  failed: 'org-blush text-[var(--org-accent-deep)]',
}

/** An amount that is always in rupees, unsigned: Jeffi's charges and the settlement and payouts of its Indian payment route. */
export function fmt(n: number) {
  return formatPlatformMoney(Math.abs(n))
}
/** A wallet's balance: fmt, with a minus below zero. */
export const fmtBalance = (n: number) => (n < 0 ? '−' : '') + fmt(n)
/** A cost in rupees and the wallet's balance, for one sentence: as the Wallet page shows the wallet when `wallet` is given
 *  (its balance as shown, the cost at what a rupee is worth in its currency), else in rupees. */
export function costAndBalance(costInr: number, balanceInr: number, wallet?: { balance: number; currency: string; perInr: number } | null) {
  if (!wallet) return { cost: fmt(costInr), balance: fmtBalance(balanceInr) }
  const c = wallet.currency
  return { cost: fmtIn(shownMinor(costInr, wallet) / 10 ** minorDigits(c), c), balance: (wallet.balance < 0 ? '−' : '') + fmtIn(wallet.balance, c) }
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
/** A day and time on the store's clock (`useStoreZone()`, on the server `readTenantRegion()`). */
export function fmtDate(s: string, locale: string, timeZone: string) {
  return new Date(s).toLocaleDateString(intlTag(locale), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  })
}

const humanize = (s: string) => {
  const t = s.replace(/_/g, ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

// Label keys for the stored values, in one place: wallet_ledger categories (entry_type when a row has none),
// settlement_ledger entry types and transaction gateways.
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
const GATEWAY_LABEL: Record<string, string> = {
  razorpay: 'Razorpay', razorpay_own: 'Razorpay', razorpay_route: 'Razorpay', phonepe: 'PhonePe', cashfree: 'Cashfree',
  upi: 'UPI', upi_phonepe: 'UPI', upi_upg: 'UPI', upi_manual: 'UPI', stripe_own: 'Stripe', paypal_own: 'PayPal',
}

const labelFor = (t: T, map: Record<string, string>, k: string) => (map[k] ? t(map[k]) : humanize(k))

export function walletEntryLabel(t: T, e: { entry_type: string; category: string | null }) {
  return labelFor(t, WALLET_LABEL, e.category || e.entry_type)
}
// A send of this app itself notes only the provider's message id (`email <id>`, `sms message SM… (estimated)`).
const SENT_AS = /^(?:email <[^>]*>|(?:sms|whatsapp) message \S+)(?: \(estimated\))?$/
// i18n-keys: controller.ecom.aiFeatures.*
/** An 'ai' entry's note in the reader's language (billing writes `AI: <feature>`, older rows `AI <feature>`); others as stored, without one that is only a message id. */
export function walletEntryNote(t: T, e: { category: string | null; note: string | null }) {
  if (e.category !== 'ai') return e.note && SENT_AS.test(e.note) ? null : e.note
  const feature = e.note?.match(/^AI[: ]\s*([a-z0-9_]+)$/)?.[1]
  if (feature) return t('wallet.aiNote', { label: aiFeatureText(t as unknown as CodeTranslator, feature) })
  return e.note ?? t('wallet.aiUsage')
}
/** How a sale was paid: the provider's name, or the ways that go straight to the owner. */
export function paidWith(t: T, tx: { is_cod: boolean; gateway: string | null }) {
  if (tx.is_cod) return 'COD'
  if (tx.gateway === 'bank_transfer') return t('transactions.method.bankTransfer')
  if (tx.gateway === 'manual_method') return t('transactions.method.direct')
  return tx.gateway ? (GATEWAY_LABEL[tx.gateway] ?? humanize(tx.gateway)) : '-'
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

/** `fmt` with its sign (a wallet can be below zero), counting up; another currency than rupees is printed as it is. */
export function Money({ value, currency, locale }: { value: number; currency?: string | null; locale?: string }) {
  const c = currency?.trim().toUpperCase() || DEFAULT_CURRENCY
  const sign = value < 0 ? '−' : ''
  if (c !== DEFAULT_CURRENCY) return <bdi className="tabular-nums">{sign}{fmtIn(value, c, locale)}</bdi>
  return <bdi>{sign}<CountUp format="inr" decimals={2} value={Math.abs(value)} /></bdi>
}

/**
 * The store's money at a glance. `balance` names its own label: Overview shows the prepaid wallet (tenant_wallets,
 * as the Wallet page does); the settlement ledger shows its settlement balance.
 */
export function MoneyTiles({
  area,
  balance,
  totals,
  currency,
}: {
  /** The adjustable area the tiles stand in (widgets/WidgetArea). */
  area: string
  /** `currency`: the balance's own (the wallet's as the Wallet page shows it), rupees without one. */
  balance: { label: string; value: number; currency?: string | null }
  totals: { gross: number; tenantShare: number; commission: number; fees: number }
  /** The totals' currency, the store's. */
  currency?: string | null
}) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const tiles = [
    { key: 'balance', label: balance.label, value: balance.value, currency: balance.currency, accent: true },
    { key: 'gross', label: t('transactions.tiles.gross'), value: totals.gross, currency },
    { key: 'earnings', label: t('transactions.tiles.earnings'), value: totals.tenantShare, currency },
    { key: 'fees', label: t('transactions.tiles.fees'), value: totals.commission + totals.fees, currency },
  ]
  return (
    <Stagger>
      <WidgetArea area={area} className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        {tiles.map(tile => (
          <StaggerStat key={tile.key} label={tile.label} value={<Money value={tile.value} currency={tile.currency} locale={locale} />} accent={tile.accent} />
        ))}
      </WidgetArea>
    </Stagger>
  )
}
