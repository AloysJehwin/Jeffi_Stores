'use client'

import { useState } from 'react'
import { Loader2, MessageCircle } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useActionToast } from '@/components/admin/kit/toast'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { usePhoneConfirm } from '@/components/admin/kit/dialog'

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
  const india = useStoreIsIndia()
  const chatOk = useCanWrite('customers')
  const pageOk = useCanWrite(scope ?? 'customers')
  const [busy, setBusy] = useState(false)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [href, setHref] = useState<string | null>(null)
  const t = useTranslations('admin.customers')

  const send = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/admin/support/send-document', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc, id }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) {
        toast.error(d?.error || (r.status === 403 ? t('waApp.sendButton.noPermission') : t('waApp.sendButton.failed')))
        return
      }
      setSessionId(d.sessionId ?? null)
      setHref(typeof d.href === 'string' ? d.href : d.sessionId ? `/admin/support?s=${d.sessionId}` : null)
      toast.success(t('waApp.sendButton.sent'))
    } catch {
      toast.error(t('waApp.sendButton.network'))
    } finally {
      setBusy(false)
    }
  }

  const label = sessionId ? t('waApp.sendButton.again') : t('waApp.sendButton.send')
  const confirm = usePhoneConfirm({ title: sessionId ? t('waApp.sendButton.againConfirm') : t('waApp.sendButton.sendConfirm'), message: t('waApp.sendButton.confirmBody'), confirmLabel: t('waApp.sendButton.confirm'), run: send })
  // WhatsApp reaches Indian numbers only: a store abroad writes by email.
  if (!india || !chatOk || !pageOk) return null

  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={confirm.trigger} disabled={busy} aria-label={label} title={t('waApp.sendButton.title')} className={`${className} whitespace-nowrap disabled:opacity-50 ${phoneIcon}`}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4 max-md:text-green-600" />}
        {label}
      </button>
      {sessionId && href && (
        <a href={ap(href)} className="text-xs font-medium text-accent-600 dark:text-accent-400 hover:underline whitespace-nowrap max-md:py-3">
          {t('waApp.sendButton.openChat')}
        </a>
      )}
      {confirm.dialog}
    </span>
  )
}
