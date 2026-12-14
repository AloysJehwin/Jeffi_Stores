'use client'

import { useState } from 'react'
import { Send } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import { softField } from './shared'

export interface EmailFormProps {
  apiBase: string
  /** Attach a digest of this channel's latest messages. */
  channelId?: string
  /** Prefilled fields, e.g. a meeting's guests and details. */
  initial?: { to?: string; subject?: string; body?: string }
  onDone?: () => void
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Sends through the member's own Gmail, to addresses they type here.
export default function EmailForm({ apiBase, channelId, initial, onDone }: EmailFormProps) {
  const toast = useActionToast()
  const [to, setTo] = useState(initial?.to ?? '')
  const [subject, setSubject] = useState(initial?.subject ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [busy, setBusy] = useState(false)
  const list = to.split(/[,\s;]+/).filter(Boolean)
  const bad = list.find(e => !EMAIL.test(e))

  const send = async () => {
    setBusy(true)
    const r = await api(`${apiBase}/email`, { method: 'POST', json: { to: list, subject, body, channelId } })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error ?? 'Could not send')
    toast.success('Email sent from your Gmail')
    onDone?.()
  }

  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); void send() }}>
      <input aria-label="To" className={softField} placeholder="To (comma separated emails)" value={to} onChange={e => setTo(e.target.value)} autoFocus />
      {bad && <p role="alert" className="text-xs text-red-600">{bad} is not a valid email address</p>}
      <input aria-label="Subject" className={softField} placeholder="Subject" value={subject} onChange={e => setSubject(e.target.value)} />
      <textarea aria-label="Note" className={`${softField} h-auto py-2`} rows={5} placeholder={channelId ? 'Note (the latest messages are included)' : 'Message'} value={body} onChange={e => setBody(e.target.value)} />
      <button type="submit" disabled={busy || !list.length || !!bad || !subject.trim()} className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary-500 text-sm font-semibold text-white hover:bg-primary-600 disabled:opacity-50">
        <Send className="h-4 w-4" aria-hidden /> Send email
      </button>
    </form>
  )
}
