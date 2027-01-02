'use client'

import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { formatMoney, intlTag, zonedToday } from '@jeffi/i18n'
import { Wallet } from 'lucide-react'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { Card } from '../_components/Card'
import { EmptyState } from '../_components/EmptyState'
import { ChoiceChips, fieldCls } from '../../_ui'
import { primaryBtn } from '../../onboard/ui'
import { fmt, fmtDate, fmtIn, fmtWhole, walletEntryLabel, walletEntryNote } from '../_components/finance'
import Pager from '../_components/Pager'
import { signed, tone, toneFill } from '../ledger/MoneyTable'
import Meter from '../billing/Meter'
import MoneyHero, { HeroLabel, HeroStat, HeroStats, Money, heroFigure } from './MoneyHero'
import Rise from './Rise'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'
import { topupAmounts } from '@/lib/billing/topup-amounts'
import { JEFFI_SUPPORT_EMAIL, type PlatformPay } from '@/lib/billing/platform-pay'
import { usdText } from '@controller/lib/ecom/usd'
import { topupBody } from '@controller/lib/billing/topup-body'
import { PaymentSections, UpiManualDialog, cardDisplayConfig, razorpayDisplayConfig, useUpiPayment, type PaymentChoice } from '@/components/payments'

interface Entry { entry_type: string; category: string | null; amount: number; note: string | null; occurred_at: string }

const AMOUNTS = [500, 1000, 2500, 5000]
const MIN_TOPUP = 100
const legend = 'mb-2 text-xs font-semibold text-foreground-muted'
const lift = '[&_button]:transition motion-safe:[&_button:hover]:-translate-y-0.5 [&_button:hover]:shadow-md'
const fmtDay = (s: string, locale: string, timeZone: string) => new Date(s).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric', timeZone })

export default function WalletClient({ initial, keyId, tenantName, upiEnabled = false, pay = 'india', usdRate = null, own = null }: {
  initial: { balance: number; ledger: Entry[] }
  /** A store paying in its own currency: amounts here are in it, with its top-up choices and least amount. */
  own?: { currency: string; min: number; amounts: number[] } | null
  keyId: string
  tenantName: string
  upiEnabled?: boolean
  pay?: PlatformPay
  /** Rupees to the dollar, for the figure beside a card payment from abroad. */
  usdRate?: number | null
}) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const zone = useStoreZone()
  const router = useRouter()
  const india = pay === 'india'
  const [amount, setAmount] = useState(own ? (own.amounts[1] ?? own.amounts[0]) : 1000)
  const money = (n: number) => (own ? formatMoney(Math.abs(n), { currency: own.currency, locale, fractionDigits: Math.round(Math.abs(n) * 100) % 100 ? undefined : 0 }) : fmtWhole(n))
  const exact = (n: number) => (own ? fmtIn(n, own.currency, locale) : fmt(n))
  const sign = (n: number) => (own ? `${n >= 0 ? '+' : '−'}${fmtIn(n, own.currency, locale)}` : signed(n))
  const shown = (n: number, whole = false) => (own ? <bdi>{n < 0 && '−'}{fmtIn(n, own.currency, locale)}</bdi> : <Money value={n} whole={whole} />)
  const min = own?.min ?? MIN_TOPUP
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [method, setMethod] = useState<PaymentChoice>(upiEnabled ? 'upi' : 'razorpay')
  const upi = useUpiPayment({ returnTo: '/dashboard/wallet', apiBase: '/api/ecom/wallet/topup/upi' })
  const viaUpi = upiEnabled && method === 'upi'

  async function topUp() {
    if (viaUpi) {
      setMsg(null)
      await upi.start({ purpose: 'ecom_wallet_topup', amountInr: amount })
      return
    }
    setBusy(true); setMsg(null)
    try {
      const r = await fetch('/api/ecom/wallet/topup/create-order', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(topupBody(amount, own)) })
      const o = await r.json()
      if (!r.ok) throw new Error(o.error)
      if (!(window as any).Razorpay) await new Promise<void>((res, rej) => { const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = () => res(); s.onerror = () => rej(new Error(t('wallet.checkoutFailed'))); document.body.appendChild(s) })
      await new Promise<void>((res, rej) => {
        const rz = new (window as any).Razorpay({
          key: o.keyId || keyId, amount: o.amount, currency: o.currency, order_id: o.orderId, name: 'Jeffi Commerce', description: t('wallet.checkoutDescription', { tenant: tenantName }), theme: { color: '#1c1c20' },
          ...(pay === 'card' ? { config: cardDisplayConfig() } : upiEnabled && { config: razorpayDisplayConfig({ hideUpi: true }) }),
          handler: async (p: any) => {
            const v = await fetch('/api/ecom/wallet/topup/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(p) })
            const d = await v.json(); if (!v.ok) return rej(new Error(d.error)); res()
          },
          modal: { ondismiss: () => rej(new Error(t('wallet.cancelled'))) },
        })
        rz.open()
      })
      setMsg(india ? t('wallet.added', { amount: fmtWhole(amount) }) : t('wallet.addedAbroad', { amount: money(amount) })); router.refresh()
    } catch (e: any) { setMsg(e.message) } finally { setBusy(false) }
  }

  const today = zonedToday(zone)
  const spentToday = initial.ledger.filter(e => e.entry_type === 'debit' && zonedToday(zone, new Date(e.occurred_at)) === today).reduce((a, e) => a + Math.abs(e.amount), 0)
  const lastTopUp = initial.ledger.find(e => e.entry_type === 'recharge')
  const valid = amount >= min
  const due = topupAmounts(amount, india)
  const strong = (chunks: ReactNode) => <strong className="text-foreground">{chunks}</strong>
  const payLabel = busy || upi.busy ? t('wallet.opening') : valid ? t('wallet.pay', { amount: money(due.total) }) : t('wallet.payShort')
  const rows = initial.ledger.slice((page - 1) * 20, page * 20)
  const spend = new Map<string, number>()
  for (const e of initial.ledger) if (e.amount < 0) spend.set(walletEntryLabel(t, e), (spend.get(walletEntryLabel(t, e)) ?? 0) - e.amount)
  const spent = [...spend.values()].reduce((a, v) => a + v, 0)
  const topSpend = [...spend].sort((a, b) => b[1] - a[1]).slice(0, 5)
  return (
    <div className="space-y-6 max-md:space-y-4">
      <WidgetArea area="portal.wallet.summary" kind="blocks" cols={1} className="max-md:space-y-4">
        <MoneyHero key="balance">
          <HeroLabel>{t('wallet.balance')}</HeroLabel>
          <p className={`mt-2 ${heroFigure}`}>{shown(initial.balance)}</p>
          <HeroStats>
            <HeroStat label={t('wallet.spentToday')}>{shown(spentToday)}</HeroStat>
            <HeroStat label={t('wallet.lastTopUp')}>
              {lastTopUp ? <>{shown(lastTopUp.amount, true)}<span className="mt-1 block font-sans text-xs font-normal opacity-75">{fmtDay(lastTopUp.occurred_at, locale, zone)}</span></> : '—'}
            </HeroStat>
          </HeroStats>
        </MoneyHero>
      </WidgetArea>
      <Card title={t('wallet.topUp')}>
        <p className="mb-4 text-sm text-foreground-secondary">{india ? t('wallet.usageNote') : t('wallet.usageNoteAbroad')}</p>
        {pay === 'ask' ? (
          <p className="text-sm text-foreground">
            {t.rich('wallet.ask', {
              email: JEFFI_SUPPORT_EMAIL,
              mail: chunks => <a href={`mailto:${JEFFI_SUPPORT_EMAIL}`} className="font-semibold underline">{chunks}</a>,
            })}
          </p>
        ) : (
          <div className="space-y-5 max-md:space-y-4">
            <div>
              <p className={legend}>{t('wallet.amount')}</p>
              <div className={`flex flex-wrap items-center gap-3 ${lift}`}>
                <ChoiceChips size="md" ariaLabel={t('wallet.topUpAmount')} value={String(amount)} onChange={v => setAmount(Number(v))}
                  options={(own?.amounts ?? AMOUNTS).map(a => ({ value: String(a), label: money(a) }))} />
                <input type="number" min={min} value={amount} onChange={e => setAmount(Number(e.target.value))} aria-label={t('wallet.customAmount')} className={`!h-[38px] w-32 max-w-full rounded-xl bg-surface-elevated px-3 text-sm tabular-nums max-md:!h-control ${fieldCls}`} />
              </div>
              {!valid && <p className="mt-2 text-xs text-foreground-muted">{t('wallet.minimum', { amount: money(min) })}</p>}
            </div>
            {upiEnabled && (
              <div className="max-w-md">
                <PaymentSections compact upi razorpay value={method} onChange={setMethod} />
              </div>
            )}
            <div className="flex flex-col gap-3 border-t border-border-default pt-4 sm:flex-row sm:items-center sm:justify-between">
              {valid && (
                <p className="min-w-0 text-xs tabular-nums text-foreground-muted">
                  {own
                    ? t.rich('wallet.breakdownOwn', { total: money(due.total), strong })
                    : india
                    ? t.rich('wallet.breakdown', { credit: fmtWhole(amount), gst: fmtWhole(due.gst), total: fmtWhole(due.total), strong })
                    : usdRate
                      ? t.rich('wallet.breakdownUsd', { total: fmtWhole(due.total), usd: usdText(due.total, usdRate, locale), strong })
                      : t.rich('wallet.breakdownAbroad', { total: fmtWhole(due.total), strong })}
                </p>
              )}
              <button onClick={topUp} disabled={busy || upi.busy || !valid} title={payLabel} className={`${primaryBtn} w-full max-w-full shrink-0 sm:ms-auto sm:w-auto`}>
                <span className="min-w-0 truncate">{payLabel}</span>
              </button>
            </div>
          </div>
        )}
        {msg && <p className="mt-3 break-words text-sm text-foreground-secondary">{msg}</p>}
        {upi.error && !upi.manual && <p role="alert" className="mt-3 break-words text-sm text-foreground-secondary">{upi.error}</p>}
        <UpiManualDialog manual={upi.manual} busy={upi.busy} error={upi.error} onConfirm={upi.confirmUtr} onClose={upi.dismissManual} />
      </Card>
      {topSpend.length > 0 && (
        <WidgetArea area="portal.wallet.spend" kind="blocks" cols={1} className="max-md:space-y-4">
          <Card key="spend" title={t('wallet.spend.title')}>
            <p className="mb-4 text-sm text-foreground-secondary">{t('wallet.spend.note', { count: initial.ledger.length })}</p>
            <div className="space-y-4">
              {topSpend.map(([label, v]) => <Meter key={label} label={label} detail={`${exact(v)} · ${Math.round((v / spent) * 100)}%`} pct={(v / spent) * 100} />)}
            </div>
          </Card>
        </WidgetArea>
      )}
      <Card title={t('wallet.activity')}>
        {rows.length === 0 ? (
          <EmptyState bare icon={Wallet} title={t('wallet.emptyTitle')} action={{ href: '/dashboard/services', label: t('wallet.browseServices') }}>
            {t('wallet.emptyText')}
          </EmptyState>
        ) : (
          <>
            <ul className="-mx-6 -mb-6 max-md:-mx-4 max-md:-mb-4 divide-y divide-border-default border-t border-border-default sm:hidden">
              {rows.map((e, i) => {
                const note = walletEntryNote(t, e)
                return (
                  <Rise as="li" key={`${page}-${i}`} i={i} className="flex items-start justify-between gap-3 px-6 max-md:px-4 py-3">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium text-foreground">{walletEntryLabel(t, e)}</p>
                      <p className="text-xs text-foreground-muted [overflow-wrap:anywhere]">{fmtDate(e.occurred_at, locale, zone)}{note && ` · ${note}`}</p>
                    </div>
                    <span className={`shrink-0 text-sm font-semibold tabular-nums ${tone(e.amount)}`}>{sign(e.amount)}</span>
                  </Rise>
                )
              })}
            </ul>
            <div className="-mx-6 -mb-6 max-md:-mx-4 max-md:-mb-4 hidden overflow-x-auto sm:block">
              <table className="w-full text-sm min-w-[560px]">
                <thead className="org-mist text-foreground-secondary">
                  {/* i18n-keys: controller.ecom.wallet.col.* */}
                  <tr>{['date', 'type', 'note', 'amount'].map(h => <th key={h} className={`px-6 py-2 text-xs font-semibold ${h === 'amount' ? 'text-end' : 'text-start'}`}>{t(`wallet.col.${h}`)}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {rows.map((e, i) => (
                    <Rise as="tr" key={`${page}-${i}`} i={i}>
                      <td className="px-6 py-2.5 whitespace-nowrap text-foreground-secondary">{fmtDate(e.occurred_at, locale, zone)}</td>
                      <td className="px-6 py-2.5"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${toneFill(e.amount)}`}>{walletEntryLabel(t, e)}</span></td>
                      <td className="px-6 py-2.5 text-xs text-foreground-secondary"><span className="block min-w-[10rem] [overflow-wrap:anywhere]">{walletEntryNote(t, e) ?? '—'}</span></td>
                      <td className={`px-6 py-2.5 text-end font-semibold tabular-nums whitespace-nowrap ${tone(e.amount)}`}>{sign(e.amount)}</td>
                    </Rise>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
      <Pager page={page} total={initial.ledger.length} onPage={setPage} />
    </div>
  )
}
