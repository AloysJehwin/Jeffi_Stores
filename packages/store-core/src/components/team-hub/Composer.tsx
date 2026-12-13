'use client'

import { useMemo, useRef, useState } from 'react'
import { Paperclip, Send, X } from 'lucide-react'
import { api, btnGhost, btnPrimary, useActionToast } from '@/components/admin/kit'
import { fieldCls, type MemberLite } from './shared'

interface Attachment {
  url: string
  name: string
  type: string
  size: number
}

export interface ComposerProps {
  apiBase: string
  channelId: string
  members: MemberLite[]
  threadRootId?: string | null
  placeholder?: string
  onPosted?: (message: any) => void
}

/** The `@word` being typed at the caret, if any. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s)@([^\s@]*)$/.exec(text.slice(0, caret))
  return m ? { start: caret - m[2].length - 1, query: m[2].toLowerCase() } : null
}

// Enter sends, Shift+Enter breaks the line. While the @ list is open, arrows and Enter drive it.
export default function Composer({ apiBase, channelId, members, threadRootId, placeholder = 'Write a message. @ mentions a teammate.', onPosted }: ComposerProps) {
  const toast = useActionToast()
  const [text, setText] = useState('')
  const [files, setFiles] = useState<Attachment[]>([])
  const [busy, setBusy] = useState(false)
  const [caret, setCaret] = useState(0)
  const [hi, setHi] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const pick = useRef<HTMLInputElement>(null)

  const at = dismissed ? null : mentionAt(text, caret)
  const options = useMemo(() => (at ? members.filter(m => m.name.toLowerCase().includes(at.query)).slice(0, 6) : []), [at, members])
  const open = options.length > 0

  const insert = (m: MemberLite) => {
    if (!at) return
    const next = `${text.slice(0, at.start)}@${m.name} ${text.slice(caret)}`
    const pos = at.start + m.name.length + 2
    setText(next)
    setCaret(pos)
    setHi(0)
    requestAnimationFrame(() => {
      box.current?.focus()
      box.current?.setSelectionRange(pos, pos)
    })
  }

  const send = async () => {
    if (busy || (!text.trim() && !files.length)) return
    setBusy(true)
    const r = await api(`${apiBase}/channels/${channelId}/messages`, { method: 'POST', json: { body: text, threadRootId: threadRootId ?? null, attachments: files } })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error ?? 'Could not send')
    setText('')
    setFiles([])
    onPosted?.((r.data as any).message)
  }

  const upload = async (list: FileList | null) => {
    const f = list?.[0]
    if (!f) return
    const form = new FormData()
    form.append('file', f)
    setBusy(true)
    const res = await fetch(`${apiBase}/attachments`, { method: 'POST', body: form, credentials: 'include' })
    const data = await res.json().catch(() => ({}))
    setBusy(false)
    if (pick.current) pick.current.value = ''
    if (!res.ok) return toast.error(data.error ?? 'Upload failed')
    setFiles(x => [...x, data.attachment])
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setHi(i => (i + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        insert(options[hi] ?? options[0])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setDismissed(true)
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void send()
    }
  }

  return (
    <div className="relative space-y-2">
      {open && (
        <ul role="listbox" aria-label="Mention a teammate" className="absolute bottom-full left-0 z-10 mb-1 max-h-48 w-64 overflow-auto rounded-lg border border-border-default bg-surface shadow-lg">
          {options.map((m, i) => (
            <li key={m.adminId} role="option" aria-selected={i === hi}>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => insert(m)} className={`block w-full px-3 py-2 text-left text-sm ${i === hi ? 'bg-surface-secondary' : ''}`}>
                {m.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {files.map((f, i) => (
            <li key={f.url} className="flex items-center gap-1 rounded-lg border border-border-default px-2 py-1 text-xs">
              <span className="max-w-[12rem] truncate">{f.name}</span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(x => x.filter((_, j) => j !== i))}>
                <X className="h-3 w-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2">
        <textarea
          ref={box}
          aria-label="Message"
          rows={1}
          value={text}
          placeholder={placeholder}
          disabled={busy}
          onChange={e => {
            setText(e.target.value)
            setCaret(e.target.selectionStart ?? e.target.value.length)
            setDismissed(false)
            setHi(0)
          }}
          onSelect={e => setCaret(e.currentTarget.selectionStart ?? 0)}
          onKeyDown={onKey}
          className={`${fieldCls} h-auto min-h-control max-h-40 resize-none`}
        />
        <input ref={pick} type="file" className="sr-only" tabIndex={-1} aria-label="Attach a file" accept="image/*,application/pdf,text/plain,text/csv" onChange={e => void upload(e.target.files)} />
        <button type="button" className={btnGhost} aria-label="Attach a file" disabled={busy} onClick={() => pick.current?.click()}>
          <Paperclip className="h-4 w-4" aria-hidden />
        </button>
        <button type="button" className={btnPrimary} aria-label="Send" disabled={busy || (!text.trim() && !files.length)} onClick={() => void send()}>
          <Send className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  )
}
