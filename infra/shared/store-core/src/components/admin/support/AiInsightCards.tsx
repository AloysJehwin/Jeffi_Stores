'use client'

import { useEffect, useState } from 'react'
import { ExternalLink, FileText, Loader2, RefreshCw, Send, Sparkles } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { useActionToast } from '@/components/admin/kit/toast'
import { INBOX_INTENT_LABEL, type AiInsight, type CatalogMatch, type ExtractedItem, type OpsContext } from '@/lib/support/inbox-types'
import { useAskedText, useMoneyText, useOpsApi } from './ops-api'
import { Btn, Pill, statusWord, stockText, stockTone } from './ops-ui'

interface Gates {
  chat: boolean
  financial: boolean
  quotations: boolean
}

const pct = (n: number | null) => (n == null ? '' : `${Math.round(n * 100)}%`)

type T = ReturnType<typeof useTranslations<'admin.customers'>>
// i18n-keys: admin.customers.support.intent.*
const intentText = (i: NonNullable<AiInsight['intent']>, t: T) => (t.has(`support.intent.${i}`) ? t(`support.intent.${i}`) : INBOX_INTENT_LABEL[i])

function MatchRow({ m, picked, onPick, canSend, onSendCard }: { m: CatalogMatch; picked?: boolean; onPick?: () => void; canSend: boolean; onSendCard: () => void }) {
  const asked = useAskedText()
  const t = useTranslations('admin.customers')
  return (
    <li className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 ${picked ? 'border-primary-400 bg-primary-50/50 dark:bg-primary-900/10' : 'border-border-default'}`}>
      {onPick && <input type="radio" checked={!!picked} onChange={onPick} aria-label={t('support.insight.use', { name: m.name })} className="shrink-0 accent-primary-500" />}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-xs font-medium text-foreground">{m.name}</span>
          {m.url && (
            <a href={m.url} target="_blank" rel="noopener noreferrer" aria-label={t('support.insight.openProduct', { name: m.name })} className="text-foreground-muted hover:text-foreground shrink-0">
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-1.5 mt-0.5">
          <span className="text-[11px] tabular-nums text-foreground-secondary">{asked(m)}</span>
          <Pill tone={stockTone(m.stockStatus)}>{stockText(m.stockStatus, m.stockQty, t)}</Pill>
        </span>
      </span>
      {canSend && <Btn onClick={onSendCard} title={t('support.insight.cardTitle')}>{t('support.insight.card')}</Btn>}
    </li>
  )
}

function ItemBlock({ item, chosen, onChoose, canSend, sendCard }: { item: ExtractedItem; chosen: number; onChoose: (i: number) => void; canSend: boolean; sendCard: (m: CatalogMatch) => void }) {
  const t = useTranslations('admin.customers')
  return (
    <div className="space-y-1">
      <p className="text-xs text-foreground [overflow-wrap:anywhere]">
        <span className="font-medium">{item.name || item.text}</span>
        {item.qty != null && <span className="text-foreground-muted"> · {item.qty}{item.unit ? ` ${item.unit}` : ''}</span>}
        {Object.entries(item.specs ?? {}).map(([k, v]) => (
          <span key={k} className="text-foreground-muted"> · {v}</span>
        ))}
      </p>
      {item.matches.length === 0 ? (
        <p className="text-[11px] text-foreground-muted">{t('support.insight.noMatch')}</p>
      ) : (
        <ul className="space-y-1">
          {item.matches.slice(0, 3).map((m, i) => (
            <MatchRow key={`${m.productId}:${m.variantId ?? ''}`} m={m} picked={chosen === i} onPick={() => onChoose(i)} canSend={canSend} onSendCard={() => sendCard(m)} />
          ))}
        </ul>
      )}
    </div>
  )
}

/** One insight: what the AI read, what it matched, and a reply for the agent to edit and send. */
export function InsightCard({ insight, sessionId, gates, onInsight, onChanged }: { insight: AiInsight; sessionId: string; gates: Gates; onInsight: (i: AiInsight) => void; onChanged: () => void }) {
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const { api, sendToChat } = useOpsApi()
  const toast = useActionToast()
  const [reply, setReply] = useState(insight.reply ?? '')
  const [busy, setBusy] = useState<string | null>(null)
  const [chosen, setChosen] = useState<Record<number, number>>({})
  const [quoteLink, setQuoteLink] = useState<{ number: string; url: string } | null>(null)
  useEffect(() => setReply(insight.reply ?? ''), [insight.id, insight.reply])

  const base = `sessions/${sessionId}`
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    try {
      await fn()
    } finally {
      setBusy(null)
    }
  }

  if (insight.status === 'pending') {
    return (
      <div className="rounded-xl border border-violet-200 dark:border-violet-900/50 bg-violet-50/50 dark:bg-violet-900/10 px-3 py-2.5 text-xs text-violet-700 dark:text-violet-300 flex items-center gap-2">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t('support.insight.reading')}
      </div>
    )
  }
  if (insight.status === 'failed') {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/60 dark:bg-red-900/10 px-3 py-2.5 text-xs text-red-700 dark:text-red-300 space-y-1.5">
        <p className="[overflow-wrap:anywhere]">{insight.error ? t('support.insight.readFailedReason', { error: insight.error }) : t('support.insight.readFailed')}</p>
        <Btn busy={busy === 'again'} disabled={!gates.chat} onClick={() => run('again', async () => { const r = await api(`${base}/ai/analyze`, 'POST', insight.messageId ? { messageId: insight.messageId } : {}); if (r.ok && r.data.insight) onInsight(r.data.insight); else toast.error(r.error ?? t('support.insight.rereadFailed')) })}>
          <RefreshCw className="w-3 h-3" /> {t('support.ops.tryAgain')}
        </Btn>
      </div>
    )
  }
  if (insight.status === 'sent' || insight.status === 'dismissed' || insight.status === 'auto') {
    return (
      <p className="text-[11px] text-foreground-muted">
        {insight.status === 'sent' ? t('support.insight.repliedNote') : insight.status === 'auto' ? t('support.insight.autoAnswered') : t('support.insight.dismissed')}
        {insight.reply && insight.status !== 'dismissed' && <span className="block mt-0.5 italic line-clamp-2 [overflow-wrap:anywhere]">{insight.reply}</span>}
      </p>
    )
  }

  const followup = insight.kind === 'followup'
  const sendCard = (m: CatalogMatch) =>
    run(`card:${m.productId}`, async () => {
      const r = await sendToChat(sessionId, { kind: 'product', productId: m.productId, variantId: m.variantId })
      r.ok ? toast.success(t('support.insight.cardSent')) : toast.error(r.error ?? t('support.ops.couldNotSend'))
    })
  const sendReply = () =>
    run('send', async () => {
      const r = await api(`${base}/ai/insights/${insight.id}`, 'POST', { action: 'send', text: reply.trim() })
      if (r.ok) {
        if (r.data.insight) onInsight(r.data.insight)
        toast.success(t('support.insight.replySent'))
        onChanged()
      } else toast.error(r.status === 409 && r.data?.code === 'window_closed' ? t('support.insight.windowClosed') : r.error ?? t('support.ops.couldNotSend'))
    })
  const dismiss = () =>
    run('dismiss', async () => {
      const r = await api(`${base}/ai/insights/${insight.id}`, 'POST', { action: 'dismiss' })
      r.ok ? onInsight(r.data.insight ?? { ...insight, status: 'dismissed' }) : toast.error(r.error ?? t('support.insight.dismissFailed'))
    })
  const addToQuote = () =>
    run('quote', async () => {
      const items = insight.items
        .map((it, i) => ({ it, m: it.matches[chosen[i] ?? 0] }))
        .filter(x => x.m)
        .map(x => ({ productId: x.m.productId, variantId: x.m.variantId, qty: x.it.qty ?? 1 }))
      const r = await api(`${base}/ai/quote`, 'POST', items.length ? { insightId: insight.id, items } : { insightId: insight.id })
      if (r.ok) {
        toast.success(t('support.ops.quoteDrafted', { number: String(r.data.number ?? '') }))
        if (r.data.editUrl) setQuoteLink({ number: r.data.number ?? '', url: r.data.editUrl })
        onChanged()
      } else toast.error(r.error ?? t('support.insight.draftFailed'))
    })
  const attachPayment = () =>
    run('pay', async () => {
      const r = await api(`${base}/ai/payment`, 'POST', { insightId: insight.id })
      r.ok ? toast.success(r.data.status ? t('support.insight.paymentStatus', { status: statusWord(String(r.data.status), t) }) : t('support.insight.attached')) : toast.error(r.error ?? t('support.insight.attachFailed'))
      if (r.ok) onChanged()
    })

  const pay = insight.payment
  const quoteNote = quoteLink && (
    <a href={quoteLink.url} className="inline-flex items-center gap-1 text-[11px] font-medium text-primary-600 dark:text-primary-400 hover:underline">
      {t('support.ops.openQuotation', { number: quoteLink.number })} <ExternalLink className="w-3 h-3" />
    </a>
  )
  const hasMatches = insight.items.some(i => i.matches.length)
  return (
    <div className="rounded-xl border border-violet-200 dark:border-violet-900/50 bg-surface-elevated p-2.5 space-y-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Sparkles className="w-3.5 h-3.5 text-violet-500" />
        {followup ? <Pill tone="amber">{t('support.insight.followUp')}</Pill> : insight.intent && <Pill tone="violet">{intentText(insight.intent, t)}</Pill>}
        {!followup && insight.confidence != null && <span className="text-[10px] text-foreground-muted">{t('support.insight.sure', { percent: pct(insight.confidence) })}</span>}
        {!followup && (
          <button
            type="button"
            disabled={!gates.chat || busy === 'again'}
            onClick={() => run('again', async () => { const r = await api(`${base}/ai/analyze`, 'POST', insight.messageId ? { messageId: insight.messageId } : {}); if (r.ok && r.data.insight) onInsight(r.data.insight); else toast.error(r.error ?? t('support.insight.rereadFailed')) })}
            className="ms-auto inline-flex items-center gap-1 text-[10px] text-foreground-muted hover:text-foreground disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${busy === 'again' ? 'animate-spin' : ''}`} /> {t('support.ops.reread')}
          </button>
        )}
      </div>
      {insight.transcript && (
        <p className="text-xs text-foreground-secondary [overflow-wrap:anywhere]">{t.rich('support.insight.voiceNote', { text: insight.transcript, b: chunks => <span className="font-medium text-foreground">{chunks}</span> })}</p>
      )}
      {insight.imageText && (
        <p className="text-xs text-foreground-secondary [overflow-wrap:anywhere]">{t.rich('support.insight.inImage', { text: insight.imageText, b: chunks => <span className="font-medium text-foreground">{chunks}</span> })}</p>
      )}
      {insight.items.length > 0 && (
        <div className="space-y-2">
          {insight.items.map((it, i) => (
            <ItemBlock key={i} item={it} chosen={chosen[i] ?? 0} onChoose={n => setChosen(c => ({ ...c, [i]: n }))} canSend={gates.chat} sendCard={sendCard} />
          ))}
        </div>
      )}
      {pay && (
        <div className="rounded-lg bg-surface-secondary px-2.5 py-2 text-xs space-y-1.5">
          <p className="text-foreground [overflow-wrap:anywhere]">
            {pay.utr ? `UTR ${pay.utr}` : t('support.insight.paymentScreenshot')}
            {pay.amount != null && `, ${money(pay.amount)}`}
            {pay.intent ? <span className="text-emerald-700 dark:text-emerald-400">, {t('support.insight.matchesOrder', { number: String(pay.intent.orderNumber ?? pay.intent.orderId ?? '') })}</span> : <span className="text-foreground-muted">, {t('support.insight.noOpenPayment')}</span>}
          </p>
          {pay.intent && (
            <Btn primary busy={busy === 'pay'} disabled={!gates.financial} title={gates.financial ? undefined : t('support.insight.needsFinancial')} onClick={attachPayment}>
              {t('support.insight.attach')}
            </Btn>
          )}
        </div>
      )}
      {(insight.reply != null || followup) && (
        <div className="space-y-1.5">
          <textarea
            value={reply}
            onChange={e => setReply(e.target.value)}
            rows={4}
            aria-label={followup ? t('support.insight.followUpMessage') : t('support.insight.suggestedReply')}
            className="w-full rounded-lg border border-border-default bg-surface px-2.5 py-2 text-xs leading-5 text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <Btn primary busy={busy === 'send'} disabled={!gates.chat || !reply.trim()} onClick={sendReply}>
              <Send className="w-3 h-3" /> {t('support.ops.send')}
            </Btn>
            {!followup && hasMatches && gates.quotations && (
              <Btn busy={busy === 'quote'} onClick={addToQuote}>
                <FileText className="w-3 h-3" /> {t('support.insight.addToQuote')}
              </Btn>
            )}
            <Btn busy={busy === 'dismiss'} disabled={!gates.chat} onClick={dismiss}>
              {t('support.insight.dismiss')}
            </Btn>
          </div>
          {quoteNote}
        </div>
      )}
      {insight.reply == null && !followup && (
        <div className="flex flex-wrap gap-1.5">
          {hasMatches && gates.quotations && (
            <Btn busy={busy === 'quote'} onClick={addToQuote}>
              <FileText className="w-3 h-3" /> {t('support.insight.addToQuote')}
            </Btn>
          )}
          <Btn busy={busy === 'dismiss'} disabled={!gates.chat} onClick={dismiss}>
            {t('support.insight.dismiss')}
          </Btn>
          {quoteNote}
        </div>
      )}
    </div>
  )
}

/** A quotation the customer accepted: convert it to an order, then send the payment link. */
export function AcceptedQuotations({ sessionId, ctx, gates, onChanged }: { sessionId: string; ctx: OpsContext; gates: Gates; onChanged: () => void }) {
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const { api, sendToChat } = useOpsApi()
  const toast = useActionToast()
  const [busy, setBusy] = useState<string | null>(null)
  const [done, setDone] = useState<Record<string, { orderId: string; orderNumber: string }>>({})
  const accepted = ctx.quotations.filter(q => q.customerResponse === 'accepted' && (!q.convertedOrderId || done[q.id]))
  if (!accepted.length) return null
  const convert = async (qid: string) => {
    setBusy(`c:${qid}`)
    const r = await api(`sessions/${sessionId}/quotations/${qid}/convert`, 'POST')
    setBusy(null)
    if (r.ok) {
      setDone(d => ({ ...d, [qid]: { orderId: r.data.orderId, orderNumber: r.data.orderNumber } }))
      toast.success(t('support.ops.orderCreated', { number: String(r.data.orderNumber ?? '') }))
      onChanged()
    } else toast.error(r.error ?? t('support.insight.convertQuotationFailed'))
  }
  const payLink = async (qid: string, orderId: string) => {
    setBusy(`p:${qid}`)
    const r = await sendToChat(sessionId, { kind: 'payment_link', orderId })
    setBusy(null)
    r.ok ? toast.success(t('support.ops.paymentLinkSent')) : toast.error(r.error ?? t('support.insight.linkFailed'))
  }
  return (
    <>
      {accepted.map(q => {
        const d = done[q.id]
        return (
          <div key={q.id} className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-900/10 p-2.5 space-y-1.5">
            <p className="text-xs text-foreground">
              {t.rich(d ? 'support.insight.becameOrder' : 'support.insight.wasAccepted', {
                number: q.number,
                order: String(d?.orderNumber ?? ''),
                total: money(q.total),
                b: chunks => <span className="font-semibold">{chunks}</span>,
              })}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {!d && (
                <Btn primary busy={busy === `c:${q.id}`} disabled={!gates.quotations} onClick={() => convert(q.id)}>
                  {t('support.insight.convertToOrder')}
                </Btn>
              )}
              {d && (
                <Btn primary busy={busy === `p:${q.id}`} disabled={!gates.chat} onClick={() => payLink(q.id, d.orderId)}>
                  {t('support.insight.sendPaymentLink')}
                </Btn>
              )}
              {d && (
                <Btn href={ap(`/admin/orders/${d.orderId}/view`)}>
                  {t('support.insight.openOrder')}
                </Btn>
              )}
            </div>
          </div>
        )
      })}
    </>
  )
}
