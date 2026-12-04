'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { topupAmounts } from '@/lib/billing/topup-amounts'
import { aiFeatureLabel } from '@/lib/ai/feature-labels'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Banner, Card, DataTable, FormButton, FormField, Kpi, KpiGrid, ListFilters, PageBody, PageHeader, badgeCls, fieldInputCls, useActionToast, useFilterQuery, type DataCol, type LoadPage } from '@/components/admin/kit'
import { WALLET_FIELDS, WALLET_SEARCH } from '@/lib/filters/fields/wallet'
import type { WalletEntryDetail } from '@/lib/admin/wallet-entry-detail'
import { ap } from '@/lib/shared/admin-path'
import { PaymentSections, UpiManualDialog, razorpayDisplayConfig, useUpiPayment, type PaymentChoice } from '@/components/payments'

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
/** The ledger's first page, rendered on the server; later pages come through loadPage. */
export type LedgerPage = { rows: LedgerEntry[]; total: number; credit: number; debit: number; pageSize: number }
type Wallet = { balance: number; minBalance: number; currency: string; unlimited?: boolean }
/** paidBy: the platform's name on calls it paid for (spent is then 0 to the store). */
export type AiSpendRow = { feature: string; calls: number; spent: number; unpaid: number; paidBy?: string }

const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const CATEGORY_LABEL: Record<string, string> = {
  shipping_forward: 'Shipping — forward',
  shipping_rvp: 'Shipping — return pickup',
  shipping_correction: 'Shipping — correction',
  shipping_cancel_credit: 'Shipping — cancelled (credit)',
  recharge: 'Recharge',
  goodwill_credit: 'Goodwill credit',
  campaign: 'Campaign',
  ai: 'AI',
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  email: 'Email',
  media: 'Media',
  ad_free: 'Ad-free',
  messaging_addon: 'SMS & WhatsApp add-on',
  domain: 'Domain',
  infra: 'Servers',
  showcase: 'Showcase site',
  adjustment: 'Adjustment',
}
const catOf = (e: LedgerEntry) => e.category || e.entry_type
const catLabel = (c: string) => CATEGORY_LABEL[c] || c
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
  aiSpend = [],
  aiSpendDays = 30,
  upiEnabled = false,
  ledger,
  loadPage,
}: {
  initial: Wallet | null
  aiSpend?: AiSpendRow[]
  aiSpendDays?: number
  /** The platform takes UPI for top-ups (walletUpiAvailable). */
  upiEnabled?: boolean
  ledger: LedgerPage
  loadPage?: LoadPage<LedgerEntry>
}) {
  const canWrite = useCanWrite('delhivery:write')
  const [wallet, setWallet] = useState<Wallet | null>(initial)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const toast = useActionToast()
  // Top-up responses are toasts; same call sites, no banner.
  const setToast = (t: { ok: boolean; text: string } | null) => t && toast.result(t)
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
    if (!(amountInr > 0)) return setToast({ ok: false, text: 'Enter an amount greater than zero.' })
    if (upiEnabled && method === 'upi') {
      const started = await upi.start({ purpose: 'wallet_topup', amountInr })
      if (!started) setToast({ ok: false, text: 'Could not start the UPI payment. Try again or use another method.' })
      return
    }
    setBusy(true)
    setToast(null)
    try {
      if (!(await loadRazorpayScript())) return setToast({ ok: false, text: 'Failed to load payment gateway.' })
      const res = await fetch('/api/admin/financial/wallet/topup/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountInr }),
      })
      const data = await res.json()
      if (!res.ok) return setToast({ ok: false, text: data.error || 'Failed to start top-up' })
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
            setToast({ ok: false, text: `Paid, but crediting failed. Payment ID: ${response.razorpay_payment_id}` })
          } else {
            setToast({ ok: true, text: `Added ₹${amountInr.toLocaleString('en-IN')} to the wallet. The tax invoice is on its way to your email.` })
            setAmount('')
            refresh()
          }
        },
        modal: { ondismiss: () => setBusy(false) },
      })
      rzp.open()
    } catch {
      setToast({ ok: false, text: 'Network error' })
    } finally {
      setBusy(false)
    }
  }

  const balance = wallet?.balance ?? 0
  const unlimited = wallet?.unlimited === true
  const low = !unlimited && balance < (wallet?.minBalance ?? 0)

  const when = (iso: string) =>
    new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })
  const cols: DataCol<LedgerEntry>[] = [
    { key: 'date', label: 'When', sortParam: 'date', sortType: 'date', render: e => <span className="whitespace-nowrap text-foreground-secondary">{when(e.occurred_at)}</span> },
    { key: 'cat', label: 'Category', sortParam: 'cat', render: e => <span className={badgeCls('muted')}>{catLabel(catOf(e))}</span> },
    { key: 'what', label: 'What', render: e => <EntryWhat e={e} /> },
    {
      key: 'ref',
      label: 'Reference',
      sortParam: 'ref',
      hideBelow: 'md',
      render: e => (
        <span className="text-foreground-secondary">
          {e.order_ref && <span className="mr-2">{e.order_ref}</span>}
          {e.awb && <span className="text-foreground-muted">{e.awb}</span>}
          {!e.order_ref && !e.awb && <span className="text-foreground-muted">-</span>}
        </span>
      ),
    },
    {
      key: 'amount',
      label: 'Amount',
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
        title="Shipping Wallet"
        description="Prepaid balance the platform debits for Delhivery charges (forward shipments, return pickups, corrections), messaging and AI."
      />

      <KpiGrid>
        <Kpi
          label="Balance"
          value={unlimited ? 'Unlimited' : inr(balance)}
          sub={unlimited ? `net ${inr(balance)} · every charge is still recorded` : low ? `below minimum ${inr(wallet?.minBalance ?? 0)}` : `minimum ${inr(wallet?.minBalance ?? 0)}`}
          highlight
        />
        <Kpi label={filters ? 'Credits (filtered)' : 'Credits'} value={inr(ledger.credit)} sub="recharges + credits" />
        <Kpi label={filters ? 'Debits (filtered)' : 'Debits'} value={inr(ledger.debit)} sub="shipping + charges" />
      </KpiGrid>

      {low && <Banner ok={false}>Balance is below the minimum. Shipments may be blocked.</Banner>}

      {canWrite && !unlimited && (
        <Card title="Top up">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-40">
              <FormField label="Amount (₹)" htmlFor="wallet-topup">
                <input id="wallet-topup" type="number" min="1" step="1" value={amount} onChange={e => setAmount(e.target.value)} placeholder="2000" className={fieldInputCls} />
              </FormField>
            </div>
            <FormButton type="button" onClick={topUp} pending={busy || upi.busy} pendingLabel="Processing…">
              Top up
            </FormButton>
            {Number(amount) > 0 && (
              <span className="pb-1.5 text-xs tabular-nums text-foreground-muted">
                ₹{Number(amount).toLocaleString('en-IN')} credit + ₹{topupAmounts(Number(amount)).gst.toLocaleString('en-IN')} GST (18%) = pay ₹{topupAmounts(Number(amount)).total.toLocaleString('en-IN')} · tax invoice emailed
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

      <Card title="Ledger" flush>
        <div className="px-4 pb-4 sm:px-5">
          <ListFilters entity="wallet" fields={WALLET_FIELDS} search={WALLET_SEARCH} noun="Entries" exportable />
        </div>
        <DataTable<LedgerEntry>
          bare
          mode="server"
          loadPage={loadPage}
          rows={ledger.rows}
          total={ledger.total}
          page={1}
          pageSize={ledger.pageSize}
          noun="entries"
          cols={cols}
          rowKey={e => e.id}
          exportKey="wallet"
          empty="No matching entries."
          mobileCard={e => {
            const cell = (key: string) => cols.find(c => c.key === key)!.render(e)
            return (
              <div className="mx-3 space-y-1.5 rounded-xl border border-border-default bg-surface-elevated px-3 py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 [overflow-wrap:anywhere]">{cell('what')}</div>
                  <span className="shrink-0 whitespace-nowrap tabular-nums">{cell('amount')}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  {cell('date')}
                  {cell('cat')}
                </div>
              </div>
            )
          }}
        />
      </Card>
    </PageBody>
  )
}

/** One ledger entry in words: what it paid for, with the model / channel, units and status when the usage log has them. */
function EntryWhat({ e }: { e: LedgerEntry }) {
  const d = e.detail
  // The Category column already names the kind; with no detail or note there is nothing more to say.
  const label = d?.label || e.note || '-'
  const meta = d ? [d.model, d.channel && d.kind !== 'email' ? d.channel : null, d.units].filter(Boolean).join(' · ') : ''
  const status = d?.status
  return (
    <span className="block min-w-0">
      <span className="text-foreground">{label}</span>
      {status && <span className={`ml-2 ${badgeCls(STATUS_TONE[status.toLowerCase()] ?? 'muted')}`}>{status}</span>}
      {meta && <span className="block text-xs text-foreground-muted">{meta}</span>}
      {(e.order_ref || e.awb) && <span className="block text-xs text-foreground-muted md:hidden">{[e.order_ref, e.awb].filter(Boolean).join(' · ')}</span>}
    </span>
  )
}

function AiSpendSection({ rows, days }: { rows: AiSpendRow[]; days: number }) {
  const total = rows.reduce((a, r) => a + r.spent, 0)
  const unpaid = rows.reduce((a, r) => a + r.unpaid, 0)
  const cols: DataCol<AiSpendRow>[] = [
    { key: 'feature', label: 'Feature', sort: r => aiFeatureLabel(r.feature).toLowerCase(), render: r => <span className="text-foreground">{aiFeatureLabel(r.feature)}{r.paidBy && <span className={`ml-2 ${badgeCls('green')}`}>Free (paid by {r.paidBy})</span>}</span> },
    { key: 'calls', label: 'Calls', num: true, sort: r => r.calls, render: r => <span className="text-foreground-secondary">{r.calls.toLocaleString('en-IN')}</span> },
    { key: 'spent', label: 'Spent', num: true, sort: r => r.spent, render: r => <span className="font-semibold text-foreground">{inr(r.spent)}</span> },
  ]
  return (
    <Card
      title={`AI spend, last ${days} days`}
      flush
      action={
        <p className="text-sm tabular-nums text-foreground-secondary">
          {inr(total)}
          {unpaid > 0 && <span className="ml-2 text-amber-600 dark:text-amber-400">{unpaid} unpaid calls</span>}
        </p>
      }
    >
      <DataTable<AiSpendRow> bare paged sortNs="ai" rows={rows} cols={cols} rowKey={r => `${r.feature}${r.paidBy ? ':free' : ''}`} />
    </Card>
  )
}
