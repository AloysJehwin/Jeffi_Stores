'use client'

import { useState } from 'react'
import { Loader2, ShoppingCart } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useMoneyText } from '@/components/admin/support/ops-api'
import type { CartPayload } from '@/lib/support/types'
import { chatPath, wa } from './api'

interface PricedLine { productId: string; variantId: string | null; name: string; qty: number; unitPrice: number; lineTotal: number }
interface Preview { lines: PricedLine[]; skipped: Array<{ name: string; reason: string }>; total: number }
type Step = { s: 'idle' } | { s: 'busy' } | { s: 'preview'; p: Preview } | { s: 'creating'; p: Preview } | { s: 'done'; orderNumber: string }

/** A cart the customer sent from the catalog: lines, total, note, and the quotation / order actions. */
export default function CartCard({ chatId, cart, onQuote }: { chatId: string; cart: CartPayload; onQuote: () => void }) {
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const canWrite = useCanWrite('whatsapp')
  const [step, setStep] = useState<Step>({ s: 'idle' })
  const [error, setError] = useState<string | null>(null)
  const matched = cart.items.filter(i => i.productId)
  const items = matched.map(i => ({ productId: i.productId, variantId: i.variantId, qty: i.quantity * (i.each ?? 1), name: i.name ?? undefined }))
  const sell = chatPath(chatId, 'sell')

  const preview = async () => {
    setError(null)
    setStep({ s: 'busy' })
    const r = await wa.api<Preview>(sell, 'POST', { action: 'preview', items })
    if (r.ok) setStep({ s: 'preview', p: r.data })
    else {
      setError(r.error ?? t('waThread.cart.priceFailed'))
      setStep({ s: 'idle' })
    }
  }
  const create = async (p: Preview) => {
    setError(null)
    setStep({ s: 'creating', p })
    // Only what the preview priced: the server refuses an order that still has skipped lines.
    const priced = p.lines.map(l => ({ productId: l.productId, variantId: l.variantId, qty: l.qty, name: l.name }))
    const r = await wa.api<{ orderNumber: string }>(sell, 'POST', { action: 'create', items: priced, mode: 'unpaid', confirm: true })
    if (r.ok) setStep({ s: 'done', orderNumber: r.data.orderNumber })
    else {
      setError(r.error ?? t('waThread.cart.createFailed'))
      setStep({ s: 'preview', p })
    }
  }

  const btn = 'h-7 max-md:h-control px-2.5 rounded-lg text-[11px] font-semibold disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap'
  return (
    <div className="rounded-xl border border-border-default bg-surface-secondary p-2 space-y-1.5 min-w-0" aria-label={t('waThread.cart.label')}>
      <p className="flex items-center gap-1 text-[11px] font-semibold text-foreground-secondary">
        <ShoppingCart className="w-3 h-3" /> {t('waThread.cart.title', { count: cart.items.length, n: formatNumber(cart.items.length) })}
      </p>
      <ul className="space-y-1.5">
        {cart.items.map((i, n) => (
          <li key={`${i.retailerId}:${n}`} className="flex gap-2 min-w-0">
            {i.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={i.imageUrl} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover bg-surface" />
            ) : (
              <span className="h-10 w-10 shrink-0 rounded-md bg-surface" aria-hidden />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs text-foreground truncate">{i.name || i.retailerId}</p>
              <p className="flex justify-between gap-2 text-[11px] text-foreground-secondary tabular-nums">
                <span>{i.quantity} × {i.price != null ? money(i.price) : '—'}</span>
                {i.price != null && <span>{money(i.price * i.quantity)}</span>}
              </p>
              {!i.productId && <p className="text-[11px] text-foreground-muted">{t('waThread.cart.notInCatalog')}</p>}
            </div>
          </li>
        ))}
      </ul>
      {cart.total != null && (
        <p className="flex justify-between border-t border-border-default pt-1 text-xs font-semibold text-foreground tabular-nums">
          <span>{t('waThread.cart.total')}</span>
          <span>{money(cart.total)}</span>
        </p>
      )}
      {cart.note && <p className="text-xs text-foreground-secondary whitespace-pre-wrap break-words">{t('waThread.cart.note', { note: cart.note })}</p>}

      {step.s === 'done' && <p role="status" className="text-xs font-semibold text-green-700 dark:text-green-400">{t('waThread.cart.created', { number: step.orderNumber })}</p>}
      {(step.s === 'preview' || step.s === 'creating') && (
        <div className="rounded-lg bg-surface p-2 space-y-1 text-xs">
          <p className="font-semibold text-foreground">{t('waThread.cart.pricedToday')}</p>
          {step.p.lines.map((l, n) => (
            <p key={n} className="flex justify-between gap-2 text-foreground-secondary tabular-nums">
              <span className="truncate">{l.name} × {l.qty}</span>
              <span>{money(l.lineTotal)}</span>
            </p>
          ))}
          {step.p.skipped.map((s, n) => (
            <p key={n} className="text-amber-700 dark:text-amber-400 [overflow-wrap:anywhere]">{s.name}: {s.reason}</p>
          ))}
          <p className="flex justify-between font-semibold text-foreground tabular-nums">
            <span>{t('waThread.cart.total')}</span>
            <span>{money(step.p.total)}</span>
          </p>
          <div className="flex gap-2 pt-0.5">
            <button type="button" disabled={step.s === 'creating' || !step.p.lines.length} onClick={() => void create(step.p)} className={`${btn} bg-primary-500 hover:bg-primary-600 text-white`}>
              {step.s === 'creating' && <Loader2 className="w-3 h-3 animate-spin" />} {t('waThread.cart.confirm')}
            </button>
            <button type="button" disabled={step.s === 'creating'} onClick={() => setStep({ s: 'idle' })} className={`${btn} border border-border-default text-foreground-secondary`}>{t('waThread.cart.cancel')}</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-[11px] text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">{error}</p>}

      {canWrite && step.s !== 'done' && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={e => { e.stopPropagation(); onQuote() }} className={`${btn} border border-border-default text-foreground-secondary hover:bg-surface`}>{t('waThread.cart.quotation')}</button>
          {matched.length > 0 && step.s !== 'preview' && step.s !== 'creating' && (
            <button type="button" disabled={step.s === 'busy'} onClick={e => { e.stopPropagation(); void preview() }} className={`${btn} bg-primary-500 hover:bg-primary-600 text-white`}>
              {step.s === 'busy' && <Loader2 className="w-3 h-3 animate-spin" />} {t('waThread.cart.create')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
