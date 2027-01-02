'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, RefreshCw, X } from 'lucide-react'
import { btnPrimary } from '@/components/admin/kit/core'
import { TextArea } from '@/components/admin/kit/form'
import type { ChatMessage, ExecuteResponse } from '@controller/lib/outreach/workflows/items/api-types'
import { IT } from './text'

type Role = 'user' | 'bot' | 'error'
interface Bubble { id: number; role: Role; text: string }

const REPLY_KEYS = ['output', 'text', 'answer', 'message']

/** What the last node produced, as chat text: the first of output/text/answer/message, else the item's JSON. */
export function chatReply(res: ExecuteResponse): { role: 'bot' | 'error'; text: string } {
  if (res.status === 'failed') return { role: 'error', text: res.error?.message ?? IT.ranFailed }
  if (res.status === 'waiting') return { role: 'bot', text: IT.chatWaiting }
  const json = res.lastNodeId ? res.runData[res.lastNodeId]?.at(-1)?.output?.[0]?.[0]?.json : undefined
  if (json === undefined || json === null) return { role: 'bot', text: IT.chatNoReply }
  const hit = REPLY_KEYS.map(k => (json as Record<string, unknown>)[k]).find(v => typeof v === 'string')
  return { role: 'bot', text: typeof hit === 'string' ? hit : JSON.stringify(json) }
}

// Same look as IconButton; plain buttons so they carry data-testid.
const iconBtn = 'inline-flex items-center justify-center rounded-lg p-1.5 text-foreground-secondary transition-colors hover:bg-surface-secondary hover:text-foreground'

const bubbleCls: Record<Role, string> = {
  user: 'self-end bg-accent-500 text-white',
  bot: 'self-start border border-border-default bg-surface-secondary text-foreground',
  error: 'self-start border border-red-500 bg-surface-elevated text-red-600 dark:text-red-400',
}

export default function ChatPanel({ onSend, running, onClose }: { onSend: (chat: ChatMessage) => Promise<ExecuteResponse | null>; running: boolean; onClose: () => void }) {
  const [sessionId, setSessionId] = useState(() => crypto.randomUUID())
  const [messages, setMessages] = useState<Bubble[]>([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const nextId = useRef(0)
  const end = useRef<HTMLDivElement>(null)
  const busy = running || sending

  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [messages, sending])

  const push = (role: Role, body: string) => setMessages(m => [...m, { id: nextId.current++, role, text: body }])

  const send = async () => {
    const chatInput = text.trim()
    if (!chatInput || busy) return
    setText('')
    push('user', chatInput)
    setSending(true)
    try {
      const res = await onSend({ sessionId, chatInput })
      if (res) {
        const r = chatReply(res)
        push(r.role, r.text)
      }
    } finally {
      setSending(false)
    }
  }

  const newSession = () => {
    setMessages([])
    setSessionId(crypto.randomUUID())
  }

  return (
    <section data-testid="chat-panel" aria-label={IT.chat} className="flex h-full flex-col overflow-hidden rounded-xl border border-border-default bg-surface-elevated shadow-lg">
      <header className="flex items-center gap-2 border-b border-border-default px-3 py-1.5">
        <h3 className="text-sm font-medium text-foreground">{IT.chat}</h3>
        <span className="min-w-0 flex-1 truncate text-xs text-foreground-muted" title={sessionId}>{sessionId.slice(0, 8)}</span>
        <button type="button" data-testid="chat-new-session" aria-label={IT.chatNewSession} title={IT.chatNewSession} className={iconBtn} onClick={newSession}><RefreshCw size={16} aria-hidden /></button>
        <button type="button" data-testid="chat-close" aria-label={IT.chatClose} title={IT.chatClose} className={iconBtn} onClick={onClose}><X size={16} aria-hidden /></button>
      </header>
      <div data-chat-log="" className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-2" aria-live="polite">
        {!messages.length && !sending && <p className="m-auto text-center text-xs text-foreground-muted">{IT.chatEmpty}</p>}
        {messages.map(m => (
          <div key={m.id} data-testid="chat-message" data-role={m.role} className={`max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-1.5 text-sm ${bubbleCls[m.role]}`}>{m.text}</div>
        ))}
        {busy && (
          <div className="flex items-center gap-1.5 self-start rounded-lg border border-border-default bg-surface-secondary px-3 py-1.5 text-xs text-foreground-muted" role="status">
            <Loader2 size={12} className="animate-spin" aria-hidden /> {IT.chatTyping}
          </div>
        )}
        <div ref={end} />
      </div>
      <div className="flex items-end gap-2 border-t border-border-default p-2">
        <TextArea
          data-testid="chat-input"
          aria-label={IT.chatPlaceholder}
          placeholder={IT.chatPlaceholder}
          rows={Math.min(4, Math.max(1, text.split('\n').length))}
          value={text}
          disabled={busy}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
          className="min-w-0 flex-1 resize-none"
        />
        <button type="button" data-testid="chat-send" className={btnPrimary} disabled={busy || !text.trim()} onClick={() => void send()}>{IT.chatSend}</button>
      </div>
    </section>
  )
}
