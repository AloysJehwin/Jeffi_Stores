'use client'

import { useEffect, useState } from 'react'
import { Check, Loader2, X } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { inr, type SendBody } from '@/components/admin/support/ops-api'
import type { OpsContext } from '@/lib/support/inbox-types'
import type { ChatDocItem, ChatDocKind, ChatDocList } from '@/lib/whatsapp/documents'
import type { SupportMessage } from '@/lib/support/types'
import { chatPath, isWindowClosed, WINDOW_CLOSED, wa } from './api'

// The server module is not imported at runtime: only its types.
const EXTRA: Array<{ kind: ChatDocKind; title: string; action: string }> = [
  { kind: 'receipt', title: 'Receipts', action: 'Send' },
  { kind: 'packing_slip', title: 'Packing slips', action: 'Send' },
  { kind: 'einvoice', title: 'E-invoices', action: 'Send' },
  { kind: 'ewaybill', title: 'E-way bills', action: 'Send' },
  { kind: 'purchase_order', title: 'Purchase orders', action: 'Send' },
]

interface Props {
  chatId: string
  windowOpen: boolean
  onClose: () => void
  onSent?: (message: SupportMessage | null) => void
}

const Row = ({ label, sub, busy, done, onSend, action = 'Send' }: { label: string; sub?: string; busy: boolean; done: boolean; onSend: () => void; action?: string }) => (
  <li className="flex items-center gap-2 px-1 py-1">
    <span className="min-w-0 flex-1">
      <span className="block text-xs font-medium text-foreground truncate">{label}</span>
      {sub && <span className="block text-[11px] text-foreground-muted truncate">{sub}</span>}
    </span>
    <button type="button" onClick={onSend} disabled={busy} aria-label={`${action} ${label}`} className="shrink-0 h-7 px-2.5 rounded-lg border border-border-default text-[11px] font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap">
      {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : done ? <Check className="w-3 h-3 text-emerald-500" /> : null}
      {done ? 'Sent' : action}
    </button>
  </li>
)

/** Inline menu above the composer: this customer's quotations, invoices, order confirmations, payment requests and order status. */
export default function DocumentsMenu({ chatId, windowOpen, onClose, onSent }: Props) {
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
      else setError(r.error ?? 'Could not load this customer’s documents')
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
      toast.success('Sent')
    } else if (isWindowClosed(r)) setWindowNote(true)
    else toast.error(r.error ?? 'Could not send that')
  }

  const sendDoc = async (key: string, doc: ChatDocKind, id: string) => {
    setBusy(key)
    setWindowNote(false)
    const r = await wa.api<{ message: SupportMessage }>(chatPath(chatId, 'documents'), 'POST', { doc, id })
    setBusy(null)
    if (r.ok) {
      setDone(d => ({ ...d, [key]: true }))
      onSent?.(r.data.message ?? null)
      toast.success('Sent')
    } else if (isWindowClosed(r)) setWindowNote(true)
    else toast.error(r.error ?? 'Could not send that')
  }

  const orders = (ctx?.orders ?? []).slice(0, 10)
  const extra = EXTRA.map(e => ({ ...e, items: (docs[e.kind] ?? []) as ChatDocItem[] })).filter(e => e.items.length > 0)
  const unpaid = orders.filter(o => o.due > 0)
  const invoices = orders.filter(o => o.invoiceNumber)
  const quotes = (ctx?.quotations ?? []).slice(0, 10)
  const cap = ctx?.capabilities
  const Head = ({ children }: { children: string }) => <p className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted mt-1">{children}</p>

  return (
    <div role="region" aria-label="Documents" className="shrink-0 border-t border-border-default bg-surface px-3 py-2.5 space-y-1.5 max-h-[55vh] overflow-y-auto">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-xs font-semibold uppercase tracking-wide text-foreground-secondary">Send a document</p>
        <button type="button" onClick={onClose} aria-label="Close documents" className="h-7 w-7 rounded-full flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
          <X className="w-4 h-4" />
        </button>
      </div>
      {!windowOpen && cap?.documentTemplates && <p className="text-[11px] text-foreground-muted">The 24-hour window is closed: documents go out as approved templates.</p>}
      {windowNote && <p role="alert" className="rounded-lg bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">{WINDOW_CLOSED}</p>}
      {error && <p className="text-xs text-red-500">{error}</p>}
      {!ctx && !error && (
        <p className="text-xs text-foreground-muted flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…
        </p>
      )}
      {ctx && !quotes.length && !orders.length && !extra.length && <p className="text-xs text-foreground-muted">This customer has no quotations or orders yet.</p>}
      {quotes.length > 0 && (
        <>
          <Head>Quotations</Head>
          <ul>
            {quotes.map(q => (
              <Row key={q.id} label={`Quotation ${q.number}`} sub={`${inr(q.total)} · ${q.status}`} busy={busy === `q:${q.id}`} done={!!done[`q:${q.id}`]} onSend={() => send(`q:${q.id}`, { kind: 'document', doc: 'quotation', id: q.id })} />
            ))}
          </ul>
        </>
      )}
      {invoices.length > 0 && (
        <>
          <Head>Invoices</Head>
          <ul>
            {invoices.map(o => (
              <Row key={o.id} label={`Invoice ${o.invoiceNumber}`} sub={`Order #${o.number} · ${inr(o.total)}`} busy={busy === `i:${o.id}`} done={!!done[`i:${o.id}`]} onSend={() => send(`i:${o.id}`, { kind: 'document', doc: 'invoice', id: o.id })} />
            ))}
          </ul>
        </>
      )}
      {orders.length > 0 && (
        <>
          <Head>Orders</Head>
          <ul>
            {orders.map(o => (
              <li key={o.id} className="border-b border-border-default last:border-0">
                <ul>
                  <Row label={`Order confirmation #${o.number}`} sub={`${inr(o.total)} · ${o.status}`} busy={busy === `o:${o.id}`} done={!!done[`o:${o.id}`]} onSend={() => send(`o:${o.id}`, { kind: 'document', doc: 'order', id: o.id })} />
                  <Row label={`Order status #${o.number}`} sub={o.items ?? undefined} busy={busy === `s:${o.id}`} done={!!done[`s:${o.id}`]} onSend={() => send(`s:${o.id}`, { kind: 'order_status', orderId: o.id })} />
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
      {unpaid.length > 0 && (cap?.paymentLink || cap?.upiQr) && (
        <>
          <Head>Payment</Head>
          <ul>
            {unpaid.map(o => (
              <li key={o.id}>
                <ul>
                  {cap?.paymentLink && <Row label={`Payment link #${o.number}`} sub={`${inr(o.due)} due`} busy={busy === `p:${o.id}`} done={!!done[`p:${o.id}`]} onSend={() => send(`p:${o.id}`, { kind: 'payment_link', orderId: o.id })} />}
                  {cap?.upiQr && <Row label={`UPI QR #${o.number}`} sub={`${inr(o.due)} due`} busy={busy === `u:${o.id}`} done={!!done[`u:${o.id}`]} onSend={() => send(`u:${o.id}`, { kind: 'upi_qr', orderId: o.id })} />}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
      {extra.map(e => (
        <div key={e.kind}>
          <Head>{e.title}</Head>
          {e.kind === 'purchase_order' && docs.supplier && <p className="text-[11px] text-foreground-muted truncate">To {docs.supplier}</p>}
          <ul>
            {e.items.map(i => (
              <Row key={i.id} label={i.label} sub={i.sub ?? undefined} busy={busy === `${e.kind}:${i.id}`} done={!!done[`${e.kind}:${i.id}`]} action={e.action} onSend={() => sendDoc(`${e.kind}:${i.id}`, e.kind, i.id)} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
