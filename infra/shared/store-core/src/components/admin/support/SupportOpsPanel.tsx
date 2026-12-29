'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, FilePlus2, Loader2, RefreshCw, Search, Sparkles, StickyNote } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate, formatNumber, type StoreRegion } from '@jeffi/i18n'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit/toast'
import Popover from '@/components/ui/Popover'
import type { AiInsight, CatalogMatch, OpsContext, OpsOrder, OpsQuotation, SupportNote } from '@/lib/support/inbox-types'
import type { SupportEvent, SupportSession } from '@/lib/support/types'
import { AcceptedQuotations, InsightCard } from './AiInsightCards'
import { useAskedText, useMoneyText, useOpsApi, type SendBody } from './ops-api'
import { Btn, Pill, Section, statusWord } from './ops-ui'
import Ltr from '@/components/ui/Ltr'

type Listener = (e: SupportEvent) => void

interface Props {
  sessionId: string
  session: SupportSession
  /** Live events of this chat (from the conversation's single stream). */
  subscribe: (fn: Listener) => () => void
  className?: string
}

const dateOf = (iso: string | null | undefined, locale: string, timeZone?: string) =>
  iso ? formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric' }, timeZone) : ''
const timeOf = (iso: string, locale: string, region?: StoreRegion) =>
  formatDate(iso, locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }, region?.timeZone, region?.country)
const orderTone = (s: string) => (/cancel|return|fail/i.test(s) ? 'red' : /deliver|complete|paid/i.test(s) ? 'green' : /pending|placed|process/i.test(s) ? 'amber' : 'muted')

function upsertInsight(list: AiInsight[], i: AiInsight) {
  const next = list.some(x => x.id === i.id) ? list.map(x => (x.id === i.id ? i : x)) : [i, ...list]
  return next.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

function CustomerBlock({ sessionId, ctx, canWrite, onContext }: { sessionId: string; ctx: OpsContext; canWrite: boolean; onContext: (c: OpsContext) => void }) {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const region = useStoreConfig().region
  const timeZone = region?.timeZone
  const { api } = useOpsApi()
  const toast = useActionToast()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const c = ctx.customer
  if (ctx.matchedBy && c) {
    return (
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-foreground-muted">{t('support.ops.name')}</dt>
        <dd className="text-foreground font-medium min-w-0 truncate">
          {c.id ? (
            <a href={ap(`/admin/customers/${c.id}/view`)} className="hover:underline">
              {c.name}
            </a>
          ) : (
            c.name
          )}
        </dd>
        {c.phone && (<><dt className="text-foreground-muted">{t('support.ops.phone')}</dt><dd className="text-foreground"><Ltr>{c.phone}</Ltr></dd></>)}
        {c.email && (<><dt className="text-foreground-muted">{t('support.ops.email')}</dt><dd title={c.email} className="text-foreground min-w-0 truncate"><Ltr>{c.email}</Ltr></dd></>)}
        {(c.business || c.gstin) && (<><dt className="text-foreground-muted">{t('support.ops.business')}</dt><dd className="text-foreground">{c.gstin ? `${region?.isIndia === false ? t('business.abroad.taxId') : 'GSTIN'} ${c.gstin}` : t('support.ops.businessAccount')}</dd></>)}
        {c.since && (<><dt className="text-foreground-muted">{t('support.ops.since')}</dt><dd className="text-foreground">{dateOf(c.since, locale, timeZone)}</dd></>)}
      </dl>
    )
  }
  const save = async () => {
    setBusy(true)
    const r = await api(`sessions/${sessionId}/customer`, 'POST', { name: name.trim(), ...(email.trim() ? { email: email.trim() } : {}) })
    setBusy(false)
    if (r.ok && r.data.context) {
      onContext(r.data.context)
      toast.success(t('support.ops.saved'))
    } else toast.error(r.error ?? t('support.ops.saveFailed'))
  }
  return (
    <div className="space-y-2">
      <p className="text-xs text-foreground-muted">{t('support.ops.unmatched')}</p>
      {canWrite ? (
        <>
          <input value={name} onChange={e => setName(e.target.value)} placeholder={t('support.ops.namePlaceholder')} aria-label={t('support.ops.customerName')} className="w-full h-control px-2.5 rounded-lg border border-border-default bg-surface text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400" />
          <input value={email} onChange={e => setEmail(e.target.value)} placeholder={t('support.ops.emailPlaceholder')} aria-label={t('support.ops.customerEmail')} type="email" className="w-full h-control px-2.5 rounded-lg border border-border-default bg-surface text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400" />
          <Btn primary busy={busy} disabled={!name.trim()} onClick={save}>
            {t('support.ops.save')}
          </Btn>
        </>
      ) : null}
    </div>
  )
}

function OrdersBlock({ sessionId, ctx, canWrite, windowGate, onSent }: { sessionId: string; ctx: OpsContext; canWrite: boolean; windowGate: { closed: Set<string>; mark: (k: string) => void }; onSent: () => void }) {
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const timeZone = useStoreConfig().region?.timeZone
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
      toast.error(r.error ?? t('support.ops.couldNotSend'))
    }
  }
  const hint = t('support.ops.windowNeeded')
  const orderBtns = (o: OpsOrder) => {
    const docOff = windowGate.closed.has('document') || (!ctx.window.open && !ctx.capabilities.documentTemplates)
    return (
      <div className="flex flex-wrap gap-1 mt-1.5">
        {o.invoiceNumber ? (
          <Btn busy={busy === `i${o.id}`} disabled={!canWrite || docOff} title={docOff ? hint : t('support.ops.invoiceTitle')} onClick={() => send(`i${o.id}`, { kind: 'document', doc: 'invoice', id: o.id }, t('support.ops.invoiceSent'))}>
            {t('support.ops.sendInvoice')}
          </Btn>
        ) : (
          <Btn busy={busy === `d${o.id}`} disabled={!canWrite || docOff} title={docOff ? hint : t('support.ops.orderPdfTitle')} onClick={() => send(`d${o.id}`, { kind: 'document', doc: 'order', id: o.id }, t('support.ops.orderPdfSent'))}>
            {t('support.ops.sendOrderPdf')}
          </Btn>
        )}
        {o.due > 0 && ctx.capabilities.paymentLink && (
          <Btn busy={busy === `p${o.id}`} disabled={!canWrite || windowGate.closed.has('payment_link')} title={windowGate.closed.has('payment_link') ? hint : undefined} onClick={() => send(`p${o.id}`, { kind: 'payment_link', orderId: o.id }, t('support.ops.paymentLinkSent'))}>
            {t('support.ops.paymentLink')}
          </Btn>
        )}
        {o.due > 0 && ctx.capabilities.upiQr && (
          <Btn busy={busy === `q${o.id}`} disabled={!canWrite || windowGate.closed.has('upi_qr')} title={windowGate.closed.has('upi_qr') ? hint : undefined} onClick={() => send(`q${o.id}`, { kind: 'upi_qr', orderId: o.id }, t('support.ops.upiQrSent'))}>
            {t('support.ops.upiQr')}
          </Btn>
        )}
        <Btn busy={busy === `s${o.id}`} disabled={!canWrite || windowGate.closed.has('order_status')} title={windowGate.closed.has('order_status') ? hint : t('support.ops.orderStatusTitle')} onClick={() => send(`s${o.id}`, { kind: 'order_status', orderId: o.id }, t('support.ops.orderStatusSent'))}>
          {t('support.ops.orderStatus')}
        </Btn>
      </div>
    )
  }
  if (!ctx.orders.length) return <p className="text-xs text-foreground-muted">{t('support.ops.noOrders')}</p>
  return (
    <ul className="space-y-2">
      {ctx.orders.slice(0, 6).map(o => (
        <li key={o.id} className="rounded-lg border border-border-default p-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <a href={ap(`/admin/orders/${o.id}/view`)} className="text-xs font-semibold text-foreground hover:underline">
              #{o.number}
            </a>
            <Pill tone={orderTone(o.status) as any}>{statusWord(o.status, t)}</Pill>
            <span className="ms-auto text-xs tabular-nums text-foreground">{money(o.total)}</span>
          </div>
          <p className="text-[11px] text-foreground-muted mt-0.5">
            {dateOf(o.placedAt, locale, timeZone)}
            {o.due > 0 ? <span className="text-amber-700 dark:text-amber-400"> · {t('support.ops.due', { amount: money(o.due) })}</span> : ` · ${t('support.ops.paid')}`}
          </p>
          {o.items && <p className="text-[11px] text-foreground-muted truncate">{o.items}</p>}
          {orderBtns(o)}
        </li>
      ))}
    </ul>
  )
}

function QuotationsBlock({ sessionId, ctx, canChat, canQuote, windowGate, onChanged }: { sessionId: string; ctx: OpsContext; canChat: boolean; canQuote: boolean; windowGate: { closed: Set<string>; mark: (k: string) => void }; onChanged: () => void }) {
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const timeZone = useStoreConfig().region?.timeZone
  const { api, sendToChat } = useOpsApi()
  const toast = useActionToast()
  const [busy, setBusy] = useState<string | null>(null)
  const sendPdf = async (q: OpsQuotation) => {
    setBusy(`s${q.id}`)
    const r = await sendToChat(sessionId, { kind: 'document', doc: 'quotation', id: q.id })
    setBusy(null)
    if (r.ok) toast.success(t('support.ops.quotationSent'))
    else {
      if (r.windowClosed) windowGate.mark('document')
      toast.error(r.error ?? t('support.ops.couldNotSend'))
    }
  }
  const convert = async (q: OpsQuotation) => {
    setBusy(`c${q.id}`)
    const r = await api(`sessions/${sessionId}/quotations/${q.id}/convert`, 'POST')
    setBusy(null)
    if (r.ok) {
      toast.success(t('support.ops.orderCreated', { number: String(r.data.orderNumber ?? '') }))
      onChanged()
    } else toast.error(r.error ?? t('support.ops.convertFailed'))
  }
  const docOff = windowGate.closed.has('document') || (!ctx.window.open && !ctx.capabilities.documentTemplates)
  if (!ctx.quotations.length) return <p className="text-xs text-foreground-muted">{t('support.ops.noQuotations')}</p>
  return (
    <ul className="space-y-2">
      {ctx.quotations.slice(0, 6).map(q => (
        <li key={q.id} className="rounded-lg border border-border-default p-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-foreground"><Ltr>{q.number}</Ltr></span>
            <Pill>{statusWord(q.status, t)}</Pill>
            {q.customerResponse && <Pill tone={q.customerResponse === 'accepted' ? 'green' : 'red'}>{q.customerResponse === 'accepted' ? t('support.ops.accepted') : t('support.ops.declined')}</Pill>}
            <span className="ms-auto text-xs tabular-nums text-foreground">{money(q.total)}</span>
          </div>
          <p className="text-[11px] text-foreground-muted mt-0.5">{dateOf(q.date, locale, timeZone)}</p>
          <div className="flex flex-wrap gap-1 mt-1.5">
            <Btn busy={busy === `s${q.id}`} disabled={!canChat || docOff} title={docOff ? t('support.ops.windowNeeded') : t('support.ops.quotationPdfTitle')} onClick={() => sendPdf(q)}>
              {t('support.ops.sendPdf')}
            </Btn>
            {q.customerResponse === 'accepted' && !q.convertedOrderId && (
              <Btn primary busy={busy === `c${q.id}`} disabled={!canQuote} onClick={() => convert(q)}>
                {t('support.ops.convert')}
              </Btn>
            )}
            <Btn href={ap(`/admin/quotations/${q.id}/view`)}>
              {t('support.ops.open')} <ExternalLink className="w-3 h-3" />
            </Btn>
          </div>
        </li>
      ))}
    </ul>
  )
}

function ProductSender({ sessionId, canChat, onSent }: { sessionId: string; canChat: boolean; onSent: () => void }) {
  const asked = useAskedText()
  const t = useTranslations('admin.customers')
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
    const timer = setTimeout(async () => {
      const r = await api(`products?q=${encodeURIComponent(q.trim())}`)
      setResults(r.ok ? r.data.products ?? [] : [])
      setLoading(false)
    }, 250)
    return () => clearTimeout(timer)
  }, [q, open])

  const send = async () => {
    if (!chosen) return
    setSending(true)
    const r = await sendToChat(sessionId, { kind: 'product', productId: chosen.productId, variantId: chosen.variantId })
    setSending(false)
    if (r.ok) {
      toast.success(t('support.ops.productSent'))
      setChosen(null)
      setQ('')
      onSent()
    } else toast.error(r.error ?? t('support.ops.couldNotSend'))
  }

  return (
    <div className="relative space-y-1.5">
      <div ref={box} className="relative">
        <Search className="w-3.5 h-3.5 absolute start-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" />
        <input
          value={q}
          disabled={!canChat}
          onFocus={() => setOpen(true)}
          onChange={e => {
            setQ(e.target.value)
            setOpen(true)
            setChosen(null)
          }}
          placeholder={t('support.ops.productPlaceholder')}
          aria-label={t('support.ops.productSearch')}
          className="w-full h-control ps-8 pe-2.5 rounded-lg border border-border-default bg-surface text-xs text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400 disabled:opacity-60"
        />
        {loading && <Loader2 className="w-3.5 h-3.5 absolute end-2.5 top-1/2 -translate-y-1/2 animate-spin text-foreground-muted" />}
      </div>
      {open && q.trim().length >= 2 && !chosen && (
        <Popover as="ul" open anchor={box} placement="bottom-start" sameWidth onDismiss={() => setOpen(false)} className="max-h-56 overflow-y-auto rounded-xl border border-border-default bg-surface-elevated shadow-xl divide-y divide-border-default">
          {!loading && results.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">{t('support.ops.noProduct')}</li>}
          {results.map(p => (
            <li key={`${p.productId}:${p.variantId ?? ''}`}>
              <button
                type="button"
                onClick={() => {
                  setChosen(p)
                  setOpen(false)
                }}
                className="w-full text-start px-3 py-2 max-md:min-h-control hover:bg-surface-secondary"
              >
                <span className="block text-xs font-medium text-foreground truncate">{p.name}</span>
                <span className="text-[11px] text-foreground-muted [overflow-wrap:anywhere]">{asked(p)}{p.sku ? ` · ${p.sku}` : ''}</span>
              </button>
            </li>
          ))}
        </Popover>
      )}
      {chosen && (
        <div className="flex items-center gap-2 rounded-lg border border-primary-300 dark:border-primary-800 bg-primary-50/50 dark:bg-primary-900/10 px-2.5 py-1.5">
          <p className="min-w-0 flex-1 text-xs text-foreground [overflow-wrap:anywhere]">{t('support.ops.confirmSend', { name: chosen.name, price: asked(chosen) })}</p>
          <Btn primary busy={sending} onClick={send}>{t('support.ops.send')}</Btn>
          <Btn onClick={() => setChosen(null)}>{t('support.ops.cancel')}</Btn>
        </div>
      )}
    </div>
  )
}

/** The operations panel beside a conversation: who the customer is, what the AI read, their orders and quotes, quick sends and notes. */
export default function SupportOpsPanel({ sessionId, session, subscribe, className = '' }: Props) {
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const region = useStoreConfig().region
  const timeZone = region?.timeZone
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
    else if (!r.ok) toast.error(r.error ?? t('support.ops.readFailed'))
  }
  const summarise = async () => {
    setBusy('summary')
    const r = await api(`sessions/${sessionId}/ai/summary`, 'POST')
    setBusy(null)
    if (r.ok && r.data.summary) setSummary(r.data.summary)
    else toast.error(r.error ?? t('support.ops.summaryFailed'))
  }
  const draftQuote = async () => {
    setBusy('quote')
    const r = await api(`sessions/${sessionId}/ai/quote`, 'POST', latest ? { insightId: latest.id } : {})
    setBusy(null)
    if (r.ok) {
      toast.success(t('support.ops.quoteDrafted', { number: String(r.data.number ?? '') }))
      if (r.data.editUrl) setDraftLink({ number: r.data.number ?? '', url: r.data.editUrl })
      refreshSoon()
    } else toast.error(r.error ?? t('support.ops.quoteFailed'))
  }

  const shownSummary = summary ?? ctx?.summary ?? null

  return (
    <aside aria-label={t('support.ops.aria')} className={`min-h-0 overflow-y-auto bg-surface ${className}`}>
      {ctxError && !ctx && (
        <div className="p-3 text-xs text-foreground-muted space-y-2">
          <p className="[overflow-wrap:anywhere]">{ctxError}</p>
          <Btn onClick={loadCtx}><RefreshCw className="w-3 h-3" /> {t('support.ops.tryAgain')}</Btn>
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
          <Section title={t('support.ops.customer')}>
            <CustomerBlock sessionId={sessionId} ctx={ctx} canWrite={canChat} onContext={setCtx} />
            {ctx.dues.total > 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                {t('support.ops.dueAcross', { amount: money(ctx.dues.total), count: ctx.dues.orders, n: formatNumber(ctx.dues.orders) })}
              </p>
            )}
          </Section>
          <Section title={t('support.ops.ai')} action={<Btn busy={busy === 'analyze'} disabled={!canChat} onClick={reread} title={t('support.ops.rereadTitle')}><RefreshCw className="w-3 h-3" /> {t('support.ops.reread')}</Btn>}>
            <AcceptedQuotations sessionId={sessionId} ctx={ctx} gates={gates} onChanged={refreshSoon} />
            {followups.map(f => (
              <InsightCard key={f.id} insight={f} sessionId={sessionId} gates={gates} onInsight={onInsight} onChanged={refreshSoon} />
            ))}
            {latest ? (
              <InsightCard insight={latest} sessionId={sessionId} gates={gates} onInsight={onInsight} onChanged={refreshSoon} />
            ) : (
              <p className="text-xs text-foreground-muted">{t('support.ops.nothingRead')}</p>
            )}
            <div className="rounded-lg bg-surface-secondary px-2.5 py-2 space-y-1.5">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3 h-3 text-violet-500" />
                <span className="text-[11px] font-semibold text-foreground-secondary">{t('support.ops.summary')}</span>
                {shownSummary && <span className="text-[10px] text-foreground-muted">{timeOf(shownSummary.at, locale, region)}</span>}
              </div>
              {shownSummary ? <p className="text-xs text-foreground whitespace-pre-wrap [overflow-wrap:anywhere]">{shownSummary.text}</p> : <p className="text-xs text-foreground-muted">{t('support.ops.noSummary')}</p>}
              <Btn busy={busy === 'summary'} disabled={!canChat} onClick={summarise}>
                {shownSummary ? t('support.ops.summarizeAgain') : t('support.ops.summarize')}
              </Btn>
            </div>
          </Section>
          <Section title={t('support.ops.orders')} count={ctx.orders.length}>
            <OrdersBlock sessionId={sessionId} ctx={ctx} canWrite={canChat} windowGate={windowGate} onSent={refreshSoon} />
          </Section>
          <Section title={t('support.ops.quotations')} count={ctx.quotations.length}>
            <QuotationsBlock sessionId={sessionId} ctx={ctx} canChat={canChat} canQuote={canQuote} windowGate={windowGate} onChanged={refreshSoon} />
          </Section>
          <Section title={t('support.ops.payments')} count={ctx.payments.length} defaultOpen={false}>
            {ctx.payments.length === 0 ? (
              <p className="text-xs text-foreground-muted">{t('support.ops.noPayments')}</p>
            ) : (
              <ul className="space-y-1">
                {ctx.payments.slice(0, 8).map(p => (
                  <li key={p.id} className="flex items-center gap-2 text-xs">
                    <span className="min-w-0 flex-1 truncate text-foreground">
                      {p.orderNumber ? <Ltr>#{p.orderNumber}</Ltr> : t('support.ops.payment')} <span className="text-foreground-muted">{statusWord(p.method, t)} · {dateOf(p.at, locale, timeZone)}</span>
                    </span>
                    <Pill tone={/paid|captured|success/i.test(p.status) ? 'green' : /fail/i.test(p.status) ? 'red' : 'amber'}>{statusWord(p.status, t)}</Pill>
                    <span className="tabular-nums text-foreground">{money(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-foreground-secondary border-t border-border-default pt-1.5">
              {t.rich(ctx.dues.orders > 0 ? 'support.ops.duesAcross' : 'support.ops.dues', {
                amount: money(ctx.dues.total),
                count: ctx.dues.orders,
                n: formatNumber(ctx.dues.orders),
                b: chunks => <span className="font-semibold text-foreground">{chunks}</span>,
                muted: chunks => <span className="text-foreground-muted">{chunks}</span>,
              })}
            </p>
          </Section>
          <Section title={t('support.ops.actions')}>
            <ProductSender sessionId={sessionId} canChat={canChat} onSent={refreshSoon} />
            <div className="flex flex-wrap gap-1.5">
              <Btn busy={busy === 'quote'} disabled={!canQuote} onClick={draftQuote} title={t('support.ops.draftQuoteTitle')}>
                <FilePlus2 className="w-3 h-3" /> {t('support.ops.draftQuote')}
              </Btn>
              <Btn href={ap('/admin/quotations')}>{t('support.ops.newQuotation')}</Btn>
            </div>
            {draftLink && (
              <a href={draftLink.url} className="inline-flex items-center gap-1 text-[11px] font-medium text-primary-600 dark:text-primary-400 hover:underline">
                {t('support.ops.openQuotation', { number: draftLink.number })} <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {!ctx.window.open && session.channel === 'whatsapp' && <p className="text-[11px] text-foreground-muted">{t('support.ops.windowClosed')}</p>}
          </Section>
        </>
      )}
      <Section title={t('support.ops.notes')} count={notes.length}>
        {notes.length === 0 ? (
          <p className="text-xs text-foreground-muted flex items-center gap-1.5"><StickyNote className="w-3 h-3" /> {t('support.ops.noNotes')}</p>
        ) : (
          <ul className="space-y-1.5">
            {notes.map(n => (
              <li key={n.id} className="rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/15 px-2.5 py-1.5">
                <p className="text-xs text-foreground whitespace-pre-wrap break-words">{n.body}</p>
                <p className="text-[10px] text-foreground-muted mt-0.5">{n.adminName ?? t('support.ops.team')} · {timeOf(n.createdAt, locale, region)}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </aside>
  )
}
