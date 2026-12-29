'use client'

import { useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters, type Formatters } from '@jeffi/i18n'
import { minorDigits } from '@jeffi/pricing'
import { DataTable, StatusBadge, humanize, type DataCol, type PagerControl, type StatusMap } from '@/components/admin/kit'
import type { LedgerEntry, TenantTransaction } from '@/lib/tenant-registry/tenants'
import type { WalletLedgerEntry } from '@/lib/payments/wallet'
import type { OverviewLine } from '@controller/lib/billing/overview'
import type { TenantBillingCharge } from '@controller/lib/overviews/ecom-billing'
import type { Translate } from '@controller/components/controller/infrastructure/format'
import { MONEY_STATUS, inr as inrBase, money } from '../cells'

// Transactions, settlement ledger, wallet ledger and the workspace subscription's lines and charges for the Billing
// page and the Commerce tab. Each paged table gets one server page of rows; its ‹ › arrows change that table's page
// param (?tp, ?lp, ?wp, ?cp) in the URL.

const inr = (n: number | string) => inrBase(n, 2)
/** A transaction's amount in its own currency. */
const txMoney = (tx: TenantTransaction, n: number | string) => money(n, tx.currency, 2)
const day = (f: Formatters, v: string) => f.date(v, { day: 'numeric', month: 'short', year: 'numeric' })
const signTone = (v: number) => (v >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400')
const signed = (v: number) => `${v >= 0 ? '+' : '−'}${inr(Math.abs(v))}`
/** Which page of a server-paged table this is, and the query param that holds it. */
export interface TablePage {
  page: number
  pageSize: number
  param: string
}

function useUrlPager({ page, pageSize, param }: TablePage, total: number | null, hasNext = total != null && page * pageSize < total): PagerControl {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [loading, start] = useTransition()
  return {
    page,
    pageSize,
    total,
    hasNext,
    loading,
    setPage: n => {
      const q = new URLSearchParams(params.toString())
      if (n > 1) q.set(param, String(n))
      else q.delete(param)
      const qs = q.toString()
      start(() => router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false }))
    },
  }
}

export const LEDGER_LABEL: Record<string, string> = {
  order_capture: 'Order capture (tenant share)',
  commission: 'Platform commission',
  gateway_fee: 'Gateway fee',
  subscription_charge: 'Subscription charge',
  cod_remittance: 'COD remittance',
  delhivery_correction: 'Delhivery charge correction',
  refund: 'Refund',
  payout: 'Payout to tenant',
  adjustment: 'Adjustment',
}

const WALLET_LABEL: Record<string, string> = {
  shipping_forward: 'Shipping',
  shipping_rvp: 'Return pickup',
  shipping_correction: 'Shipping correction',
  shipping_cancel_credit: 'Cancelled shipment credit',
  recharge: 'Top-up',
  goodwill_credit: 'Platform credit',
  ai: 'AI',
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  email: 'Email',
  ad_free: 'Ad-free',
  messaging_addon: 'SMS & WhatsApp add-on',
  domain: 'Domain',
  infra: 'Servers',
  showcase: 'Showcase site',
  campaign: 'Campaign',
  media: 'Media',
  adjustment: 'Adjustment',
}
export const walletLabel = (e: Pick<WalletLedgerEntry, 'category' | 'entry_type'>) => WALLET_LABEL[e.category ?? ''] ?? humanize(e.category || e.entry_type)

// i18n-keys: controller.console.billing.walletTypes.*
const walletText = (t: Translate, e: Pick<WalletLedgerEntry, 'category' | 'entry_type'>) => (WALLET_LABEL[e.category ?? ''] ? t(`billing.walletTypes.${e.category}`) : walletLabel(e))
// i18n-keys: controller.console.billing.ledgerTypes.*
const ledgerText = (t: Translate, type: string) => (LEDGER_LABEL[type] ? t(`billing.ledgerTypes.${type}`) : humanize(type))

/** A status map with its labels in the reader's language. */
// i18n-keys: controller.console.billing.moneyStatus.*
// i18n-keys: controller.console.billing.subscriptionStatus.*
// i18n-keys: controller.console.billing.lineStatus.*
const statusText = (t: Translate, group: string, map: StatusMap): StatusMap => Object.fromEntries(Object.entries(map).map(([k, v]) => [k, { ...v, label: t(`billing.${group}.${k}`) }]))

const mode = (t: Translate, tx: TenantTransaction) => (tx.is_cod ? t('billing.tables.cod') : t('billing.tables.prepaid'))

const txCols = (t: Translate, f: Formatters, money: StatusMap): DataCol<TenantTransaction>[] => [
  { key: 'order', label: t('billing.tables.order'), sort: tx => tx.order_ref || '', render: tx => <span className="font-medium text-foreground">{tx.order_ref || '-'}</span> },
  { key: 'gross', label: t('billing.tables.gross'), num: true, sort: tx => Number(tx.gross_amount) || 0, render: tx => txMoney(tx, tx.gross_amount) },
  { key: 'share', label: t('billing.tables.tenantShare'), num: true, hideBelow: 'lg', sort: tx => Number(tx.tenant_share) || 0, render: tx => <span className="text-green-600 dark:text-green-400">{txMoney(tx, tx.tenant_share)}</span> },
  { key: 'commission', label: t('billing.tables.commission'), num: true, sort: tx => Number(tx.platform_commission) || 0, render: tx => <span className="text-accent-600">{txMoney(tx, tx.platform_commission)}</span> },
  { key: 'fee', label: t('billing.tables.gatewayFee'), num: true, hideBelow: 'lg', sort: tx => Number(tx.gateway_fee) || 0, render: tx => <span className="text-foreground-muted">{txMoney(tx, tx.gateway_fee)}</span> },
  { key: 'mode', label: t('billing.tables.mode'), sort: tx => (tx.is_cod ? 'COD' : 'Prepaid'), render: tx => <span className="text-foreground-secondary">{mode(t, tx)}</span> },
  { key: 'status', label: t('billing.tables.status'), sort: tx => tx.status, render: tx => <StatusBadge status={tx.status} map={money} /> },
  { key: 'date', label: t('billing.tables.date'), sortType: 'date', sort: tx => new Date(tx.occurred_at).getTime(), render: tx => <span className="text-foreground-muted">{day(f, tx.occurred_at)}</span> },
]

export function TransactionsTable({ rows, total, paging }: { rows: TenantTransaction[]; total: number; paging: TablePage }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const pager = useUrlPager(paging, total)
  const money = statusText(t, 'moneyStatus', MONEY_STATUS)
  return (
    <DataTable
      sortNs="tx"
      rows={rows}
      cols={txCols(t, f, money)}
      rowKey={tx => tx.id}
      pager={pager}
      noun={t('billing.tables.nounTransactions')}
      empty={t('billing.tables.noTransactions')}
      bare
      mobileCard={tx => (
        <div data-list-card="" className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-sm font-medium text-foreground min-w-0 break-all">{tx.order_ref || '-'}</span>
            <StatusBadge status={tx.status} map={money} />
          </div>
          <div className="flex justify-between gap-2 text-xs text-foreground-muted">
            <span>
              {mode(t, tx)} · {day(f, tx.occurred_at)}
            </span>
            <span className="font-semibold text-foreground tabular-nums">{txMoney(tx, tx.gross_amount)}</span>
          </div>
          <div className="flex justify-between gap-2 text-xs text-foreground-muted tabular-nums">
            <span>{t('billing.tables.commissionAmount', { amount: txMoney(tx, tx.platform_commission) })}</span>
            <span>{t('billing.tables.feeAmount', { amount: txMoney(tx, tx.gateway_fee) })}</span>
          </div>
        </div>
      )}
    />
  )
}

const ledgerCols = (t: Translate, f: Formatters): DataCol<LedgerEntry>[] => [
  { key: 'entry', label: t('billing.tables.entry'), sort: e => (LEDGER_LABEL[e.entry_type] ? ledgerText(t, e.entry_type) : e.entry_type), render: e => ledgerText(t, e.entry_type) },
  { key: 'note', label: t('billing.tables.note'), hideBelow: 'lg', sort: e => e.note || '', className: 'max-w-xs truncate', render: e => <span className="text-foreground-muted" title={e.note || undefined}>{e.note || '-'}</span> },
  { key: 'amount', label: t('billing.tables.amount'), num: true, sort: e => Number(e.amount), render: e => <span className={`font-medium ${signTone(Number(e.amount))}`}>{signed(Number(e.amount))}</span> },
  { key: 'date', label: t('billing.tables.date'), sortType: 'date', sort: e => new Date(e.occurred_at).getTime(), render: e => <span className="text-foreground-muted">{day(f, e.occurred_at)}</span> },
]

export function LedgerTable({ rows, total, balance, paging }: { rows: LedgerEntry[]; total: number; balance: number; paging: TablePage }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const pager = useUrlPager(paging, total)
  return (
    <div className="space-y-3 min-w-0">
      <DataTable
        sortNs="ledger"
        rows={rows}
        cols={ledgerCols(t, f)}
        rowKey={e => e.id}
        pager={pager}
        noun={t('billing.tables.nounEntries')}
        empty={t('billing.tables.noEntries')}
        bare
        mobileCard={e => (
          <div data-list-card="" className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground min-w-0 break-words">{ledgerText(t, e.entry_type)}</span>
              <span className={`shrink-0 font-semibold tabular-nums ${signTone(Number(e.amount))}`}>{signed(Number(e.amount))}</span>
            </div>
            <div className="text-xs text-foreground-muted">{day(f, e.occurred_at)}</div>
            {e.note && <div className="text-xs text-foreground-muted break-words">{e.note}</div>}
          </div>
        )}
      />
      <div className="flex items-center justify-between border-t border-border-default pt-3 text-sm font-semibold">
        <span className="text-foreground">{t('billing.tables.balance')}</span>
        <span className={`tabular-nums ${signTone(balance)}`}>{inr(balance)}</span>
      </div>
    </div>
  )
}

type WalletRow = WalletLedgerEntry & { k: string }

const walletCols = (t: Translate, f: Formatters): DataCol<WalletRow>[] => [
  { key: 'type', label: t('billing.tables.type'), sort: e => walletText(t, e), render: e => walletText(t, e) },
  { key: 'ref', label: t('billing.tables.orderAwb'), hideBelow: 'lg', sort: e => e.order_ref || e.awb || '', render: e => <span className="font-mono text-xs text-foreground-secondary">{[e.order_ref, e.awb].filter(Boolean).join(' · ') || '-'}</span> },
  { key: 'note', label: t('billing.tables.note'), hideBelow: 'xl', className: 'max-w-xs truncate', sort: e => e.note || '', render: e => <span className="text-foreground-muted" title={e.note || undefined}>{e.note || '-'}</span> },
  { key: 'amount', label: t('billing.tables.amount'), num: true, sort: e => Number(e.amount), render: e => <span className={`font-medium ${signTone(Number(e.amount))}`}>{signed(Number(e.amount))}</span> },
  { key: 'date', label: t('billing.tables.date'), sortType: 'date', sort: e => new Date(e.occurred_at).getTime(), render: e => <span className="text-foreground-muted">{day(f, e.occurred_at)}</span> },
]

/** One page of the wallet's movements; its total is not counted, so `hasNext` comes from the page. */
export function WalletTable({ rows, paging, hasNext }: { rows: WalletLedgerEntry[]; paging: TablePage; hasNext: boolean }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const pager = useUrlPager(paging, null, hasNext)
  const keyed = rows.map((r, i) => ({ ...r, k: `${r.occurred_at}-${r.awb ?? ''}-${i}` }))
  return (
    <DataTable
      sortNs="wallet"
      rows={keyed}
      cols={walletCols(t, f)}
      rowKey={e => e.k}
      pager={pager}
      noun={t('billing.tables.nounMovements')}
      empty={t('billing.tables.noMovements')}
      bare
      mobileCard={e => (
        <div data-list-card="" className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground min-w-0 break-words">{walletText(t, e)}</span>
            <span className={`shrink-0 font-semibold tabular-nums ${signTone(Number(e.amount))}`}>{signed(Number(e.amount))}</span>
          </div>
          <div className="text-xs text-foreground-muted break-all">
            {day(f, e.occurred_at)}
            {(e.order_ref || e.awb) && ` · ${[e.order_ref, e.awb].filter(Boolean).join(' · ')}`}
          </div>
          {e.note && <div className="text-xs text-foreground-muted break-words">{e.note}</div>}
        </div>
      )}
    />
  )
}

// ── Workspace subscription (lib/billing) ─────────────────────────────────────

const SUBSCRIPTION_STATUS: StatusMap = {
  created: { label: 'Not paid yet', tone: 'amber' },
  authenticated: { label: 'Authorised', tone: 'blue' },
  active: { label: 'Active', tone: 'green' },
  pending: { label: 'Retrying payment', tone: 'amber' },
  halted: { label: 'Payment failed', tone: 'red' },
  paused: { label: 'Paused', tone: 'muted' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
  completed: { label: 'Completed', tone: 'muted' },
  expired: { label: 'Expired', tone: 'muted' },
  superseded: { label: 'Replaced', tone: 'muted' },
  abandoned: { label: 'Abandoned', tone: 'muted' },
}

const LINE_STATUS: StatusMap = {
  trial: { label: 'Trial', tone: 'blue' },
  awaiting_payment: { label: 'Awaiting payment', tone: 'amber' },
  active: { label: 'Active', tone: 'green' },
  ending: { label: 'Ending', tone: 'amber' },
  legacy_wallet: { label: 'Wallet (legacy)', tone: 'muted' },
  ended: { label: 'Ended', tone: 'muted' },
}

export const LINE_KIND_LABEL: Record<string, string> = {
  store_plan: 'Store plan',
  showcase_site: 'Showcase site',
  messaging_addon: 'SMS & WhatsApp add-on',
  ad_free: 'Ad-free store',
  showcase_multilingual: 'Showcase Multilingual',
  other: 'Unassigned',
}

/** A billing line kind in the reader's language; null for a kind without one. */
// i18n-keys: controller.console.billing.lineKinds.*
export const lineKindText = (t: Translate, kind: string) => (LINE_KIND_LABEL[kind] ? t(`billing.lineKinds.${kind}`) : null)

export function SubscriptionBadge({ status }: { status: string | null | undefined }) {
  const t = useTranslations('controller.console')
  return <StatusBadge status={status} map={statusText(t, 'subscriptionStatus', SUBSCRIPTION_STATUS)} />
}

/** An amount in the smallest unit of `currency`; rupees as before. */
const rupees = (paise: number, currency = 'INR') => money(paise / 10 ** minorDigits(currency), currency, 2)

/** The date that matters next for a line: its trial end, its end, or the end of its grace. */
function lineUntil(t: Translate, f: Formatters, l: OverviewLine): string {
  if (l.graceUntil) return t('billing.tables.graceUntil', { date: day(f, l.graceUntil) })
  if (l.status === 'trial' && l.trialEndsAt) return t('billing.tables.trialEnds', { date: day(f, l.trialEndsAt) })
  if (l.endsAt) return t('billing.tables.ends', { date: day(f, l.endsAt) })
  return '-'
}

const lineSub = (t: Translate, l: OverviewLine) => [lineKindText(t, l.kind) ?? humanize(l.kind), l.kind === 'messaging_addon' && l.ref ? humanize(l.ref) : null].filter(Boolean).join(' · ')
const linePrice = (t: Translate, f: Formatters, l: OverviewLine) => (
  <span className="tabular-nums">
    {rupees(l.amountPaise, l.currency)}
    {l.nextAmountPaise != null && l.changesAt && (
      <span className="block text-xs text-foreground-muted">
        {t('billing.tables.amountFrom', { amount: rupees(l.nextAmountPaise, l.currency), date: day(f, l.changesAt) })}
      </span>
    )}
  </span>
)

const lineCols = (t: Translate, f: Formatters, status: StatusMap): DataCol<OverviewLine>[] => [
  {
    key: 'line',
    label: t('billing.tables.line'),
    sort: l => l.label,
    render: l => (
      <div className="min-w-0">
        <p className="font-medium text-foreground break-words">{l.label}</p>
        <p className="text-xs text-foreground-muted">{lineSub(t, l)}</p>
      </div>
    ),
  },
  { key: 'status', label: t('billing.tables.status'), sort: l => l.status, render: l => <StatusBadge status={l.status} map={status} /> },
  { key: 'monthly', label: t('billing.tables.monthly'), num: true, sort: l => l.amountPaise, render: l => linePrice(t, f, l) },
  { key: 'until', label: t('billing.tables.nextDate'), hideBelow: 'lg', sort: l => l.graceUntil || l.trialEndsAt || l.endsAt || '', render: l => <span className="text-foreground-muted">{lineUntil(t, f, l)}</span> },
]

/** What the workspace is billed for (its open billing lines). */
export function BillingLinesTable({ rows }: { rows: OverviewLine[] }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const status = statusText(t, 'lineStatus', LINE_STATUS)
  return (
    <DataTable
      sortNs="lines"
      rows={rows}
      cols={lineCols(t, f, status)}
      rowKey={l => l.id}
      noun={t('billing.tables.nounLines')}
      empty={t('billing.tables.noLines')}
      bare
      mobileCard={l => (
        <div data-list-card="" className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1.5 min-w-0">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-sm font-medium text-foreground min-w-0 break-words">{l.label}</span>
            <StatusBadge status={l.status} map={status} />
          </div>
          <div className="flex justify-between gap-2 text-xs text-foreground-muted">
            <span>{lineUntil(t, f, l)}</span>
            <span className="font-semibold text-foreground tabular-nums">{t('billing.tables.perMonth', { amount: rupees(l.amountPaise, l.currency) })}</span>
          </div>
        </div>
      )}
    />
  )
}

const chargeFor = (t: Translate, c: TenantBillingCharge) => c.lines.map(l => l.label || lineKindText(t, l.kind) || l.kind).join(', ') || t('billing.tables.subscription')
const chargePeriod = (f: Formatters, c: TenantBillingCharge) => (c.periodStart && c.periodEnd ? `${day(f, c.periodStart)} – ${day(f, c.periodEnd)}` : '-')

const chargeCols = (t: Translate, f: Formatters): DataCol<TenantBillingCharge>[] => [
  { key: 'date', label: t('billing.tables.charged'), sortType: 'date', sort: c => new Date(c.chargedAt).getTime(), render: c => <span className="text-foreground-muted">{day(f, c.chargedAt)}</span> },
  { key: 'for', label: t('billing.tables.for'), sort: c => chargeFor(t, c), className: 'max-w-xs truncate', render: c => <span className="text-foreground" title={chargeFor(t, c)}>{chargeFor(t, c)}</span> },
  { key: 'period', label: t('billing.tables.period'), hideBelow: 'lg', sort: c => c.periodStart || '', render: c => <span className="text-foreground-muted">{chargePeriod(f, c)}</span> },
  { key: 'amount', label: t('billing.tables.amount'), num: true, sort: c => c.amountPaise, render: c => <span className="font-medium text-foreground">{rupees(c.amountPaise, c.currency)}</span> },
  {
    key: 'refunded',
    label: t('billing.tables.refunded'),
    num: true,
    hideBelow: 'lg',
    sort: c => c.refundedPaise,
    render: c => (c.refundedPaise > 0 ? <span className="text-red-600 dark:text-red-400">−{rupees(c.refundedPaise, c.currency)}</span> : <span className="text-foreground-muted">-</span>),
  },
  { key: 'payment', label: t('billing.tables.payment'), hideBelow: 'xl', sort: c => c.paymentId, render: c => <span className="font-mono text-xs text-foreground-secondary">{c.paymentId}</span> },
]

/** Successful charges of the workspace subscription, one server page at a time (?cp). */
export function BillingChargesTable({ rows, total, paging }: { rows: TenantBillingCharge[]; total: number; paging: TablePage }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())
  const pager = useUrlPager(paging, total)
  return (
    <DataTable
      sortNs="charges"
      rows={rows}
      cols={chargeCols(t, f)}
      rowKey={c => c.id}
      pager={pager}
      noun={t('billing.tables.nounCharges')}
      empty={t('billing.tables.noCharges')}
      bare
      mobileCard={c => (
        <div data-list-card="" className="rounded-xl border border-border-default bg-surface-elevated p-3 space-y-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground min-w-0 break-words">{chargeFor(t, c)}</span>
            <span className="shrink-0 font-semibold tabular-nums text-foreground">{rupees(c.amountPaise, c.currency)}</span>
          </div>
          <div className="text-xs text-foreground-muted">
            {day(f, c.chargedAt)}
            {c.periodStart && c.periodEnd && ` · ${chargePeriod(f, c)}`}
          </div>
          {c.refundedPaise > 0 && <div className="text-xs text-red-600 dark:text-red-400">{t('billing.tables.refundedAmount', { amount: rupees(c.refundedPaise, c.currency) })}</div>}
          <div className="font-mono text-xs text-foreground-muted break-all">{c.paymentId}</div>
        </div>
      )}
    />
  )
}
