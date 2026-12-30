'use client'

import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, Search, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import { useMoneyText } from '@/components/admin/support/ops-api'
import { Pill, stockText, stockTone } from '@/components/admin/support/ops-ui'
import UnitLabel from '@/components/shared/UnitLabel'
import type { CatalogMatch, OpsContext } from '@/lib/support/inbox-types'
import type { SupportSession } from '@/lib/support/types'
import { chatPath, isWindowClosed, wa } from '../../thread/api'
import { ActBtn, inputCls, Note, Panel } from './ui'

interface Line {
  productId: string
  variantId: string | null
  name: string
  price: number
  qty: number
  out?: boolean
}
interface Review {
  lines: Array<{ productId: string; variantId: string | null; name: string; qty: number; unitPrice: number; lineTotal: number; unit?: { unit: string; display_label: string | null; dimension: string } }>
  skipped: Array<{ name: string; reason: string }>
  total: number
  orderNumber?: string
}
type Mode = 'reorder' | 'new' | 'cash' | 'qr'
interface Done {
  kind: Mode
  orderId?: string
  orderNumber?: string
  total: number
  posted?: boolean
  documents?: { invoice: boolean; receipt: boolean }
}

// i18n-keys: admin.customers.waApp.sell.mode.*
// i18n-keys: admin.customers.waApp.sell.title.*
const MODES: Mode[] = ['reorder', 'new', 'cash', 'qr']

/** Product search inside the field: results hang under it; picking one adds it to the cart. */
function Picker({ onPick }: { onPick: (m: CatalogMatch) => void }) {
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const [q, setQ] = useState('')
  const [found, setFound] = useState<CatalogMatch[] | null>(null)
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    const text = q.trim()
    if (text.length < 2) {
      setFound(null)
      return
    }
    const mine = ++seq.current
    setBusy(true)
    const timer = setTimeout(async () => {
      const r = await wa.api<{ products: CatalogMatch[] }>(`products?q=${encodeURIComponent(text)}`)
      if (mine !== seq.current) return
      setBusy(false)
      setFound(r.ok ? r.data.products ?? [] : [])
    }, 300)
    return () => clearTimeout(timer)
  }, [q])

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute start-2.5 top-2 h-4 w-4 text-foreground-muted" />
      <input value={q} onChange={e => setQ(e.target.value)} aria-label={t('waApp.sell.searchLabel')} placeholder={t('waApp.sell.searchPlaceholder')} className={`${inputCls} ps-8`} />
      {found && q.trim().length >= 2 && (
        <ul className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-border-default bg-surface">
          {!found.length && <li className="px-2.5 py-2 text-xs text-foreground-muted">{busy ? t('waApp.sell.searching') : t('waApp.sell.noMatch')}</li>}
          {found.map(m => (
            <li key={`${m.productId}:${m.variantId ?? ''}`}>
              <button
                type="button"
                disabled={/out/i.test(m.stockStatus)}
                onClick={() => {
                  onPick(m)
                  setQ('')
                  setFound(null)
                }}
                className="flex w-full min-w-0 items-center gap-2 px-2.5 py-1.5 max-md:min-h-control text-start hover:bg-surface-secondary disabled:opacity-50"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-foreground">{m.name}</span>
                  <span className="block text-[11px] text-foreground-muted">{money(m.price)}</span>
                </span>
                <span className="shrink-0">
                  <Pill tone={stockTone(m.stockStatus)}>{stockText(m.stockStatus, m.stockQty)}</Pill>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function CartEditor({ lines, onChange }: { lines: Line[]; onChange: (l: Line[]) => void }) {
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const set = (i: number, qty: number) => onChange(lines.map((l, j) => (j === i ? { ...l, qty: Math.max(1, qty) } : l)))
  return (
    <ul className="space-y-1">
      {lines.map((l, i) => (
        <li key={`${l.productId}:${l.variantId ?? ''}`} className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-foreground">{l.name}</span>
            <span className="block text-[11px] text-foreground-muted">{t('waApp.sell.each', { price: money(l.price) })}</span>
          </span>
          <button type="button" aria-label={t('waApp.sell.fewer', { name: l.name })} onClick={() => set(i, l.qty - 1)} className="flex h-6 max-md:h-control w-6 max-md:w-control shrink-0 items-center justify-center rounded-full border border-border-default text-foreground-secondary"><Minus className="h-3 w-3" /></button>
          <input type="number" min={1} value={l.qty} aria-label={t('waApp.sell.quantity', { name: l.name })} onChange={e => set(i, Math.floor(Number(e.target.value)) || 1)} className="h-7 max-md:h-control w-12 shrink-0 rounded-lg border border-border-default bg-surface px-1 text-center text-xs" />
          <button type="button" aria-label={t('waApp.sell.more', { name: l.name })} onClick={() => set(i, l.qty + 1)} className="flex h-6 max-md:h-control w-6 max-md:w-control shrink-0 items-center justify-center rounded-full border border-border-default text-foreground-secondary"><Plus className="h-3 w-3" /></button>
          <button type="button" aria-label={t('waApp.sell.remove', { name: l.name })} onClick={() => onChange(lines.filter((_, j) => j !== i))} className="flex h-6 max-md:h-control w-6 max-md:w-control shrink-0 items-center justify-center rounded-full text-foreground-muted hover:bg-surface-elevated"><X className="h-3.5 w-3.5" /></button>
        </li>
      ))}
    </ul>
  )
}

/** Sell from the chat: reorder, a new order, a cash sale, a QR-first sale. Nothing is created before the confirm step. */
export default function SellTools({ chat, ctx, reload }: { chat: SupportSession; ctx: OpsContext | null; reload: () => void }) {
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  const [mode, setMode] = useState<Mode | null>(null)
  const [cart, setCart] = useState<Line[]>([])
  const [review, setReview] = useState<Review | null>(null)
  const [cash, setCash] = useState(false)
  const [busy, setBusy] = useState(false)
  const [windowNote, setWindowNote] = useState(false)
  const [done, setDone] = useState<Done | null>(null)
  const [sent, setSent] = useState<Record<string, true>>({})

  const reset = () => {
    setMode(null)
    setCart([])
    setReview(null)
    setCash(false)
    setWindowNote(false)
    setDone(null)
    setSent({})
  }
  const items = () => (review?.lines ?? []).map(l => ({ productId: l.productId, variantId: l.variantId, qty: l.qty, ...(l.unit && { unit: l.unit.unit }) }))
  const fail = (r: { status: number; data?: any; error: string | null }, fallback: string) => {
    if (isWindowClosed(r)) setWindowNote(true)
    else toast.error(r.error ?? fallback)
  }

  const open = async (m: Mode) => {
    reset()
    setMode(m)
    if (m !== 'reorder') return
    setBusy(true)
    const r = await wa.api<Review>(chatPath(chat.id, 'sell'), 'POST', { action: 'reorder_preview' })
    setBusy(false)
    if (r.ok) setReview(r.data)
    else {
      toast.error(r.error ?? t('waApp.sell.lastOrderFailed'))
      setMode(null)
    }
  }

  const price = async () => {
    setBusy(true)
    setWindowNote(false)
    const r = await wa.api<Review>(chatPath(chat.id, 'sell'), 'POST', { action: 'preview', items: cart.map(l => ({ productId: l.productId, variantId: l.variantId, qty: l.qty })) })
    setBusy(false)
    if (r.ok) setReview(r.data)
    else fail(r, t('waApp.sell.priceFailed'))
  }

  const create = async () => {
    if (!mode || !review) return
    setBusy(true)
    setWindowNote(false)
    const body = mode === 'qr' ? { action: 'qr', items: items(), confirm: true } : { action: 'create', items: items(), mode: mode === 'cash' ? 'cash' : 'unpaid', confirm: true, ...(mode === 'cash' ? { cashReceived: cash } : {}) }
    const r = await wa.api<any>(chatPath(chat.id, 'sell'), 'POST', body)
    setBusy(false)
    if (!r.ok) return fail(r, t('waApp.sell.actionFailed'))
    setDone(mode === 'qr' ? { kind: 'qr', total: r.data.amount } : { kind: mode, orderId: r.data.orderId, orderNumber: r.data.orderNumber, total: r.data.total, posted: r.data.posted, documents: r.data.documents })
    setReview(null)
    reload()
  }

  const sendAsk = async (kind: 'payment_link' | 'upi_qr') => {
    if (!done?.orderId) return
    setBusy(true)
    const r = await wa.api(chatPath(chat.id, 'send'), 'POST', { kind, orderId: done.orderId })
    setBusy(false)
    if (r.ok) {
      setSent(s => ({ ...s, [kind]: true }))
      toast.success(kind === 'payment_link' ? t('waApp.sell.linkSentToast') : t('waApp.sell.qrSentToast'))
    } else fail(r, t('waApp.sell.sendFailed'))
  }

  if (ctx && !ctx.customer?.id) return <Note>{t('waApp.sell.saveCustomer')}</Note>
  const cap = ctx?.capabilities
  const windowOpen = ctx?.window?.open ?? false
  const cashShort = mode === 'cash' && !cash

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {MODES.map(m => (
          <button key={m} type="button" aria-pressed={mode === m} disabled={busy || !ctx} onClick={() => open(m)} className={`h-7 whitespace-nowrap rounded-full border px-3 text-xs font-medium disabled:opacity-50 max-md:relative max-md:hit-44 ${mode === m ? 'border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}>
            {t(`waApp.sell.mode.${m}`)}
          </button>
        ))}
      </div>

      {mode && !done && (
        <Panel title={t(`waApp.sell.title.${mode}`)}>
          {mode === 'qr' && !windowOpen && <Note tone="warn">{t('waApp.sell.qrNeedsWindow')}</Note>}
          {mode !== 'reorder' && !review && (
            <>
              <Picker onPick={m => setCart(c => (c.some(l => l.productId === m.productId && l.variantId === m.variantId) ? c.map(l => (l.productId === m.productId && l.variantId === m.variantId ? { ...l, qty: l.qty + 1 } : l)) : [...c, { productId: m.productId, variantId: m.variantId, name: m.name, price: m.price, qty: 1 }]))} />
              {cart.length > 0 && <CartEditor lines={cart} onChange={setCart} />}
              {!cart.length && <Note>{t('waApp.sell.catalogNote')}</Note>}
              <div className="flex flex-wrap items-center gap-2">
                <ActBtn tone="primary" disabled={!cart.length} busy={busy} onClick={price}>{t('waApp.sell.review')}</ActBtn>
                <ActBtn onClick={reset}>{t('waApp.cancel')}</ActBtn>
              </div>
            </>
          )}
          {review && (
            <>
              {review.orderNumber && <Note>{t('waApp.sell.linesOf', { number: review.orderNumber })}</Note>}
              <ul className="space-y-0.5">
                {review.lines.map(l => (
                  <li key={`${l.productId}:${l.variantId ?? ''}:${l.unit?.unit ?? ''}`} className="flex items-baseline gap-2 text-xs">
                    <span className="min-w-0 flex-1 text-foreground [overflow-wrap:anywhere]">{l.name} × {l.qty}{l.unit && <> <UnitLabel label={l.unit.display_label ?? l.unit.unit} dimension={l.unit.dimension} /></>}</span>
                    <span className="shrink-0 text-foreground-secondary">{money(l.lineTotal)}</span>
                  </li>
                ))}
              </ul>
              {review.skipped.length > 0 && <Note tone="warn">{t('waApp.sell.leftOut', { items: review.skipped.map(s => `${s.name} (${s.reason})`).join('; ') })}</Note>}
              {!review.lines.length && <Note tone="warn">{t('waApp.sell.nothing')}</Note>}
              <p className="flex items-baseline justify-between text-xs font-semibold text-foreground"><span>{t('waApp.sell.total')}</span><span>{money(review.total)}</span></p>
              {mode === 'cash' && (
                <label className="flex items-start gap-2 text-xs text-foreground">
                  <input type="checkbox" className="mt-0.5 h-4 w-4" checked={cash} onChange={e => setCash(e.target.checked)} />
                  <span className="min-w-0">{t('waApp.sell.cashReceived', { amount: money(review.total) })}</span>
                </label>
              )}
              <Note>
                {mode === 'cash' ? t('waApp.sell.explain.cash') : mode === 'qr' ? t('waApp.sell.explain.qr') : t('waApp.sell.explain.unpaid')}
              </Note>
              {windowNote && <Note tone="warn">{t('waApp.windowClosed')}</Note>}
              <div className="flex flex-wrap items-center gap-2">
                <ActBtn tone="primary" busy={busy} disabled={!review.lines.length || cashShort || (mode === 'qr' && !windowOpen)} onClick={create}>
                  {mode === 'cash' ? t('waApp.sell.recordCash', { amount: money(review.total) }) : mode === 'qr' ? t('waApp.sell.sendQrAmount', { amount: money(review.total) }) : t('waApp.sell.createUnpaid', { amount: money(review.total) })}
                </ActBtn>
                {mode !== 'reorder' && <ActBtn onClick={() => setReview(null)}>{t('waApp.sell.edit')}</ActBtn>}
                <ActBtn onClick={reset}>{t('waApp.cancel')}</ActBtn>
              </div>
            </>
          )}
        </Panel>
      )}

      {done && (
        <Panel title={done.kind === 'qr' ? t('waApp.sell.qrDone', { amount: money(done.total) }) : t('waApp.sell.orderCreated', { number: done.orderNumber ?? '', amount: money(done.total) })}>
          {done.kind === 'qr' && <Note tone="ok">{t('waApp.sell.documentsFollow')}</Note>}
          {done.kind === 'cash' && (
            <Note tone={done.documents?.invoice || done.documents?.receipt ? 'ok' : 'warn'}>
              {done.documents?.invoice && done.documents?.receipt ? t('waApp.sell.docs.both') : done.documents?.invoice ? t('waApp.sell.docs.invoice') : done.documents?.receipt ? t('waApp.sell.docs.receipt') : t('waApp.sell.docs.none')}
            </Note>
          )}
          {(done.kind === 'new' || done.kind === 'reorder') && (
            <>
              <Note tone="ok">{done.posted ? t('waApp.sell.posted') : t('waApp.sell.notPosted')}</Note>
              <div className="flex flex-wrap gap-2">
                {cap?.paymentLink && <ActBtn busy={busy} disabled={!!sent.payment_link} onClick={() => sendAsk('payment_link')}>{sent.payment_link ? t('waApp.sell.linkSent') : t('waApp.sell.sendLink')}</ActBtn>}
                {cap?.upiQr && windowOpen && <ActBtn busy={busy} disabled={!!sent.upi_qr} onClick={() => sendAsk('upi_qr')}>{sent.upi_qr ? t('waApp.sell.qrSent') : t('waApp.sell.sendQr')}</ActBtn>}
              </div>
              {!cap?.paymentLink && !cap?.upiQr && <Note>{t('waApp.sell.noOnline')}</Note>}
            </>
          )}
          <ActBtn onClick={reset}>{t('waApp.done')}</ActBtn>
        </Panel>
      )}
    </div>
  )
}
