'use client'

import { useState } from 'react'
import { Loader2, MessageCircle } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit/toast'

interface Props {
  doc: 'invoice' | 'quotation' | 'order'
  id: string
  /** The page's own write scope too (e.g. 'quotations'); customers write is always required. */
  scope?: string
  className?: string
}

const DEFAULT_CLS = 'control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary'

/** Header action on an invoice, quotation or order: sends its PDF to the customer on WhatsApp, then links to the chat. */
export default function SendOnWhatsAppButton({ doc, id, scope, className = DEFAULT_CLS }: Props) {
  const toast = useActionToast()
  const chatOk = useCanWrite('customers')
  const pageOk = useCanWrite(scope ?? 'customers')
  const [busy, setBusy] = useState(false)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [href, setHref] = useState<string | null>(null)
  if (!chatOk || !pageOk) return null

  const send = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/admin/support/send-document', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc, id }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) {
        toast.error(d?.error || (r.status === 403 ? 'You do not have permission to message customers' : 'Could not send on WhatsApp'))
        return
      }
      setSessionId(d.sessionId ?? null)
      setHref(typeof d.href === 'string' ? d.href : d.sessionId ? `/admin/support?s=${d.sessionId}` : null)
      toast.success('Sent on WhatsApp')
    } catch {
      toast.error('Network problem, try again')
    } finally {
      setBusy(false)
    }
  }

  return (
    <span className="inline-flex w-full sm:w-auto items-center gap-2">
      <button type="button" onClick={send} disabled={busy} title="Send this document to the customer on WhatsApp" className={`${className} whitespace-nowrap disabled:opacity-50`}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
        {sessionId ? 'Send again' : 'Send on WhatsApp'}
      </button>
      {sessionId && href && (
        <a href={ap(href)} className="text-xs font-medium text-accent-600 dark:text-accent-400 hover:underline whitespace-nowrap">
          Open chat
        </a>
      )}
    </span>
  )
}
