'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, FilePlus2, Loader2, RefreshCw, Search, Sparkles, StickyNote } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit/toast'
import type { AiInsight, CatalogMatch, OpsContext, OpsOrder, OpsQuotation, SupportNote } from '@/lib/support/inbox-types'
import type { SupportEvent, SupportSession } from '@/lib/support/types'
import { AcceptedQuotations, InsightCard } from './AiInsightCards'
import { inr, useOpsApi, type SendBody } from './ops-api'
import { Btn, Pill, Section } from './ops-ui'

type Listener = (e: SupportEvent) => void

interface Props {
  sessionId: string
  session: SupportSession
  /** Live events of this chat (from the conversation's single stream). */
  subscribe: (fn: Listener) => () => void
  className?: string
}

const dateOf = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '')
const timeOf = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })
const word = (s: string | null | undefined) => (s ?? '').replace(/_/g, ' ')
const orderTone = (s: string) => (/cancel|return|fail/i.test(s) ? 'red' : /deliver|complete|paid/i.test(s) ? 'green' : /pending|placed|process/i.test(s) ? 'amber' : 'muted')

function upsertInsight(list: AiInsight[], i: AiInsight) {
  const next = list.some(x => x.id === i.id) ? list.map(x => (x.id === i.id ? i : x)) : [i, ...list]
  return next.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

function CustomerBlock({ sessionId, ctx, canWrite, onContext }: { sessionId: string; ctx: OpsContext; canWrite: boolean; onContext: (c: OpsContext) => void }) {
  const { api } = useOpsApi()
  const toast = useActionToast()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const c = ctx.customer
  if (ctx.matchedBy && c) {
    return (
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-foreground-muted">Name</dt>
        <dd className="text-foreground font-medium min-w-0 truncate">
          {c.id ? (
            <a href={ap(`/admin/customers/${c.id}/view`)} className="hover:underline">
              {c.name}
            </a>
          ) : (
            c.name
          )}
        </dd>
        {c.phone && (<><dt className="text-foreground-muted">Phone</dt><dd className="text-foreground">{c.phone}</dd></>)}
        {c.email && (<><dt className="text-foreground-muted">Email</dt><dd className="text-foreground min-w-0 truncate">{c.email}</dd></>)}
        {(c.business || c.gstin) && (<><dt className="text-foreground-muted">Business</dt><dd className="text-foreground">{c.gstin ? `GSTIN ${c.gstin}` : 'Business account'}</dd></>)}
        {c.since && (<><dt className="text-foreground-muted">Customer since</dt><dd className="text-foreground">{dateOf(c.since)}</dd></>)}
      </dl>
    )
  }
  const save = async () => {
    setBusy(true)
    const r = await api(`sessions/${sessionId}/customer`, 'POST', { name: name.trim(), ...(email.trim() ? { email: email.trim() } : {}) })
    setBusy(false)
    if (r.ok && r.data.context) {
      onContext(r.data.context)
      toast.success('Customer saved')
    } else toast.error(r.error ?? 'Could not save the customer')
  }
  return (
    <div className="space-y-2">
      <p className="text-xs text-foreground-muted">Nobody is matched to this number yet. Save them as a customer to link orders and quotations.</p>
      {canWrite ? (
        <>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Name" aria-label="Customer name" className="w-full h-8 px-2.5 rounded-lg border border-border-default bg-surface text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400" />
          <input value={email} onChange={e => setEmail(e.target.value)} placeholder="Email (optional)" aria-label="Customer email" type="email" className="w-full h-8 px-2.5 rounded-lg border border-border-default bg-surface text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400" />
          <Btn primary busy={busy} disabled={!name.trim()} onClick={save}>
            Save customer
          </Btn>
        </>
      ) : null}
    </div>
  )
}

function OrdersBlock({ sessionId, ctx, canWrite, windowGate, onSent }: { sessionId: string; ctx: OpsContext; canWrite: boolean; windowGate: { closed: Set<string>; mark: (k: string) => void }; onSent: () => void }) {
  const { sendToChat } = useOpsApi()
  const toast = useActionToast()
  const [busy, setBusy] = useState<string | null>(null)
  const send = async (key: string, body: SendBody, ok: string) => {
    setBusy(key)
    const r = await sendToChat(sessionId, body)
    setBusy(null)
    if (r.ok) {
      toast.success(ok)
      onSent()
    } else {
      if (r.windowClosed) windowGate.mark(body.kind === 'document' ? 'document' : body.kind)
      toast.error(r.error ?? 'Could not send')
    }
  }
  const hint = 'Needs the 24-hour window: the customer must reply first.'
  const orderBtns = (o: OpsOrder) => {
    const docOff = windowGate.closed.has('document') || (!ctx.window.open && !ctx.capabilities.documentTemplates)
    return (
      <div className="flex flex-wrap gap-1 mt-1.5">
        {o.invoiceNumber ? (
          <Btn busy={busy === `i${o.id}`} disabled={!canWrite || docOff} title={docOff ? hint : 'Send the invoice PDF'} onClick={() => send(`i${o.id}`, { kind: 'document', doc: 'invoice', id: o.id }, 'Invoice sent')}>
            Send invoice
          </Btn>
        ) : (
          <Btn busy={busy === `d${o.id}`} disabled={!canWrite || docOff} title={docOff ? hint : 'Send the order PDF'} onClick={() => send(`d${o.id}`, { kind: 'document', doc: 'order', id: o.id }, 'Order PDF sent')}>
            Send order PDF
          </Btn>
        )}
        {o.due > 0 && ctx.capabilities.paymentLink && (
          <Btn busy={busy === `p${o.id}`} disabled={!canWrite || windowGate.closed.has('payment_link')} title={windowGate.closed.has('payment_link') ? hint : undefined} onClick={() => send(`p${o.id}`, { kind: 'payment_link', orderId: o.id }, 'Payment link sent')}>
            Payment link
          </Btn>
        )}
        {o.due > 0 && ctx.capabilities.upiQr && (
          <Btn busy={busy === `q${o.id}`} disabled={!canWrite || windowGate.closed.has('upi_qr')} title={windowGate.closed.has('upi_qr') ? hint : undefined} onClick={() => send(`q${o.id}`, { kind: 'upi_qr', orderId: o.id }, 'UPI QR sent')}>
            UPI QR
          </Btn>
        )}
        <Btn busy={busy === `s${o.id}`} disabled={!canWrite || windowGate.closed.has('order_status')} title={windowGate.closed.has('order_status') ? hint : 'Tell the customer where the order stands'} onClick={() => send(`s${o.id}`, { kind: 'order_status', orderId: o.id }, 'Order status sent')}>
          Order status
        </Btn>
      </div>
    )
  }
  if (!ctx.orders.length) return <p className="text-xs text-foreground-muted">No orders yet.</p>
  return (
    <ul className="space-y-2">
      {ctx.orders.slice(0, 6).map(o => (
        <li key={o.id} className="rounded-lg border border-border-default p-2">
          <div className="flex items-center gap-1.5">
            <a href={ap(`/admin/orders/${o.id}/view`)} className="text-xs font-semibold text-foreground hover:underline">
              #{o.number}
            </a>
            <Pill tone={orderTone(o.status) as any}>{word(o.status)}</Pill>
            <span className="ml-auto text-xs tabular-nums text-foreground">{inr(o.total)}</span>
          </div>
          <p className="text-[11px] text-foreground-muted mt-0.5">
            {dateOf(o.placedAt)}
            {o.due > 0 ? <span className="text-amber-700 dark:text-amber-400"> · {inr(o.due)} due</span> : ' · paid'}
          </p>
          {o.items && <p className="text-[11px] text-foreground-muted truncate">{o.items}</p>}
          {orderBtns(o)}
        </li>
      ))}
    </ul>
  )
}

function QuotationsBlock({ sessionId, ctx, canChat, canQuote, windowGate, onChanged }: { sessionId: string; ctx: OpsContext; canChat: boolean; canQuote: boolean; windowGate: { closed: Set<string>; mark: (k: string) => void }; onChanged: () => void }) {
  const { api, sendToChat } = useOpsApi()
  const toast = useActionToast()
  const [busy, setBusy] = useState<string | null>(null)
  const sendPdf = async (q: OpsQuotation) => {
    setBusy(`s${q.id}`)
    const r = await sendToChat(sessionId, { kind: 'document', doc: 'quotation', id: q.id })
    setBusy(null)
    if (r.ok) toast.success('Quotation sent')
    else {
      if (r.windowClosed) windowGate.mark('document')
      toast.error(r.error ?? 'Could not send')
    }
  }
  const convert = async (q: OpsQuotation) => {
    setBusy(`c${q.id}`)
    const r = await api(`sessions/${sessionId}/quotations/${q.id}/convert`, 'POST')
    setBusy(null)
    if (r.ok) {
      toast.success(`Order ${r.data.orderNumber ?? ''} created`)
      onChanged()
    } else toast.error(r.error ?? 'Could not convert')
  }
  const docOff = windowGate.closed.has('document') || (!ctx.window.open && !ctx.capabilities.documentTemplates)
  if (!ctx.quotations.length) return <p className="text-xs text-foreground-muted">No quotations yet.</p>
  return (
    <ul className="space-y-2">
      {ctx.quotations.slice(0, 6).map(q => (
        <li key={q.id} className="rounded-lg border border-border-default p-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-foreground">{q.number}</span>
            <Pill>{word(q.status)}</Pill>
            {q.customerResponse && <Pill tone={q.customerResponse === 'accepted' ? 'green' : 'red'}>{q.customerResponse === 'accepted' ? 'Accepted' : 'Declined'}</Pill>}
            <span className="ml-auto text-xs tabular-nums text-foreground">{inr(q.total)}</span>
          </div>
          <p className="text-[11px] text-foreground-muted mt-0.5">{dateOf(q.date)}</p>
          <div className="flex flex-wrap gap-1 mt-1.5">
            <Btn busy={busy === `s${q.id}`} disabled={!canChat || docOff} title={docOff ? 'Needs the 24-hour window: the customer must reply first.' : 'Send the quotation PDF'} onClick={() => sendPdf(q)}>
              Send PDF
            </Btn>
            {q.customerResponse === 'accepted' && !q.convertedOrderId && (
              <Btn primary busy={busy === `c${q.id}`} disabled={!canQuote} onClick={() => convert(q)}>
                Convert
              </Btn>
            )}
            <Btn href={ap(`/admin/quotations/${q.id}/view`)}>
              Open <ExternalLink className="w-3 h-3" />
            </Btn>
          </div>
        </li>
      ))}
    </ul>
  )
}

function ProductSender({ sessionId, canChat, onSent }: { sessionId: string; canChat: boolean; onSent: () => void }) {
  const { api, sendToChat } = useOpsApi()
  const toast = useActionToast()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [results, setResults] = useState<CatalogMatch[]>([])
  const [loading, setLoading] = useState(false)
  const [chosen, setChosen] = useState<CatalogMatch | null>(null)
  const [sending, setSending] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open || q.trim().length < 2) {
      setResults([])
      return
    }
    setLoading(true)
    const t = setTimeout(async () => {
      const r = await api(`products?q=${encodeURIComponent(q.trim())}`)
      setResults(r.ok ? r.data.products ?? [] : [])
      setLoading(false)
    }, 250)
    return () => clearTimeout(t)
  }, [q, open])
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', off)
    return () => document.removeEventListener('mousedown', off)
  }, [open])

  const send = async () => {
    if (!chosen) return
    setSending(true)
    const r = await sendToChat(sessionId, { kind: 'product', productId: chosen.productId, variantId: chosen.variantId })
    setSending(false)
    if (r.ok) {
      toast.success('Product sent')
      setChosen(null)
      setQ('')
      onSent()
    } else toast.error(r.error ?? 'Could not send')
  }

  return (
    <div ref={box} className="relative space-y-1.5">
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" />
        <input
          value={q}
          disabled={!canChat}
          onFocus={() => setOpen(true)}
          onChange={e => {
            setQ(e.target.value)
            setOpen(true)
            setChosen(null)
          }}
          placeholder="Send a product…"
          aria-label="Search products to send"
          className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-border-default bg-surface text-xs text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400 disabled:opacity-60"
        />
        {loading && <Loader2 className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-foreground-muted" />}
      </div>
      {open && q.trim().length >= 2 && !chosen && (
        <ul className="absolute left-0 right-0 top-9 z-20 max-h-56 overflow-y-auto rounded-xl border border-border-default bg-surface-elevated shadow-xl divide-y divide-border-default">
          {!loading && results.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">No product found.</li>}
          {results.map(p => (
            <li key={`${p.productId}:${p.variantId ?? ''}`}>
              <button
                type="button"
                onClick={() => {
                  setChosen(p)
                  setOpen(false)
                }}
                className="w-full text-left px-3 py-2 hover:bg-surface-secondary"
              >
                <span className="block text-xs font-medium text-foreground truncate">{p.name}</span>
                <span className="text-[11px] text-foreground-muted">{inr(p.price)}{p.sku ? ` · ${p.sku}` : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen && (
        <div className="flex items-center gap-2 rounded-lg border border-primary-300 dark:border-primary-800 bg-primary-50/50 dark:bg-primary-900/10 px-2.5 py-1.5">
          <p className="min-w-0 flex-1 text-xs text-foreground truncate">Send {chosen.name} ({inr(chosen.price)})?</p>
          <Btn primary busy={sending} onClick={send}>Send</Btn>
          <Btn onClick={() => setChosen(null)}>Cancel</Btn>
        </div>
      )}
    </div>
  )
}

/** The operations panel beside a conversation: who the customer is, what the AI read, their orders and quotes, quick sends and notes. */
export default function SupportOpsPanel({ sessionId, session, subscribe, className = '' }: Props) {
  const { api } = useOpsApi()
  const toast = useActionToast()
  const canChat = useCanWrite('customers')
  const canQuote = useCanWrite('quotations')
  const canFinancial = useCanWrite('financial')
  const [ctx, setCtx] = useState<OpsContext | null>(null)
  const [ctxError, setCtxError] = useState<string | null>(null)
  const [insights, setInsights] = useState<AiInsight[]>([])
  const [summary, setSummary] = useState<{ text: string; at: string } | null>(null)
  const [notes, setNotes] = useState<SupportNote[]>([])
  const [closedKinds, setClosedKinds] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const [draftLink, setDraftLink] = useState<{ number: string; url: string } | null>(null)

  const loadCtx = useCallback(async () => {
    const r = await api<OpsContext>(`sessions/${sessionId}/context`)
    if (r.ok) {
      setCtx(r.data)
      setCtxError(null)
    } else setCtxError(r.error)
  }, [sessionId])
  const ctxTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const refreshSoon = useCallback(() => {
    if (ctxTimer.current) clearTimeout(ctxTimer.current)
    ctxTimer.current = setTimeout(loadCtx, 900)
  }, [loadCtx])

  useEffect(() => {
    setCtx(null)
    setInsights([])
    setSummary(null)
    setNotes([])
    setClosedKinds(new Set())
    loadCtx()
    api(`sessions/${sessionId}/ai`).then(r => {
      if (!r.ok) return
      setInsights(((r.data.insights ?? []) as AiInsight[]).sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
      setSummary(r.data.summary ?? null)
    })
    api(`sessions/${sessionId}/notes`).then(r => r.ok && setNotes(((r.data.notes ?? []) as SupportNote[]).sort((a, b) => b.createdAt.localeCompare(a.createdAt))))
    return () => {
      if (ctxTimer.current) clearTimeout(ctxTimer.current)
    }
  }, [sessionId, loadCtx])

  useEffect(
    () =>
      subscribe(e => {
        if (e.kind === 'note') setNotes(n => (n.some(x => x.id === e.note.id) ? n : [e.note, ...n]))
        else if (e.kind === 'insight') {
          setInsights(l => upsertInsight(l, e.insight))
          if (e.insight.kind === 'summary' && e.insight.reply) setSummary({ text: e.insight.reply, at: e.insight.createdAt })
        } else if (e.kind === 'session' || e.kind === 'message') refreshSoon()
      }),
    [subscribe, refreshSoon]
  )

  const gates = useMemo(() => ({ chat: canChat, financial: canFinancial, quotations: canQuote }), [canChat, canFinancial, canQuote])
  const windowGate = useMemo(() => ({ closed: closedKinds, mark: (k: string) => setClosedKinds(s => new Set(s).add(k)) }), [closedKinds])

  const latest = insights.find(i => i.kind === 'message')
  const followups = insights.filter(i => i.kind === 'followup' && (i.status === 'ready' || i.status === 'pending'))
  const onInsight = useCallback((i: AiInsight) => setInsights(l => upsertInsight(l, i)), [])

  const reread = async () => {
    setBusy('analyze')
    const r = await api(`sessions/${sessionId}/ai/analyze`, 'POST', latest?.messageId ? { messageId: latest.messageId } : {})
    setBusy(null)
    if (r.ok && r.data.insight) onInsight(r.data.insight)
    else if (!r.ok) toast.error(r.error ?? 'Could not read the chat')
  }
  const summarise = async () => {
    setBusy('summary')
    const r = await api(`sessions/${sessionId}/ai/summary`, 'POST')
    setBusy(null)
    if (r.ok && r.data.summary) setSummary(r.data.summary)
    else toast.error(r.error ?? 'Could not summarise the chat')
  }
  const draftQuote = async () => {
    setBusy('quote')
    const r = await api(`sessions/${sessionId}/ai/quote`, 'POST', latest ? { insightId: latest.id } : {})
    setBusy(null)
    if (r.ok) {
      toast.success(`Quotation ${r.data.number ?? ''} drafted`)
      if (r.data.editUrl) setDraftLink({ number: r.data.number ?? '', url: r.data.editUrl })
      refreshSoon()
    } else toast.error(r.error ?? 'Could not draft a quotation')
  }

  const shownSummary = summary ?? ctx?.summary ?? null

  return (
    <aside aria-label="Customer and operations" className={`min-h-0 overflow-y-auto bg-surface ${className}`}>
      {ctxError && !ctx && (
        <div className="p-3 text-xs text-foreground-muted space-y-2">
          <p>{ctxError}</p>
          <Btn onClick={loadCtx}><RefreshCw className="w-3 h-3" /> Try again</Btn>
        </div>
      )}
      {!ctx && !ctxError && (
        <div className="p-3 space-y-2" aria-hidden>
          {[0, 1, 2].map(i => (
            <div key={i} className="h-16 rounded-lg bg-surface-secondary animate-pulse" />
          ))}
        </div>
      )}
      {ctx && (
        <>
          <Section title="Customer">
            <CustomerBlock sessionId={sessionId} ctx={ctx} canWrite={canChat} onContext={setCtx} />
            {ctx.dues.total > 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                {inr(ctx.dues.total)} due across {ctx.dues.orders} order{ctx.dues.orders === 1 ? '' : 's'}
              </p>
            )}
          </Section>
          <Section title="AI" action={<Btn busy={busy === 'analyze'} disabled={!canChat} onClick={reread} title="Read the latest message again"><RefreshCw className="w-3 h-3" /> Re-read</Btn>}>
            <AcceptedQuotations sessionId={sessionId} ctx={ctx} gates={gates} onChanged={refreshSoon} />
            {followups.map(f => (
              <InsightCard key={f.id} insight={f} sessionId={sessionId} gates={gates} onInsight={onInsight} onChanged={refreshSoon} />
            ))}
            {latest ? (
              <InsightCard insight={latest} sessionId={sessionId} gates={gates} onInsight={onInsight} onChanged={refreshSoon} />
            ) : (
              <p className="text-xs text-foreground-muted">Nothing read yet. The assistant reads each new customer message, voice note, photo and payment screenshot.</p>
            )}
            <div className="rounded-lg bg-surface-secondary px-2.5 py-2 space-y-1.5">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3 h-3 text-violet-500" />
                <span className="text-[11px] font-semibold text-foreground-secondary">Summary</span>
                {shownSummary && <span className="text-[10px] text-foreground-muted">{timeOf(shownSummary.at)}</span>}
              </div>
              {shownSummary ? <p className="text-xs text-foreground whitespace-pre-wrap">{shownSummary.text}</p> : <p className="text-xs text-foreground-muted">No summary yet.</p>}
              <Btn busy={busy === 'summary'} disabled={!canChat} onClick={summarise}>
                {shownSummary ? 'Summarize again' : 'Summarize'}
              </Btn>
            </div>
          </Section>
          <Section title="Orders" count={ctx.orders.length}>
            <OrdersBlock sessionId={sessionId} ctx={ctx} canWrite={canChat} windowGate={windowGate} onSent={refreshSoon} />
          </Section>
          <Section title="Quotations" count={ctx.quotations.length}>
            <QuotationsBlock sessionId={sessionId} ctx={ctx} canChat={canChat} canQuote={canQuote} windowGate={windowGate} onChanged={refreshSoon} />
          </Section>
          <Section title="Payments" count={ctx.payments.length} defaultOpen={false}>
            {ctx.payments.length === 0 ? (
              <p className="text-xs text-foreground-muted">No payments yet.</p>
            ) : (
              <ul className="space-y-1">
                {ctx.payments.slice(0, 8).map(p => (
                  <li key={p.id} className="flex items-center gap-2 text-xs">
                    <span className="min-w-0 flex-1 truncate text-foreground">
                      {p.orderNumber ? `#${p.orderNumber}` : 'Payment'} <span className="text-foreground-muted">{word(p.method)} · {dateOf(p.at)}</span>
                    </span>
                    <Pill tone={/paid|captured|success/i.test(p.status) ? 'green' : /fail/i.test(p.status) ? 'red' : 'amber'}>{word(p.status)}</Pill>
                    <span className="tabular-nums text-foreground">{inr(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-foreground-secondary border-t border-border-default pt-1.5">
              Dues: <span className="font-semibold text-foreground">{inr(ctx.dues.total)}</span> {ctx.dues.orders > 0 && <span className="text-foreground-muted">across {ctx.dues.orders} order{ctx.dues.orders === 1 ? '' : 's'}</span>}
            </p>
          </Section>
          <Section title="Actions">
            <ProductSender sessionId={sessionId} canChat={canChat} onSent={refreshSoon} />
            <div className="flex flex-wrap gap-1.5">
              <Btn busy={busy === 'quote'} disabled={!canQuote} onClick={draftQuote} title="Draft a quotation from what the customer asked for">
                <FilePlus2 className="w-3 h-3" /> Draft quotation from chat
              </Btn>
              <Btn href={ap('/admin/quotations')}>New quotation</Btn>
            </div>
            {draftLink && (
              <a href={draftLink.url} className="inline-flex items-center gap-1 text-[11px] font-medium text-primary-600 dark:text-primary-400 hover:underline">
                Open quotation {draftLink.number} <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {!ctx.window.open && session.channel === 'whatsapp' && <p className="text-[11px] text-foreground-muted">The 24-hour window is closed: products, links and QR codes send once the customer replies.</p>}
          </Section>
        </>
      )}
      <Section title="Notes" count={notes.length}>
        {notes.length === 0 ? (
          <p className="text-xs text-foreground-muted flex items-center gap-1.5"><StickyNote className="w-3 h-3" /> Only your team sees notes. Switch the message box to Note to add one.</p>
        ) : (
          <ul className="space-y-1.5">
            {notes.map(n => (
              <li key={n.id} className="rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/15 px-2.5 py-1.5">
                <p className="text-xs text-foreground whitespace-pre-wrap break-words">{n.body}</p>
                <p className="text-[10px] text-foreground-muted mt-0.5">{n.adminName ?? 'Team'} · {timeOf(n.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </aside>
  )
}
