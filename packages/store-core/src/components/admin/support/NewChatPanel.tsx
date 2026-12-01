'use client'

import { useState } from 'react'
import { X } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { useOpsApi } from './ops-api'
import TemplatePicker from './TemplatePicker'

/** "98765 43210" or "+91 98765 43210" to +919876543210; null when it can't be a mobile number. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '')
  if (raw.trim().startsWith('+')) return digits.length >= 10 && digits.length <= 15 ? `+${digits}` : null
  const local = digits.replace(/^0+/, '')
  if (local.length === 10) return `+91${local}`
  if (local.length === 12 && local.startsWith('91')) return `+${local}`
  return null
}

/** Starts a WhatsApp chat with someone who hasn't written yet: number, name, an approved template. Inline, not a dialog. */
export default function NewChatPanel({ onCreated, onClose }: { onCreated: (sessionId: string) => void; onClose: () => void }) {
  const { api } = useOpsApi()
  const toast = useActionToast()
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const normalized = normalizePhone(phone)

  const send = async (slug: string, variables: Record<string, string>) => {
    if (!normalized) return false
    const r = await api('new-chat', 'POST', { phone: normalized, ...(name.trim() ? { name: name.trim() } : {}), slug, variables })
    if (r.ok && r.data.sessionId) {
      toast.success('Template sent')
      onCreated(r.data.sessionId)
      return true
    }
    toast.error(r.error ?? 'Could not start the chat')
    return false
  }

  return (
    <div className="border-b border-border-default bg-surface-secondary/50">
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <p className="flex-1 text-xs font-semibold text-foreground">New WhatsApp chat</p>
        <button type="button" onClick={onClose} aria-label="Close new chat" className="h-6 w-6 rounded-md flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 px-3 pt-2">
        <label className="block min-w-0">
          <span className="text-[11px] text-foreground-muted">Phone (+91 by default)</span>
          <input value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" placeholder="98765 43210" aria-label="Phone number" className="mt-0.5 w-full h-8 px-2.5 rounded-lg border border-border-default bg-surface text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400" />
        </label>
        <label className="block min-w-0">
          <span className="text-[11px] text-foreground-muted">Name (optional)</span>
          <input value={name} onChange={e => setName(e.target.value)} aria-label="Customer name" className="mt-0.5 w-full h-8 px-2.5 rounded-lg border border-border-default bg-surface text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400" />
        </label>
      </div>
      <TemplatePicker menu="down" onSend={send} customerName={name} blocked={phone && !normalized ? 'Enter a valid mobile number' : !phone ? 'Enter the customer’s number first' : null} className="border-t-0 bg-transparent" />
    </div>
  )
}
