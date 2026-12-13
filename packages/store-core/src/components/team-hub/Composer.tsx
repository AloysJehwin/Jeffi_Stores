'use client'

import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FileText, Loader2, Paperclip, SendHorizontal, X } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import { MemberAvatar } from './TeamAvatar'
import type { MemberLite } from './shared'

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

const round = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full'

// Enter sends, Shift+Enter breaks the line. While the @ list is open, arrows and Enter drive it. Pasted files attach.
export default function Composer({ apiBase, channelId, members, threadRootId, placeholder = 'Message, or @ to mention', onPosted }: ComposerProps) {
  const toast = useActionToast()
  const [text, setText] = useState('')
  const [files, setFiles] = useState<Attachment[]>([])
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [caret, setCaret] = useState(0)
  const [hi, setHi] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const pick = useRef<HTMLInputElement>(null)

  const at = dismissed ? null : mentionAt(text, caret)
  const options = useMemo(() => (at ? members.filter(m => m.name.toLowerCase().includes(at.query)).slice(0, 6) : []), [at, members])
  const open = options.length > 0
  const canSend = !busy && !uploading && (!!text.trim() || files.length > 0)

  // Grow with the text up to the cap.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    // Empty: one row (Chrome counts a wrapped placeholder in scrollHeight).
    if (!text) {
      el.style.height = ''
      return
    }
    el.style.height = 'auto'
    if (el.scrollHeight) el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [text])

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
    if (!canSend) return
    setBusy(true)
    const r = await api(`${apiBase}/channels/${channelId}/messages`, { method: 'POST', json: { body: text, threadRootId: threadRootId ?? null, attachments: files } })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error ?? 'Could not send')
    setText('')
    setFiles([])
    onPosted?.((r.data as any).message)
    requestAnimationFrame(() => box.current?.focus())
  }

  const upload = async (list: FileList | File[] | null) => {
    const f = list?.[0]
    if (!f) return
    const form = new FormData()
    form.append('file', f)
    setUploading(true)
    const res = await fetch(`${apiBase}/attachments`, { method: 'POST', body: form, credentials: 'include' })
    const data = await res.json().catch(() => ({}))
    setUploading(false)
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
    <div className="relative shrink-0 border-t border-border-default bg-surface px-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-3">
      {open && (
        <ul role="listbox" aria-label="Mention a teammate" className="absolute bottom-full left-3 z-20 mb-1 max-h-56 w-64 overflow-auto rounded-xl border border-border-default bg-surface-elevated py-1 shadow-xl">
          {options.map((m, i) => (
            <li key={m.adminId} role="option" aria-selected={i === hi}>
              <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => insert(m)} className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm ${i === hi ? 'bg-surface-secondary' : ''}`}>
                <MemberAvatar name={m.name} id={m.adminId} online={m.online} size="xs" />
                <span className="truncate text-foreground">{m.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {files.length > 0 && (
        <ul className="mb-2 flex gap-2 overflow-x-auto pb-1" aria-label="Attachments">
          {files.map((f, i) => (
            <li key={f.url} className="flex shrink-0 items-center gap-1.5 rounded-lg border border-border-default bg-surface-secondary py-1 pl-2 pr-1 text-xs">
              <FileText className="h-3.5 w-3.5 shrink-0 text-violet-500" aria-hidden />
              <span className="max-w-[12rem] truncate text-foreground">{f.name}</span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(x => x.filter((_, j) => j !== i))} className="flex h-5 w-5 items-center justify-center rounded-full text-foreground-muted hover:bg-surface">
                <X className="h-3 w-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-1.5">
        <input ref={pick} type="file" className="sr-only" tabIndex={-1} aria-label="Attach a file" accept="image/*,application/pdf,text/plain,text/csv" onChange={e => void upload(e.target.files)} />
        <button type="button" aria-label="Attach a file" title="Attach a file" disabled={busy || uploading} onClick={() => pick.current?.click()} className={`${round} text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40`}>
          {uploading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Paperclip className="h-5 w-5" aria-hidden />}
        </button>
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
          onPaste={e => {
            if (!e.clipboardData?.files?.length) return
            e.preventDefault()
            void upload(e.clipboardData.files)
          }}
          className="max-h-40 min-h-10 min-w-0 flex-1 resize-none rounded-2xl bg-surface-secondary px-3.5 py-2.5 text-sm leading-5 text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400 disabled:opacity-60"
        />
        <button type="button" aria-label="Send" title="Send" disabled={!canSend} onClick={() => void send()} className={`${round} bg-primary-500 text-white hover:bg-primary-600 disabled:bg-surface-secondary disabled:text-foreground-muted`}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <SendHorizontal className="h-5 w-5" aria-hidden />}
        </button>
      </div>
    </div>
  )
}
