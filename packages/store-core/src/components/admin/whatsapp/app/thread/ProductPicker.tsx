'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, FileText, Loader2, Search, SendHorizontal, X } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit/toast'
import { inr } from '@/components/admin/support/ops-api'
import { Pill, stockText, stockTone } from '@/components/admin/support/ops-ui'
import type { CatalogMatch } from '@/lib/support/inbox-types'
import type { SupportMessage } from '@/lib/support/types'
import { chatPath, isWindowClosed, wa } from './api'
import LinksTab from './picker/LinksTab'
import StockDetail from './picker/StockDetail'
import { alertKey, type PickerMatch } from './picker/types'

const MAX = 10
export const matchKey = (m: Pick<CatalogMatch, 'productId' | 'variantId'>) => `${m.productId}:${m.variantId ?? ''}`

/** Debounced catalog search (2+ characters). */
export function useProductSearch(q: string, delay = 250) {
  const [results, setResults] = useState<PickerMatch[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const text = q.trim()
    if (text.length < 2) {
      setResults([])
      setBusy(false)
      return
    }
    setBusy(true)
    let dead = false
    const t = setTimeout(async () => {
      const r = await wa.api<{ products: PickerMatch[] }>(`products?q=${encodeURIComponent(text)}`)
      if (dead) return
      setResults(r.ok ? r.data.products ?? [] : [])
      setBusy(false)
    }, delay)
    return () => {
      dead = true
      clearTimeout(t)
    }
  }, [q, delay])
  return { results, busy }
}

export function ProductRow({ m, selected, onToggle, disabled }: { m: PickerMatch; selected?: boolean; onToggle: () => void; disabled?: boolean }) {
  const out = m.inStock === false
  return (
    <li>
      <button
        type="button"
        role="option"
        aria-selected={!!selected}
        disabled={disabled && !selected}
        onClick={onToggle}
        className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-left hover:bg-surface-secondary disabled:opacity-50 ${selected ? 'bg-primary-50 dark:bg-primary-900/20' : ''}`}
      >
        <span className="shrink-0 h-10 w-10 rounded-md bg-surface-secondary overflow-hidden flex items-center justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {m.imageUrl ? <img src={m.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : null}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-foreground truncate">{m.name}</span>
          <span className="flex flex-wrap items-center gap-1.5 mt-0.5">
            <span className="text-[11px] tabular-nums text-foreground-secondary">{inr(m.price)}</span>
            <Pill tone={out ? 'red' : stockTone(m.stockStatus)}>{out ? 'Out of stock' : stockText(m.stockStatus, m.stockQty)}</Pill>
          </span>
        </span>
        <span className={`shrink-0 h-5 w-5 rounded-full border flex items-center justify-center ${selected ? 'bg-primary-500 border-primary-500 text-white' : 'border-border-default'}`}>{selected && <Check className="w-3 h-3" />}</span>
      </button>
    </li>
  )
}

/** A search field with an attached dropdown of catalog products; `onPick` gets the chosen one. */
export function ProductSearchBox({ onPick, placeholder = 'Search products', autoFocus }: { onPick: (m: CatalogMatch) => void; placeholder?: string; autoFocus?: boolean }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const { results, busy } = useProductSearch(q)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', off)
    return () => document.removeEventListener('mousedown', off)
  }, [open])
  return (
    <div ref={box} className="relative">
      <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" />
      <input
        value={q}
        autoFocus={autoFocus}
        onFocus={() => setOpen(true)}
        onChange={e => {
          setQ(e.target.value)
          setOpen(true)
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        role="combobox"
        aria-controls="wa-product-results"
        aria-expanded={open}
        className="w-full h-9 pl-8 pr-8 rounded-lg border border-border-default bg-surface-elevated text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400"
      />
      {busy && <Loader2 className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-foreground-muted" />}
      {open && q.trim().length >= 2 && (
        <ul id="wa-product-results" role="listbox" className="absolute top-full mt-1 left-0 right-0 z-20 max-h-64 overflow-y-auto rounded-xl border border-border-default bg-surface-elevated shadow-xl p-1">
          {!busy && results.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">No product matches.</li>}
          {results.map(m => (
            <ProductRow
              key={matchKey(m)}
              m={m}
              onToggle={() => {
                onPick(m)
                setQ('')
                setOpen(false)
              }}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

interface Props {
  chatId: string
  windowOpen: boolean
  /** The latest AI reading's matches. */
  suggested?: CatalogMatch[]
  onClose: () => void
  onSent: (messages: SupportMessage[]) => void
  /** Window closed: lets the user jump to the template chooser. */
  onUseTemplate?: () => void
}

type Tab = 'products' | 'links'

/** Inline panel above the composer: products (search, multi-select, link cards or a brochure PDF, stock and "notify when back") and Links (offers, collections). */
export default function ProductPicker({ chatId, windowOpen, suggested = [], onClose, onSent, onUseTemplate }: Props) {
  const toast = useActionToast()
  const canWrite = useCanWrite('whatsapp')
  const [tab, setTab] = useState<Tab>('products')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<CatalogMatch[]>([])
  const [sending, setSending] = useState<'cards' | 'brochure' | null>(null)
  const [withPrices, setWithPrices] = useState(true)
  const [closedNote, setClosedNote] = useState(!windowOpen)
  const [pending, setPending] = useState<Set<string>>(new Set())
  const [notifying, setNotifying] = useState<string | null>(null)
  const { results, busy } = useProductSearch(q)
  const keys = useMemo(() => new Set(picked.map(matchKey)), [picked])
  const toggle = (m: CatalogMatch) => setPicked(p => (p.some(x => matchKey(x) === matchKey(m)) ? p.filter(x => matchKey(x) !== matchKey(m)) : p.length >= MAX ? p : [...p, m]))
  const sugg = useMemo(() => {
    const seen = new Set<string>()
    return suggested.filter(m => !seen.has(matchKey(m)) && !!seen.add(matchKey(m))).slice(0, 6)
  }, [suggested])

  useEffect(() => {
    let dead = false
    wa.api<{ pending: Array<{ productId: string; variantId: string | null }> }>(chatPath(chatId, 'stock-alerts')).then(r => {
      if (!dead && r.ok) setPending(new Set((r.data.pending ?? []).map(x => alertKey(x.productId, x.variantId))))
    })
    return () => {
      dead = true
    }
  }, [chatId])

  const sent = (messages: SupportMessage[], note: string) => {
    onSent(messages)
    toast.success(note)
    onClose()
  }

  const send = async () => {
    if (!picked.length || sending) return
    setSending('cards')
    const r = await wa.api<{ messages: SupportMessage[] }>(chatPath(chatId, 'products'), 'POST', { items: picked.map(m => ({ productId: m.productId, variantId: m.variantId })) })
    setSending(null)
    if (r.ok) sent(r.data.messages ?? [], picked.length === 1 ? 'Product sent' : `${picked.length} products sent`)
    else if (isWindowClosed(r)) setClosedNote(true)
    else toast.error(r.error ?? 'Could not send the products')
  }

  const sendBrochure = async () => {
    if (!picked.length || sending) return
    setSending('brochure')
    const r = await wa.api<{ message: SupportMessage }>(chatPath(chatId, 'brochure'), 'POST', { productIds: [...new Set(picked.map(m => m.productId))], showPrices: withPrices })
    setSending(null)
    if (r.ok) sent(r.data.message ? [r.data.message] : [], 'Brochure sent')
    else if (isWindowClosed(r)) setClosedNote(true)
    else toast.error(r.error ?? 'Could not send the brochure')
  }

  const notify = async (productId: string, variantId: string | null) => {
    const k = alertKey(productId, variantId)
    if (notifying) return
    setNotifying(k)
    const r = await wa.api<{ registered: unknown[] }>(chatPath(chatId, 'stock-alerts'), 'POST', { items: [{ productId, variantId }] })
    setNotifying(null)
    if (r.ok) {
      setPending(p => new Set(p).add(k))
      toast.success('They will be messaged when it is back in stock')
    } else toast.error(r.error ?? 'Could not set up the notification')
  }

  const resultList = (items: PickerMatch[], label: string) => (
    <div role="listbox" aria-label={label} className="space-y-0.5">
      {items.map(m => (
        <div key={matchKey(m)}>
          <ul>
            <ProductRow m={m} selected={keys.has(matchKey(m))} disabled={picked.length >= MAX} onToggle={() => toggle(m)} />
          </ul>
          <StockDetail m={m} canWrite={canWrite} pending={pending} picked={keys} onToggle={toggle} onNotify={notify} busyKey={notifying} />
        </div>
      ))}
    </div>
  )

  return (
    <div role="region" aria-label="Products" className="shrink-0 border-t border-border-default bg-surface px-3 py-2.5 space-y-2 max-h-[55vh] overflow-y-auto">
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label="Send" className="flex-1 min-w-0 flex gap-1">
          {(['products', 'links'] as const).map(t => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`h-7 px-3 rounded-full text-xs font-semibold whitespace-nowrap ${tab === t ? 'bg-primary-100 text-primary-800 dark:bg-primary-900/40 dark:text-primary-200' : 'text-foreground-secondary hover:bg-surface-secondary'}`}>
              {t === 'products' ? 'Products' : 'Links'}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} aria-label="Close products" className="h-7 w-7 shrink-0 rounded-full flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
          <X className="w-4 h-4" />
        </button>
      </div>
      {closedNote && (
        <div className="rounded-lg bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 space-y-1">
          <p>The 24-hour window is closed, so products cannot go as chat messages. Send an approved template first, or wait for the customer to reply.</p>
          {onUseTemplate && (
            <button type="button" onClick={onUseTemplate} className="font-semibold underline">
              Send a template
            </button>
          )}
        </div>
      )}
      {tab === 'links' ? (
        <LinksTab chatId={chatId} canWrite={canWrite} onSent={m => sent(m, 'Link sent')} onWindowClosed={() => setClosedNote(true)} />
      ) : (
        <>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search products" aria-label="Search products" className="w-full h-9 pl-8 pr-8 rounded-lg border border-border-default bg-surface-elevated text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400" />
            {busy && <Loader2 className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-foreground-muted" />}
          </div>
          {picked.length > 0 && (
            <div className="flex flex-wrap gap-1.5" aria-label="Selected products">
              {picked.map(m => (
                <span key={matchKey(m)} className="inline-flex items-center gap-1 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-800 dark:text-primary-200 pl-2.5 pr-1 py-0.5 text-[11px] font-medium max-w-full">
                  <span className="truncate">{m.name}</span>
                  <button type="button" onClick={() => toggle(m)} aria-label={`Remove ${m.name}`} className="h-4 w-4 rounded-full flex items-center justify-center hover:bg-primary-200 dark:hover:bg-primary-800">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          {sugg.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold text-violet-600 dark:text-violet-400 mb-0.5">Suggested</p>
              {resultList(sugg, 'Suggested products')}
            </div>
          )}
          {q.trim().length >= 2 && (
            <div>
              <p className="text-[11px] font-semibold text-foreground-muted mb-0.5">Results</p>
              {!busy && results.length === 0 && <p className="px-2 py-1.5 text-xs text-foreground-muted">No product matches.</p>}
              {resultList(results, 'Search results')}
            </div>
          )}
          {canWrite ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex-1 min-w-[10rem] text-[11px] text-foreground-muted">{picked.length >= MAX ? `Up to ${MAX} at a time.` : 'Cards carry the image, name, price and storefront link; a brochure is one PDF.'}</p>
              <label className="shrink-0 inline-flex items-center gap-1 text-[11px] text-foreground-secondary whitespace-nowrap">
                <input type="checkbox" checked={withPrices} onChange={e => setWithPrices(e.target.checked)} className="accent-primary-500" /> Prices in PDF
              </label>
              <button type="button" onClick={() => void sendBrochure()} disabled={!picked.length || !!sending} className="shrink-0 h-9 px-3 rounded-lg border border-border-default text-foreground text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-surface-secondary disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap">
                {sending === 'brochure' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                Send as brochure PDF
              </button>
              <button type="button" onClick={() => void send()} disabled={!picked.length || !!sending} className="shrink-0 h-9 px-4 rounded-lg bg-primary-500 hover:bg-primary-600 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap">
                {sending === 'cards' ? <Loader2 className="w-4 h-4 animate-spin" /> : <SendHorizontal className="w-4 h-4" />}
                Send{picked.length ? ` ${picked.length}` : ''}
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-foreground-muted">You have read-only access.</p>
          )}
        </>
      )}
    </div>
  )
}
