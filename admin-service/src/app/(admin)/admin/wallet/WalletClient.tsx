'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { topupAmounts } from '@/lib/billing/topup-amounts'
import { JEFFI_SUPPORT_EMAIL } from '@/lib/billing/platform-pay'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { aiFeatureText } from '@/lib/ai/feature-labels'
import { walletChannelText, walletEntryLabel, walletStatusText, walletUnitsText } from '@/lib/admin/wallet-entry-text'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Banner, Card, DataTable, FormButton, FormField, Kpi, ListFilters, OwnCardBody, PageBody, PageHeader, TabActionsHost, TabLinks, badgeCls, fieldInputCls, useActionToast, useFilterQuery, type DataCol, type LoadPage } from '@/components/admin/kit'
import { WALLET_FIELDS, WALLET_SEARCH } from '@/lib/filters/fields/wallet'
import type { WalletEntryDetail } from '@/lib/admin/wallet-entry-detail'
import { ap } from '@/lib/shared/admin-path'
import { PaymentSections, UpiManualDialog, razorpayDisplayConfig, useUpiPayment, type PaymentChoice } from '@/components/payments'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

export type LedgerEntry = {
  id: string
  entry_type: 'recharge' | 'debit' | 'adjustment'
  category: string | null
  amount: string
  external_ref?: string | null
  order_ref: string | null
  awb: string | null
  note: string | null
  occurred_at: string
  detail?: WalletEntryDetail
}
/** The ledger's first page, rendered on the server (no rows on the overview); later pages come through loadPage. */
export type LedgerPage = { rows: LedgerEntry[]; total: number; credit: number; debit: number; pageSize: number }
type Wallet = { balance: number; minBalance: number; currency: string; unlimited?: boolean }
export type WalletTab = 'overview' | 'list'
/** paidBy: the platform's name on calls it paid for (spent is then 0 to the store). */
export type AiSpendRow = { feature: string; calls: number; spent: number; unpaid: number; paidBy?: string }

// The wallet holds Jeffi's charges, in rupees for every store. The minus goes before the sign; an amount that rounds to
// zero has none.
const inr = (n: number) => formatPlatformMoney(Math.abs(n) < 0.005 ? 0 : n, { fractionDigits: 2 })
// Rupee amounts inside the wallet's texts, grouped the Indian way.
const rupees = (n: number) => formatNumber(n)

type T = (key: string, values?: Record<string, string | number>) => string
const categoryLabels = (t: T): Record<string, string> => ({
  shipping_forward: t('wallet.category.shippingForward'),
  shipping_rvp: t('wallet.category.shippingRvp'),
  shipping_correction: t('wallet.category.shippingCorrection'),
  shipping_cancel_credit: t('wallet.category.shippingCancelCredit'),
  recharge: t('wallet.category.recharge'),
  goodwill_credit: t('wallet.category.goodwillCredit'),
  campaign: t('wallet.category.campaign'),
  ai: 'AI',
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  email: t('wallet.category.email'),
  media: t('wallet.category.media'),
  ad_free: t('wallet.category.adFree'),
  messaging_addon: t('wallet.category.messagingAddon'),
  domain: t('wallet.category.domain'),
  infra: t('wallet.category.infra'),
  showcase: t('wallet.category.showcase'),
  adjustment: t('wallet.category.adjustment'),
})
const catOf = (e: LedgerEntry) => e.category || e.entry_type
const STATUS_TONE: Record<string, 'green' | 'amber' | 'red' | 'muted'> = { ok: 'green', sent: 'green', delivered: 'green', read: 'green', pending: 'amber', queued: 'amber', unpaid: 'red', failed: 'red', undelivered: 'red', error: 'red' }

function loadRazorpayScript(): Promise<boolean> {
  return new Promise(resolve => {
    if (typeof window !== 'undefined' && (window as any).Razorpay) return resolve(true)
    const s = document.createElement('script')
    s.src = 'https://checkout.razorpay.com/v1/checkout.js'
    s.onload = () => resolve(true)
    s.onerror = () => resolve(false)
    document.body.appendChild(s)
  })
}

export default function WalletClient({
  initial,
  tab = 'overview',
  tabs = { overview: '/admin/wallet', list: '/admin/wallet?tab=list' },
  aiSpend = [],
  aiSpendDays = 30,
  upiEnabled = false,
  ledger,
  loadPage,
}: {
  initial: Wallet | null
  tab?: WalletTab
  /** Tab links (tabHref: the ledger's keeps its filters). */
  tabs?: Record<WalletTab, string>
  aiSpend?: AiSpendRow[]
  aiSpendDays?: number
  /** The platform takes UPI for top-ups (walletUpiAvailable). */
  upiEnabled?: boolean
  ledger: LedgerPage
  loadPage?: LoadPage<LedgerEntry>
}) {
  const t = useTranslations('admin.commerce')
  const formatters = useStoreFormatters()
  // Delhivery ships only in India, so abroad the platform debits the wallet for messaging and AI alone.
  const india = useStoreIsIndia()
  const jeffiConsole = useStoreConfig().ecomOrigin ?? ecomOrigin()
  const categories = categoryLabels(t)
  const catLabel = (c: string) => categories[c] || c
  const canWrite = useCanWrite('delhivery:write')
  const [wallet, setWallet] = useState<Wallet | null>(initial)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const toast = useActionToast()
  // Top-up responses are toasts; same call sites, no banner.
  const setToast = (v: { ok: boolean; text: string } | null) => v && toast.result(v)
  const [method, setMethod] = useState<PaymentChoice>(upiEnabled ? 'upi' : 'razorpay')
  const upi = useUpiPayment({ returnTo: ap('/admin/wallet'), returnPath: id => ap(`/admin/pay/upi/${id}/return`), apiBase: '/api/admin/financial/wallet/topup/upi' })

  // The ledger's filters and sort live in the URL and are applied on the server; the credit / debit cards
  // total every matching entry.
  const filters = useFilterQuery(WALLET_FIELDS)
  const router = useRouter()

  async function refresh() {
    try {
      const r = await fetch('/api/admin/financial/wallet/topup', { cache: 'no-store' })
      if (r.ok) setWallet(await r.json())
      router.refresh()
      window.dispatchEvent(new Event('wallet:changed'))
    } catch {
      /* keep current */
    }
  }

  async function topUp() {
    const amountInr = Number(amount)
    if (!(amountInr > 0)) return setToast({ ok: false, text: t('wallet.enterAmount') })
    if (upiEnabled && method === 'upi') {
      const started = await upi.start({ purpose: 'wallet_topup', amountInr })
      if (!started) setToast({ ok: false, text: t('wallet.upiStartFailed') })
      return
    }
    setBusy(true)
    setToast(null)
    try {
      if (!(await loadRazorpayScript())) return setToast({ ok: false, text: t('wallet.gatewayFailed') })
      const res = await fetch('/api/admin/financial/wallet/topup/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountInr }),
      })
      const data = await res.json()
      if (!res.ok) return setToast({ ok: false, text: data.error || t('wallet.startFailed') })
      const rzp = new (window as any).Razorpay({
        key: data.key_id,
        amount: data.amount,
        currency: data.currency,
        name: 'Wallet top-up',
        description: 'Delhivery shipping wallet',
        order_id: data.razorpayOrderId,
        ...(upiEnabled && { config: razorpayDisplayConfig({ hideUpi: true }) }),
        handler: async (response: any) => {
          const vres = await fetch('/api/admin/financial/wallet/topup/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            }),
          })
          if (!vres.ok) {
            setToast({ ok: false, text: t('wallet.creditFailed', { id: response.razorpay_payment_id }) })
          } else {
            setToast({ ok: true, text: t('wallet.added', { amount: rupees(amountInr) }) })
            setAmount('')
            refresh()
          }
        },
        modal: { ondismiss: () => setBusy(false) },
      })
      rzp.open()
    } catch {
      setToast({ ok: false, text: t('wallet.networkError') })
    } finally {
      setBusy(false)
    }
  }

  const balance = wallet?.balance ?? 0
  const unlimited = wallet?.unlimited === true
  const low = !unlimited && balance < (wallet?.minBalance ?? 0)

  const when = (iso: string) =>
    formatters.date(iso, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  const cols: DataCol<LedgerEntry>[] = [
    { key: 'date', label: t('wallet.col.when'), sortParam: 'date', sortType: 'date', render: e => <span className="whitespace-nowrap text-foreground-secondary">{when(e.occurred_at)}</span> },
    { key: 'cat', label: t('wallet.col.category'), sortParam: 'cat', render: e => <span className={badgeCls('muted')}>{catLabel(catOf(e))}</span> },
    { key: 'what', label: t('wallet.col.what'), render: e => <EntryWhat e={e} /> },
    {
      key: 'ref',
      label: t('wallet.col.reference'),
      sortParam: 'ref',
      hideBelow: 'md',
      render: e => (
        <span className="text-foreground-secondary">
          {e.order_ref && <span className="me-2">{e.order_ref}</span>}
          {e.awb && <span className="text-foreground-muted"><Ltr>{e.awb}</Ltr></span>}
          {!e.order_ref && !e.awb && <span className="text-foreground-muted">-</span>}
        </span>
      ),
    },
    {
      key: 'amount',
      label: t('wallet.col.amount'),
      num: true,
      sortParam: 'amount',
      render: e => {
        const amt = Number(e.amount)
        return (
          <span className={`font-semibold ${amt >= 0 ? 'text-green-600 dark:text-green-400' : 'text-foreground'}`}>
            {amt >= 0 ? '+' : '−'}
            {inr(Math.abs(amt))}
          </span>
        )
      },
    },
  ]

  return (
    <PageBody>
      <PageHeader
        title={india ? t('wallet.title') : t('wallet.abroad.title')}
        description={india ? t('wallet.description') : t('wallet.abroad.description')}
      />

      <TabActionsHost keepLine={tab === 'list'}>
        <TabLinks
          value={tab}
          tabs={[
            { id: 'overview', label: t('shared.overviewTabs.overview'), href: tabs.overview },
            { id: 'list', label: t('wallet.ledger'), href: tabs.list },
          ]}
        />

        <WidgetArea area="wallet.overview.kpis">
          <Kpi
            label={t('wallet.balance')}
            value={unlimited ? t('wallet.unlimited') : inr(balance)}
            sub={unlimited ? t('wallet.netRecorded', { amount: inr(balance) }) : low ? t('wallet.belowMinimum', { amount: inr(wallet?.minBalance ?? 0) }) : t('wallet.minimum', { amount: inr(wallet?.minBalance ?? 0) })}
            highlight
          />
          <Kpi label={filters ? t('wallet.creditsFiltered') : t('wallet.credits')} value={inr(ledger.credit)} sub={t('wallet.creditsSub')} />
          <Kpi label={filters ? t('wallet.debitsFiltered') : t('wallet.debits')} value={inr(ledger.debit)} sub={india ? t('wallet.debitsSub') : t('wallet.abroad.debitsSub')} />
        </WidgetArea>

        {low && <Banner ok={false}>{india ? t('wallet.lowBanner') : t('wallet.abroad.lowBanner')}</Banner>}

        {tab === 'list' ? (
          <Card title={t('wallet.ledger')} flush>
            <div className="px-4 pb-4 sm:px-5">
              <ListFilters entity="wallet" fields={WALLET_FIELDS} search={WALLET_SEARCH} noun={t('wallet.entriesTitle')} tab="list" exportable />
            </div>
            <DataTable<LedgerEntry>
              bare
              mode="server"
              loadPage={loadPage}
              rows={ledger.rows}
              total={ledger.total}
              page={1}
              pageSize={ledger.pageSize}
              noun={t('wallet.entries')}
              cols={cols}
              rowKey={e => e.id}
              exportKey="wallet"
              ownColumns={{ list: 'wallet' }}
              cardHead={{ title: 'what', amount: 'amount' }}
              empty={t('wallet.noEntries')}
              mobileCard={e => {
                const cell = (key: string) => cols.find(c => c.key === key)!.render(e)
                return (
                  <div data-list-card="" className="space-y-1.5 rounded-xl border border-border-default bg-surface-elevated p-4 text-sm">
                    <OwnCardBody id={e.id}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 [overflow-wrap:anywhere]">{cell('what')}</div>
                        <span className="shrink-0 whitespace-nowrap tabular-nums">{cell('amount')}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        {cell('date')}
                        {cell('cat')}
                      </div>
                    </OwnCardBody>
                  </div>
                )
              }}
            />
          </Card>
        ) : (
          <>
            {!india && !unlimited && (
              <Card title={t('wallet.topUp')}>
                <p className="text-sm text-foreground-secondary">
                  {t.rich('wallet.abroad.topUp', {
                    email: JEFFI_SUPPORT_EMAIL,
                    console: chunks => <a href={`${jeffiConsole}/dashboard/wallet`} target="_blank" rel="noopener noreferrer" className="font-medium text-foreground underline">{chunks}</a>,
                    mail: chunks => <a href={`mailto:${JEFFI_SUPPORT_EMAIL}`} className="font-medium text-foreground underline">{chunks}</a>,
                  })}
                </p>
              </Card>
            )}
            {india && canWrite && !unlimited && (
              <Card title={t('wallet.topUp')}>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="w-40">
                    <FormField label={t('wallet.amountInr')} htmlFor="wallet-topup">
                      <input id="wallet-topup" type="number" min="1" step="1" value={amount} onChange={e => setAmount(e.target.value)} placeholder="2000" className={fieldInputCls} />
                    </FormField>
                  </div>
                  <FormButton type="button" onClick={topUp} pending={busy || upi.busy} pendingLabel={t('wallet.processing')}>
                    {t('wallet.topUp')}
                  </FormButton>
                  {Number(amount) > 0 && (
                    <span className="pb-1.5 text-xs tabular-nums text-foreground-muted">
                      {t('wallet.preview', {
                        amount: rupees(Number(amount)),
                        gst: rupees(topupAmounts(Number(amount)).gst),
                        total: rupees(topupAmounts(Number(amount)).total),
                      })}
                    </span>
                  )}
                </div>
                {upiEnabled && (
                  <div className="mt-4 max-w-md">
                    <PaymentSections compact upi razorpay value={method} onChange={setMethod} />
                  </div>
                )}
                <UpiManualDialog manual={upi.manual} busy={upi.busy} error={upi.error} onConfirm={upi.confirmUtr} onClose={upi.dismissManual} />
              </Card>
            )}

            {aiSpend.length > 0 && <AiSpendSection rows={aiSpend} days={aiSpendDays} />}
          </>
        )}
      </TabActionsHost>
    </PageBody>
  )
}

/** One ledger entry in words: what it paid for, with the model / channel, units and status when the usage log has them. */
function EntryWhat({ e }: { e: LedgerEntry }) {
  const t = useTranslations('admin.core')
  const d = e.detail
  // The Category column already names the kind; with no detail or note there is nothing more to say.
  const label = walletEntryLabel(t, d, e.note)
  const meta = d ? [d.model, d.channel && d.kind !== 'email' ? walletChannelText(t, d.channel) : null, walletUnitsText(t, d)].filter(Boolean).join(' · ') : ''
  const status = d?.status
  return (
    <span className="block min-w-0 max-w-[360px] whitespace-normal break-words">
      <span className="text-foreground">{label}</span>
      {status && <span className={`ms-2 ${badgeCls(STATUS_TONE[status.toLowerCase()] ?? 'muted')}`}>{walletStatusText(t, status)}</span>}
      {meta && <span className="block text-xs text-foreground-muted">{meta}</span>}
      {(e.order_ref || e.awb) && <span className="block text-xs text-foreground-muted md:hidden">{[e.order_ref, e.awb].filter(Boolean).join(' · ')}</span>}
    </span>
  )
}

function AiSpendSection({ rows, days }: { rows: AiSpendRow[]; days: number }) {
  const t = useTranslations('admin.commerce')
  const core = useTranslations('admin.core')
  const formatters = useStoreFormatters()
  const total = rows.reduce((a, r) => a + r.spent, 0)
  const unpaid = rows.reduce((a, r) => a + r.unpaid, 0)
  const cols: DataCol<AiSpendRow>[] = [
    { key: 'feature', label: t('wallet.col.feature'), sort: r => aiFeatureText(core, r.feature).toLowerCase(), render: r => <span className="text-foreground">{aiFeatureText(core, r.feature)}{r.paidBy && <span className={`ms-2 ${badgeCls('green')}`}>{t('wallet.freePaidBy', { name: r.paidBy })}</span>}</span> },
    { key: 'calls', label: t('wallet.col.calls'), num: true, sort: r => r.calls, render: r => <span className="text-foreground-secondary">{formatters.number(r.calls)}</span> },
    { key: 'spent', label: t('wallet.col.spent'), num: true, sort: r => r.spent, render: r => <span className="font-semibold text-foreground">{inr(r.spent)}</span> },
  ]
  return (
    <Card
      title={t('wallet.aiSpendTitle', { days })}
      flush
      action={
        <p className="text-sm tabular-nums text-foreground-secondary">
          {inr(total)}
          {unpaid > 0 && <span className="ms-2 text-amber-600 dark:text-amber-400">{t('wallet.unpaidCalls', { count: unpaid })}</span>}
        </p>
      }
    >
      <DataTable<AiSpendRow> bare paged autoCards sortNs="ai" rows={rows} cols={cols} rowKey={r => `${r.feature}${r.paidBy ? ':free' : ''}`} />
    </Card>
  )
}
