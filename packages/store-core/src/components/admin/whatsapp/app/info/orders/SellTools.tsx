'use client'

import { useEffect, useRef, useState } from 'react'
import { Minus, Plus, Search, X } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { inr } from '@/components/admin/support/ops-api'
import { Pill, stockText, stockTone } from '@/components/admin/support/ops-ui'
import type { CatalogMatch, OpsContext } from '@/lib/support/inbox-types'
import type { SupportSession } from '@/lib/support/types'
import { chatPath, isWindowClosed, WINDOW_CLOSED, wa } from '../../thread/api'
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
  lines: Array<{ productId: string; variantId: string | null; name: string; qty: number; unitPrice: number; lineTotal: number }>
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

const MODES: Array<{ mode: Mode; label: string }> = [
  { mode: 'reorder', label: 'Reorder last order' },
  { mode: 'new', label: 'New order' },
  { mode: 'cash', label: 'Cash sale' },
  { mode: 'qr', label: 'QR-first sale' },
]
const TITLE: Record<Mode, string> = { reorder: 'Repeat the last order', new: 'New order', cash: 'Cash sale', qr: 'QR-first sale' }

/** Product search inside the field: results hang under it; picking one adds it to the cart. */
function Picker({ onPick }: { onPick: (m: CatalogMatch) => void }) {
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
    const t = setTimeout(async () => {
      const r = await wa.api<{ products: CatalogMatch[] }>(`products?q=${encodeURIComponent(text)}`)
      if (mine !== seq.current) return
      setBusy(false)
      setFound(r.ok ? r.data.products ?? [] : [])
    }, 300)
    return () => clearTimeout(t)
  }, [q])

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-foreground-muted" />
      <input value={q} onChange={e => setQ(e.target.value)} aria-label="Search products" placeholder="Search products to add" className={`${inputCls} pl-8`} />
      {found && q.trim().length >= 2 && (
        <ul className="mt-1 max-h-56 overflow-y-auto rounded-lg border border-border-default bg-surface">
          {!found.length && <li className="px-2.5 py-2 text-xs text-foreground-muted">{busy ? 'Searching…' : 'No product matches.'}</li>}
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
                className="flex w-full min-w-0 items-center gap-2 px-2.5 py-1.5 text-left hover:bg-surface-secondary disabled:opacity-50"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-foreground">{m.name}</span>
                  <span className="block text-[11px] text-foreground-muted">{inr(m.price)}</span>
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
  const set = (i: number, qty: number) => onChange(lines.map((l, j) => (j === i ? { ...l, qty: Math.max(1, qty) } : l)))
  return (
    <ul className="space-y-1">
      {lines.map((l, i) => (
        <li key={`${l.productId}:${l.variantId ?? ''}`} className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-foreground">{l.name}</span>
            <span className="block text-[11px] text-foreground-muted">{inr(l.price)} each</span>
          </span>
          <button type="button" aria-label={`Fewer ${l.name}`} onClick={() => set(i, l.qty - 1)} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border-default text-foreground-secondary"><Minus className="h-3 w-3" /></button>
          <input type="number" min={1} value={l.qty} aria-label={`Quantity of ${l.name}`} onChange={e => set(i, Math.floor(Number(e.target.value)) || 1)} className="h-7 w-12 shrink-0 rounded-lg border border-border-default bg-surface px-1 text-center text-xs" />
          <button type="button" aria-label={`More ${l.name}`} onClick={() => set(i, l.qty + 1)} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border-default text-foreground-secondary"><Plus className="h-3 w-3" /></button>
          <button type="button" aria-label={`Remove ${l.name}`} onClick={() => onChange(lines.filter((_, j) => j !== i))} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-foreground-muted hover:bg-surface-elevated"><X className="h-3.5 w-3.5" /></button>
        </li>
      ))}
    </ul>
  )
}

/** Sell from the chat: reorder, a new order, a cash sale, a QR-first sale. Nothing is created before the confirm step. */
export default function SellTools({ chat, ctx, reload }: { chat: SupportSession; ctx: OpsContext | null; reload: () => void }) {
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
  const items = () => (review?.lines ?? []).map(l => ({ productId: l.productId, variantId: l.variantId, qty: l.qty }))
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
      toast.error(r.error ?? 'Could not load the last order')
      setMode(null)
    }
  }

  const price = async () => {
    setBusy(true)
    setWindowNote(false)
    const r = await wa.api<Review>(chatPath(chat.id, 'sell'), 'POST', { action: 'preview', items: cart.map(l => ({ productId: l.productId, variantId: l.variantId, qty: l.qty })) })
    setBusy(false)
    if (r.ok) setReview(r.data)
    else fail(r, 'Could not price the order')
  }

  const create = async () => {
    if (!mode || !review) return
    setBusy(true)
    setWindowNote(false)
    const body = mode === 'qr' ? { action: 'qr', items: items(), confirm: true } : { action: 'create', items: items(), mode: mode === 'cash' ? 'cash' : 'unpaid', confirm: true, ...(mode === 'cash' ? { cashReceived: cash } : {}) }
    const r = await wa.api<any>(chatPath(chat.id, 'sell'), 'POST', body)
    setBusy(false)
    if (!r.ok) return fail(r, 'That could not be done')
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
      toast.success(kind === 'payment_link' ? 'Payment link sent' : 'UPI QR sent')
    } else fail(r, 'Could not send that')
  }

  if (ctx && !ctx.customer?.id) return <Note>Save the customer first: add their name in the customer panel below, then sell from here.</Note>
  const cap = ctx?.capabilities
  const windowOpen = ctx?.window?.open ?? false
  const cashShort = mode === 'cash' && !cash

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {MODES.map(m => (
          <button key={m.mode} type="button" aria-pressed={mode === m.mode} disabled={busy || !ctx} onClick={() => open(m.mode)} className={`h-7 whitespace-nowrap rounded-full border px-3 text-xs font-medium disabled:opacity-50 ${mode === m.mode ? 'border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}>
            {m.label}
          </button>
        ))}
      </div>

      {mode && !done && (
        <Panel title={TITLE[mode]}>
          {mode === 'qr' && !windowOpen && <Note tone="warn">{WINDOW_CLOSED} The QR goes into the chat, so it needs the window open.</Note>}
          {mode !== 'reorder' && !review && (
            <>
              <Picker onPick={m => setCart(c => (c.some(l => l.productId === m.productId && l.variantId === m.variantId) ? c.map(l => (l.productId === m.productId && l.variantId === m.variantId ? { ...l, qty: l.qty + 1 } : l)) : [...c, { productId: m.productId, variantId: m.variantId, name: m.name, price: m.price, qty: 1 }]))} />
              {cart.length > 0 && <CartEditor lines={cart} onChange={setCart} />}
              {!cart.length && <Note>Catalog prices only. Delivery address is the customer’s default one.</Note>}
              <div className="flex flex-wrap items-center gap-2">
                <ActBtn tone="primary" disabled={!cart.length} busy={busy} onClick={price}>Review order</ActBtn>
                <ActBtn onClick={reset}>Cancel</ActBtn>
              </div>
            </>
          )}
          {review && (
            <>
              {review.orderNumber && <Note>Lines of order #{review.orderNumber} at today’s catalog prices.</Note>}
              <ul className="space-y-0.5">
                {review.lines.map(l => (
                  <li key={`${l.productId}:${l.variantId ?? ''}`} className="flex items-baseline gap-2 text-xs">
                    <span className="min-w-0 flex-1 text-foreground [overflow-wrap:anywhere]">{l.name} × {l.qty}</span>
                    <span className="shrink-0 text-foreground-secondary">{inr(l.lineTotal)}</span>
                  </li>
                ))}
              </ul>
              {review.skipped.length > 0 && <Note tone="warn">Left out: {review.skipped.map(s => `${s.name} (${s.reason})`).join('; ')}</Note>}
              {!review.lines.length && <Note tone="warn">Nothing here can be ordered right now.</Note>}
              <p className="flex items-baseline justify-between text-xs font-semibold text-foreground"><span>Total, GST included</span><span>{inr(review.total)}</span></p>
              {mode === 'cash' && (
                <label className="flex items-start gap-2 text-xs text-foreground">
                  <input type="checkbox" className="mt-0.5 h-4 w-4" checked={cash} onChange={e => setCash(e.target.checked)} />
                  <span className="min-w-0">Cash received: {inr(review.total)} in hand from the customer</span>
                </label>
              )}
              <Note>
                {mode === 'cash' ? 'Records a paid cash sale and sends the invoice and receipt into the chat.' : mode === 'qr' ? 'Sends a one-time UPI QR into the chat. The invoice is created when the payment lands.' : 'Creates an unpaid order to ship to this customer. You send the payment link or UPI QR next.'}
              </Note>
              {windowNote && <Note tone="warn">{WINDOW_CLOSED}</Note>}
              <div className="flex flex-wrap items-center gap-2">
                <ActBtn tone="primary" busy={busy} disabled={!review.lines.length || cashShort || (mode === 'qr' && !windowOpen)} onClick={create}>
                  {mode === 'cash' ? `Record cash sale · ${inr(review.total)}` : mode === 'qr' ? `Send UPI QR · ${inr(review.total)}` : `Create unpaid order · ${inr(review.total)}`}
                </ActBtn>
                {mode !== 'reorder' && <ActBtn onClick={() => setReview(null)}>Edit</ActBtn>}
                <ActBtn onClick={reset}>Cancel</ActBtn>
              </div>
            </>
          )}
        </Panel>
      )}

      {done && (
        <Panel title={done.kind === 'qr' ? `UPI QR for ${inr(done.total)} sent` : `Order #${done.orderNumber} created · ${inr(done.total)}`}>
          {done.kind === 'qr' && <Note tone="ok">The invoice and receipt follow in the chat when the payment arrives.</Note>}
          {done.kind === 'cash' && (
            <Note tone={done.documents?.invoice || done.documents?.receipt ? 'ok' : 'warn'}>
              {done.documents?.invoice && done.documents?.receipt ? 'Invoice and receipt sent.' : done.documents?.invoice ? 'Invoice sent.' : done.documents?.receipt ? 'Receipt sent.' : 'Recorded. The documents could not go out; send them from Documents.'}
            </Note>
          )}
          {(done.kind === 'new' || done.kind === 'reorder') && (
            <>
              <Note tone="ok">{done.posted ? 'The order summary is in the chat.' : 'Created. The 24-hour window is closed, so nothing was posted; a payment link goes out as an approved template.'}</Note>
              <div className="flex flex-wrap gap-2">
                {cap?.paymentLink && <ActBtn busy={busy} disabled={!!sent.payment_link} onClick={() => sendAsk('payment_link')}>{sent.payment_link ? 'Link sent' : 'Send payment link'}</ActBtn>}
                {cap?.upiQr && windowOpen && <ActBtn busy={busy} disabled={!!sent.upi_qr} onClick={() => sendAsk('upi_qr')}>{sent.upi_qr ? 'QR sent' : 'Send UPI QR'}</ActBtn>}
              </div>
              {!cap?.paymentLink && !cap?.upiQr && <Note>This store has no online payment set up, so collect the payment by hand.</Note>}
            </>
          )}
          <ActBtn onClick={reset}>Done</ActBtn>
        </Panel>
      )}
    </div>
  )
}
