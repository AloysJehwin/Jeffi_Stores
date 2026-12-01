'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Send } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import { inr } from '@/components/admin/support/ops-api'
import { Btn, Pill, Section } from '@/components/admin/support/ops-ui'
import type { ChatDues } from '@/lib/whatsapp/customer-money'
import { chatPath, isWindowClosed, WINDOW_CLOSED, wa } from '../../thread/api'
import { istDate } from './api'

/** Unpaid orders (age, due), the total, the credit limit and used; "Send statement" posts one message with a payment link per order. */
export default function CustomerDues({ chatId, windowOpen }: { chatId: string; windowOpen: boolean }) {
  const toast = useActionToast()
  const canOrders = useHasScope('orders:read')
  const canMoney = useHasScope('financial:read')
  const allowed = canOrders && canMoney
  const canSend = useCanWrite('whatsapp')
  const [dues, setDues] = useState<ChatDues | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await wa.api<ChatDues>(chatPath(chatId, 'statement'))
    if (r.ok) setDues(r.data)
  }, [chatId])
  useEffect(() => {
    if (allowed) void load()
  }, [allowed, load])

  if (!allowed) return null

  const send = async () => {
    setBusy(true)
    setNote(null)
    const r = await wa.api(chatPath(chatId, 'statement'), 'POST')
    setBusy(false)
    if (r.ok) toast.success('Statement sent')
    else if (isWindowClosed(r)) setNote(WINDOW_CLOSED)
    else toast.error(r.error ?? 'Could not send the statement')
  }
  const closed = !windowOpen

  return (
    <Section title="Dues & credit" count={dues?.orders.length} defaultOpen={false}>
      {!dues ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-foreground-muted" />
      ) : (
        <>
          {dues.orders.length === 0 ? (
            <p className="text-xs text-foreground-muted">Nothing due.</p>
          ) : (
            <div className="space-y-1">
              {dues.orders.map(o => (
                <div key={o.id} className="flex items-center gap-1.5 text-xs">
                  <span className="min-w-0 flex-1 text-foreground-secondary">
                    #{o.number} <span className="text-foreground-muted">· {istDate(o.date)} · {o.ageDays}d</span>
                  </span>
                  {o.overdue && <Pill tone="red">Overdue</Pill>}
                  <span className="shrink-0 whitespace-nowrap font-medium text-foreground-primary">{inr(o.due)}</span>
                </div>
              ))}
              <div className="flex items-center justify-between border-t border-border-default pt-1 text-xs font-semibold">
                <span>Total due</span>
                <span>{inr(dues.totalDue)}</span>
              </div>
            </div>
          )}
          {dues.credit && (
            <p className="text-xs text-foreground-secondary">
              Credit limit {inr(dues.credit.limit)} · used {inr(dues.credit.used)} · available {inr(dues.credit.available)}{' '}
              {dues.credit.overLimit && <Pill tone="red">Over limit</Pill>}
            </p>
          )}
          {canSend && dues.orders.length > 0 && (
            <>
              <Btn primary busy={busy} disabled={closed} onClick={() => void send()} title={closed ? WINDOW_CLOSED : 'Post the statement with payment links'}>
                <Send className="h-3 w-3" /> Send statement
              </Btn>
              {(closed || note) && <p role="alert" className="text-[11px] text-amber-600 dark:text-amber-400">{note ?? WINDOW_CLOSED}</p>}
              {!dues.paymentLinks && !closed && <p className="text-[11px] text-foreground-muted">Online payments are not set up, so the statement goes without links.</p>}
            </>
          )}
        </>
      )}
    </Section>
  )
}
