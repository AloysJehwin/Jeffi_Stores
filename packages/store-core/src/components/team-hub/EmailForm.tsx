'use client'

import { useState } from 'react'
import { api, btnPrimary, useActionToast } from '@/components/admin/kit'
import { fieldCls } from './shared'

export interface EmailFormProps {
  apiBase: string
  /** Attach a digest of this channel's latest messages. */
  channelId?: string
  onDone?: () => void
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Sends through the member's own Gmail, to addresses they type here.
export default function EmailForm({ apiBase, channelId, onDone }: EmailFormProps) {
  const toast = useActionToast()
  const [to, setTo] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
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
    <form className="space-y-2 rounded-lg border border-border-default p-3" onSubmit={e => { e.preventDefault(); void send() }}>
      <input aria-label="To" className={fieldCls} placeholder="To (comma separated emails)" value={to} onChange={e => setTo(e.target.value)} />
      {bad && <p role="alert" className="text-xs text-red-600">{bad} is not a valid email address</p>}
      <input aria-label="Subject" className={fieldCls} placeholder="Subject" value={subject} onChange={e => setSubject(e.target.value)} />
      <textarea aria-label="Note" className={`${fieldCls} h-auto`} rows={3} placeholder={channelId ? 'Note (the latest messages are included)' : 'Message'} value={body} onChange={e => setBody(e.target.value)} />
      <button type="submit" className={btnPrimary} disabled={busy || !list.length || !!bad || !subject.trim()}>Send email</button>
    </form>
  )
}
