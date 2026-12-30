'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, FileText, Loader2, RefreshCw, Send, Sparkles } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import { useAskedText, useMoneyText } from '@/components/admin/support/ops-api'
import { Btn, Pill } from '@/components/admin/support/ops-ui'
import { INBOX_INTENT_LABEL, type AiInsight, type CatalogMatch } from '@/lib/support/inbox-types'
import { chatPath, isWindowClosed, wa } from './api'

interface Props {
  chatId: string
  insights: AiInsight[]
  summary: { text: string; at: string | null } | null
  canWrite: boolean
  /** May attach a payment to an order (financial:write). */
  canFinancial?: boolean
  onUse: (text: string) => void
  onQuote: (messageId: string) => void
  onInsight: (i: AiInsight) => void
  onSummary: (s: { text: string; at: string | null }) => void
}

/** The AI's reading of the newest customer message, above the composer: suggested reply, product matches, quote, summary, payment. Sends only on a click. */
export default function AiStrip({ chatId, insights, summary, canWrite, canFinancial = false, onUse, onQuote, onInsight, onSummary }: Props) {
  const money = useMoneyText()
  const asked = useAskedText()
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  const [open, setOpen] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [showSummary, setShowSummary] = useState(false)
  const insight = useMemo(() => insights.find(i => i.kind === 'message') ?? null, [insights])
  const matches = useMemo(() => {
    if (!insight) return []
    const seen = new Set<string>()
    return [...insight.replyProducts, ...insight.items.flatMap(it => it.matches.slice(0, 2))].filter((m: CatalogMatch) => !seen.has(`${m.productId}:${m.variantId}`) && !!seen.add(`${m.productId}:${m.variantId}`)).slice(0, 4)
  }, [insight])

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    try {
      await fn()
    } finally {
      setBusy(null)
    }
  }
  const base = chatPath(chatId)
  const reread = () =>
    run('again', async () => {
      const r = await wa.api(`${base}/ai/analyze`, 'POST', insight?.messageId ? { messageId: insight.messageId } : {})
      if (r.ok && r.data.insight) onInsight(r.data.insight)
      else toast.error(r.error ?? t('waThread.ai.readAgainFailed'))
    })
  const sendReply = () =>
    run('send', async () => {
      if (!insight?.reply) return
      const r = await wa.api(`${base}/ai/insights/${insight.id}`, 'POST', { action: 'send', text: insight.reply.trim() })
      if (r.ok) {
        if (r.data.insight) onInsight(r.data.insight)
        toast.success(t('waThread.ai.replySent'))
      } else toast.error(isWindowClosed(r) ? t('waThread.windowClosed') : r.error ?? t('waThread.ai.sendFailed'))
    })
  const dismiss = () =>
    run('dismiss', async () => {
      if (!insight) return
      const r = await wa.api(`${base}/ai/insights/${insight.id}`, 'POST', { action: 'dismiss' })
      if (r.ok) onInsight(r.data.insight ?? { ...insight, status: 'dismissed' })
      else toast.error(r.error ?? t('waThread.ai.dismissFailed'))
    })
  const sendProduct = (m: CatalogMatch) =>
    run(`card:${m.productId}`, async () => {
      const r = await wa.api(`${base}/send`, 'POST', { kind: 'product', productId: m.productId, variantId: m.variantId })
      if (r.ok) toast.success(t('waThread.ai.productSent'))
      else toast.error(isWindowClosed(r) ? t('waThread.windowClosed') : r.error ?? t('waThread.ai.sendFailed'))
    })
  const summarize = () =>
    run('summary', async () => {
      const r = await wa.api(`${base}/ai/summary`, 'POST')
      if (r.ok && r.data.summary) {
        onSummary(r.data.summary)
        setShowSummary(true)
      } else toast.error(r.error ?? t('waThread.ai.summarizeFailed'))
    })
  // i18n-keys: admin.customers.waThread.ai.paymentStatus.*
  const paymentStatus = (s: string) => (t.has(`waThread.ai.paymentStatus.${s}`) ? t(`waThread.ai.paymentStatus.${s}`) : t('waThread.ai.paymentOther', { status: s.replace(/_/g, ' ') }))
  const attachPayment = () =>
    run('pay', async () => {
      if (!insight) return
      const r = await wa.api(`${base}/ai/payment`, 'POST', { insightId: insight.id })
      if (r.ok) toast.success(r.data.status ? paymentStatus(String(r.data.status)) : t('waThread.ai.attached'))
      else toast.error(r.error ?? t('waThread.ai.attachFailed'))
    })
  // i18n-keys: admin.customers.waThread.ai.intent.*
  const intentLabel = (i: keyof typeof INBOX_INTENT_LABEL) => (t.has(`waThread.ai.intent.${i}`) ? t(`waThread.ai.intent.${i}`) : INBOX_INTENT_LABEL[i])

  const pay = insight?.payment
  const live = insight && (insight.status === 'ready' || insight.status === 'dismissed' || insight.status === 'failed' || insight.status === 'pending')
  const canReply = !!insight?.reply && insight.status !== 'sent' && insight.status !== 'auto' && insight.status !== 'dismissed'

  return (
    <div role="region" aria-label={t('waThread.ai.region')} className="shrink-0 border-t border-violet-200 dark:border-violet-900/50 bg-violet-50/50 dark:bg-violet-900/10 px-3 py-1.5">
      <div className="flex items-center gap-2 min-h-7">
        <Sparkles className="w-3.5 h-3.5 text-violet-500 shrink-0" />
        {/* i18n-ignore */}
        <span className="text-xs font-semibold text-violet-700 dark:text-violet-300">AI</span>
        {insight?.status === 'pending' && (
          <span className="text-xs text-violet-700 dark:text-violet-300 inline-flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin" /> {t('waThread.ai.reading')}
          </span>
        )}
        {insight?.intent && insight.status !== 'pending' && <Pill tone="violet">{intentLabel(insight.intent)}</Pill>}
        {!insight && <span className="text-xs text-foreground-muted">{t('waThread.ai.nothing')}</span>}
        <span className="flex-1" />
        {canWrite && (
          <Btn busy={busy === 'summary'} onClick={summarize}>
            {t('waThread.ai.summarize')}
          </Btn>
        )}
        <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} aria-label={open ? t('waThread.ai.collapse') : t('waThread.ai.expand')} className="h-6 max-md:h-control w-6 max-md:w-control rounded-full flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? '' : '-rotate-90'}`} />
        </button>
      </div>
      {open && (
        <div className="pb-1.5 max-md:pb-2.5 space-y-2 max-h-[40vh] overflow-y-auto">
          {(showSummary || !insight) && summary && (
            <p className="rounded-lg bg-surface px-2.5 py-2 text-xs text-foreground-secondary whitespace-pre-wrap">
              {t.rich('waThread.ai.summary', { b: c => <span className="font-medium text-foreground">{c}</span>, text: summary.text })}
            </p>
          )}
          {insight?.status === 'failed' && (
            <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-2">
              {insight.error ? t('waThread.ai.readFailedWith', { error: insight.error }) : t('waThread.ai.readFailed')}
              {canWrite && (
                <Btn busy={busy === 'again'} onClick={reread}>
                  <RefreshCw className="w-3 h-3" /> {t('waThread.ai.tryAgain')}
                </Btn>
              )}
            </p>
          )}
          {live && insight.status === 'ready' && (
            <>
              {insight.transcript && <p className="text-xs text-foreground-secondary">{t.rich('waThread.ai.voiceNote', { b: c => <span className="font-medium text-foreground">{c}</span>, text: insight.transcript })}</p>}
              {insight.imageText && <p className="text-xs text-foreground-secondary">{t.rich('waThread.ai.inImage', { b: c => <span className="font-medium text-foreground">{c}</span>, text: insight.imageText })}</p>}
              {canReply && (
                <div className="rounded-lg bg-surface border border-border-default px-2.5 py-2 space-y-1.5">
                  <p className="text-[11px] font-semibold text-foreground-muted">{t('waThread.ai.suggested')}</p>
                  <p className="text-xs text-foreground whitespace-pre-wrap">{insight.reply}</p>
                  {canWrite && (
                    <div className="flex flex-wrap gap-1.5">
                      <Btn onClick={() => onUse(insight.reply ?? '')}>{t('waThread.ai.use')}</Btn>
                      <Btn primary busy={busy === 'send'} onClick={sendReply}>
                        <Send className="w-3 h-3" /> {t('waThread.ai.send')}
                      </Btn>
                      <Btn busy={busy === 'dismiss'} onClick={dismiss}>
                        {t('waThread.ai.dismiss')}
                      </Btn>
                    </div>
                  )}
                </div>
              )}
              {matches.length > 0 && (
                <div className="flex flex-wrap gap-1.5" aria-label={t('waThread.ai.matches')}>
                  {matches.map(m => (
                    <button key={`${m.productId}:${m.variantId}`} type="button" disabled={!canWrite || busy === `card:${m.productId}`} onClick={() => sendProduct(m)} title={t('waThread.ai.sendCard')} className="inline-flex items-center gap-1.5 max-w-full rounded-full border border-border-default bg-surface px-2.5 py-1 text-[11px] text-foreground hover:bg-surface-secondary disabled:opacity-60 max-md:relative max-md:hit-44">
                      <span className="truncate max-w-[12rem]">{m.name}</span>
                      <span className="tabular-nums text-foreground-secondary">{asked(m)}</span>
                    </button>
                  ))}
                </div>
              )}
              {pay && (
                <div className="rounded-lg bg-surface px-2.5 py-2 text-xs space-y-1.5">
                  <p className="text-foreground">
                    {pay.utr ? t('waThread.ai.utr', { utr: pay.utr }) : t('waThread.ai.screenshot')}
                    {pay.amount != null && `, ${money(pay.amount)}`}
                    {pay.intent ? <span className="text-emerald-700 dark:text-emerald-400">{t('waThread.ai.orderRef', { number: pay.intent.orderNumber ?? pay.intent.orderId ?? '' })}</span> : <span className="text-foreground-muted">{t('waThread.ai.noPayment')}</span>}
                  </p>
                  {pay.intent && (
                    <Btn primary busy={busy === 'pay'} disabled={!canFinancial} title={canFinancial ? undefined : t('waThread.ai.needsFinancial')} onClick={attachPayment}>
                      {t('waThread.ai.attach')}
                    </Btn>
                  )}
                </div>
              )}
              {canWrite && insight.messageId && (
                <div className="flex flex-wrap gap-1.5">
                  <Btn onClick={() => onQuote(insight.messageId!)}>
                    <FileText className="w-3 h-3" /> {t('waThread.ai.draftQuote')}
                  </Btn>
                  <Btn busy={busy === 'again'} onClick={reread}>
                    <RefreshCw className="w-3 h-3" /> {t('waThread.ai.reread')}
                  </Btn>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
