'use client'

import { useEffect, useState } from 'react'
import { Check, Loader2, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import { useMoneyText, type SendBody } from '@/components/admin/support/ops-api'
import type { OpsContext } from '@/lib/support/inbox-types'
import type { ChatDocItem, ChatDocKind, ChatDocList } from '@/lib/whatsapp/documents'
import type { SupportMessage } from '@/lib/support/types'
import { chatPath, isWindowClosed, wa } from './api'

// The server module is not imported at runtime: only its types.
// i18n-keys: admin.customers.waThread.docs.extra.*
const EXTRA = ['receipt', 'packing_slip', 'einvoice', 'ewaybill', 'purchase_order'] as const satisfies readonly ChatDocKind[]

interface Props {
  chatId: string
  windowOpen: boolean
  onClose: () => void
  onSent?: (message: SupportMessage | null) => void
}

const Row = ({ label, sub, busy, done, onSend }: { label: string; sub?: string; busy: boolean; done: boolean; onSend: () => void }) => {
  const t = useTranslations('admin.customers')
  return (
    <li className="flex items-center gap-2 px-1 py-1">
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium text-foreground truncate">{label}</span>
        {sub && <span className="block text-[11px] text-foreground-muted truncate">{sub}</span>}
      </span>
      <button type="button" onClick={onSend} disabled={busy} aria-label={t('waThread.docs.sendLabel', { label })} className="shrink-0 h-7 max-md:h-control px-2.5 rounded-lg border border-border-default text-[11px] font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap">
        {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : done ? <Check className="w-3 h-3 text-emerald-500" /> : null}
        {done ? t('waThread.docs.sent') : t('waThread.docs.send')}
      </button>
    </li>
  )
}

/** Inline menu above the composer: this customer's quotations, invoices, order confirmations, payment requests and order status. */
export default function DocumentsMenu({ chatId, windowOpen, onClose, onSent }: Props) {
  const money = useMoneyText()
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  const [ctx, setCtx] = useState<OpsContext | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [done, setDone] = useState<Record<string, true>>({})
  const [windowNote, setWindowNote] = useState(false)
  const [docs, setDocs] = useState<Partial<ChatDocList>>({})

  useEffect(() => {
    let dead = false
    wa.api<Partial<ChatDocList>>(chatPath(chatId, 'documents')).then(r => {
      if (!dead && r.ok) setDocs(r.data ?? {})
    })
    wa.api<OpsContext>(chatPath(chatId, 'context')).then(r => {
      if (dead) return
      if (r.ok) setCtx(r.data)
      else setError(r.error ?? '')
    })
    return () => {
      dead = true
    }
  }, [chatId])

  const send = async (key: string, body: SendBody) => {
    setBusy(key)
    setWindowNote(false)
    const r = await wa.api<{ message: SupportMessage }>(chatPath(chatId, 'send'), 'POST', body)
    setBusy(null)
    if (r.ok) {
      setDone(d => ({ ...d, [key]: true }))
      onSent?.(r.data.message ?? null)
      toast.success(t('waThread.docs.sent'))
    } else if (isWindowClosed(r)) setWindowNote(true)
    else toast.error(r.error ?? t('waThread.docs.sendFailed'))
  }

  const sendDoc = async (key: string, doc: ChatDocKind, id: string) => {
    setBusy(key)
    setWindowNote(false)
    const r = await wa.api<{ message: SupportMessage }>(chatPath(chatId, 'documents'), 'POST', { doc, id })
    setBusy(null)
    if (r.ok) {
      setDone(d => ({ ...d, [key]: true }))
      onSent?.(r.data.message ?? null)
      toast.success(t('waThread.docs.sent'))
    } else if (isWindowClosed(r)) setWindowNote(true)
    else toast.error(r.error ?? t('waThread.docs.sendFailed'))
  }

  const orders = (ctx?.orders ?? []).slice(0, 10)
  const extra = EXTRA.map(kind => ({ kind, items: (docs[kind] ?? []) as ChatDocItem[] })).filter(e => e.items.length > 0)
  // i18n-keys: admin.customers.waThread.docs.status.*
  const statusLabel = (s: string) => (t.has(`waThread.docs.status.${s}`) ? t(`waThread.docs.status.${s}`) : s)
  const unpaid = orders.filter(o => o.due > 0)
  const invoices = orders.filter(o => o.invoiceNumber)
  const quotes = (ctx?.quotations ?? []).slice(0, 10)
  const cap = ctx?.capabilities
  const Head = ({ children }: { children: string }) => <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted mt-1">{children}</p>

  return (
    <div role="region" aria-label={t('waThread.docs.region')} className="shrink-0 border-t border-border-default bg-surface px-3 py-2.5 space-y-1.5 max-h-[55vh] overflow-y-auto">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-xs font-semibold uppercase tracking-wide text-foreground-secondary">{t('waThread.docs.title')}</p>
        <button type="button" onClick={onClose} aria-label={t('waThread.docs.close')} className="h-7 max-md:h-control w-7 max-md:w-control rounded-full flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
          <X className="w-4 h-4" />
        </button>
      </div>
      {!windowOpen && cap?.documentTemplates && <p className="text-[11px] text-foreground-muted">{t('waThread.docs.windowClosed')}</p>}
      {windowNote && <p role="alert" className="rounded-lg bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">{t('waThread.windowClosed')}</p>}
      {error !== null && <p className="text-xs text-red-500">{error || t('waThread.docs.loadFailed')}</p>}
      {!ctx && error === null && (
        <p className="text-xs text-foreground-muted flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> {t('waThread.docs.loading')}
        </p>
      )}
      {ctx && !quotes.length && !orders.length && !extra.length && <p className="text-xs text-foreground-muted">{t('waThread.docs.empty')}</p>}
      {quotes.length > 0 && (
        <>
          <Head>{t('waThread.docs.quotations')}</Head>
          <ul>
            {quotes.map(q => (
              <Row key={q.id} label={t('waThread.docs.quotation', { number: q.number })} sub={t('waThread.docs.totalStatus', { total: money(q.total), status: statusLabel(q.status) })} busy={busy === `q:${q.id}`} done={!!done[`q:${q.id}`]} onSend={() => send(`q:${q.id}`, { kind: 'document', doc: 'quotation', id: q.id })} />
            ))}
          </ul>
        </>
      )}
      {invoices.length > 0 && (
        <>
          <Head>{t('waThread.docs.invoices')}</Head>
          <ul>
            {invoices.map(o => (
              <Row key={o.id} label={t('waThread.docs.invoice', { number: String(o.invoiceNumber) })} sub={t('waThread.docs.orderTotal', { number: o.number, total: money(o.total) })} busy={busy === `i:${o.id}`} done={!!done[`i:${o.id}`]} onSend={() => send(`i:${o.id}`, { kind: 'document', doc: 'invoice', id: o.id })} />
            ))}
          </ul>
        </>
      )}
      {orders.length > 0 && (
        <>
          <Head>{t('waThread.docs.orders')}</Head>
          <ul>
            {orders.map(o => (
              <li key={o.id} className="border-b border-border-default last:border-0">
                <ul>
                  <Row label={t('waThread.docs.orderConfirmation', { number: o.number })} sub={t('waThread.docs.totalStatus', { total: money(o.total), status: statusLabel(o.status) })} busy={busy === `o:${o.id}`} done={!!done[`o:${o.id}`]} onSend={() => send(`o:${o.id}`, { kind: 'document', doc: 'order', id: o.id })} />
                  <Row label={t('waThread.docs.orderStatus', { number: o.number })} sub={o.items ?? undefined} busy={busy === `s:${o.id}`} done={!!done[`s:${o.id}`]} onSend={() => send(`s:${o.id}`, { kind: 'order_status', orderId: o.id })} />
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
      {unpaid.length > 0 && (cap?.paymentLink || cap?.upiQr) && (
        <>
          <Head>{t('waThread.docs.payment')}</Head>
          <ul>
            {unpaid.map(o => (
              <li key={o.id}>
                <ul>
                  {cap?.paymentLink && <Row label={t('waThread.docs.paymentLink', { number: o.number })} sub={t('waThread.docs.due', { amount: money(o.due) })} busy={busy === `p:${o.id}`} done={!!done[`p:${o.id}`]} onSend={() => send(`p:${o.id}`, { kind: 'payment_link', orderId: o.id })} />}
                  {cap?.upiQr && <Row label={t('waThread.docs.upiQr', { number: o.number })} sub={t('waThread.docs.due', { amount: money(o.due) })} busy={busy === `u:${o.id}`} done={!!done[`u:${o.id}`]} onSend={() => send(`u:${o.id}`, { kind: 'upi_qr', orderId: o.id })} />}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
      {extra.map(e => (
        <div key={e.kind}>
          <Head>{t(`waThread.docs.extra.${e.kind}`)}</Head>
          {e.kind === 'purchase_order' && docs.supplier && <p className="text-[11px] text-foreground-muted truncate">{t('waThread.docs.to', { name: docs.supplier })}</p>}
          <ul>
            {e.items.map(i => (
              <Row key={i.id} label={i.label} sub={i.sub ?? undefined} busy={busy === `${e.kind}:${i.id}`} done={!!done[`${e.kind}:${i.id}`]} onSend={() => sendDoc(`${e.kind}:${i.id}`, e.kind, i.id)} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
