'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Mail, MessageSquare, Pencil, Trash2 } from 'lucide-react'
import { api, btnGhost, useActionToast } from '@/components/admin/kit'
import Composer from './Composer'
import EmailForm from './EmailForm'
import { clock, day, fieldCls, type MemberLite, type TeamBase } from './shared'
import { MessageRowsSkeleton } from './TeamHubSkeletons'

export interface ThreadMessage {
  id: string
  channelId: string
  authorId: string | null
  authorName: string
  body: string
  threadRootId: string | null
  attachments: { url: string; name: string; type: string; size: number }[]
  reactions: Record<string, string[]>
  editedAt: string | null
  deletedAt: string | null
  createdAt: string
  replyCount?: number
}

export interface MessageThreadProps extends TeamBase {
  channelId: string
  me: string
  members: MemberLite[]
  title?: string
}

// Emoji as escapes: the repo keeps literal emoji out of source.
const QUICK = ['\u{1F44D}', '\u2705', '\u2764\uFE0F', '\u{1F389}']

function mergeById(list: ThreadMessage[], add: ThreadMessage[]): ThreadMessage[] {
  const map = new Map(list.map(m => [m.id, m]))
  for (const m of add) map.set(m.id, m)
  return [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

export default function MessageThread({ apiBase, events, channelId, me, members, title }: MessageThreadProps) {
  const toast = useActionToast()
  const [messages, setMessages] = useState<ThreadMessage[]>([])
  const [more, setMore] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [openThread, setOpenThread] = useState<ThreadMessage | null>(null)
  const [replies, setReplies] = useState<ThreadMessage[]>([])
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [emailing, setEmailing] = useState(false)
  const last = useRef<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const base = `${apiBase}/channels/${channelId}`

  const markRead = useCallback(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    void api(`${base}/read`, { method: 'POST' })
  }, [base])

  const load = useCallback(async () => {
    try {
      const r = await api<{ messages: ThreadMessage[]; hasMore: boolean }>(`${base}/messages`)
      if (!r.ok) return toast.error(r.data.error ?? 'Could not load messages')
      setMessages(r.data.messages)
      setMore(r.data.hasMore)
      last.current = r.data.messages.at(-1)?.id ?? null
      markRead()
    } finally {
      setLoaded(true)
    }
  }, [base, markRead, toast])

  useEffect(() => {
    setOpenThread(null)
    setEmailing(false)
    setLoaded(false)
    setMessages([])
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId])

  // Catch up after a dropped stream: everything after the newest message we hold.
  const catchUp = useCallback(async () => {
    if (!last.current) return load()
    const r = await api<{ messages: ThreadMessage[] }>(`${base}/messages?after=${last.current}`)
    if (!r.ok || !r.data.messages.length) return
    setMessages(m => mergeById(m, r.data.messages))
    last.current = r.data.messages.at(-1)!.id
    markRead()
  }, [base, load, markRead])

  useEffect(
    () =>
      events(
        f => {
          if (f.channelId !== channelId) return
          if (f.type === 'message') {
            const m = f.message as ThreadMessage
            if (m.threadRootId) {
              setMessages(list => list.map(x => (x.id === m.threadRootId ? { ...x, replyCount: (x.replyCount ?? 0) + 1 } : x)))
              if (openThread?.id === m.threadRootId) setReplies(r => mergeById(r, [m]))
            } else {
              setMessages(list => mergeById(list, [m]))
              last.current = m.id
              markRead()
            }
          } else if (f.type === 'message_edited') {
            const m = f.message as ThreadMessage
            setMessages(list => list.map(x => (x.id === m.id ? { ...x, ...m } : x)))
            setReplies(list => list.map(x => (x.id === m.id ? { ...x, ...m } : x)))
          } else if (f.type === 'message_deleted') {
            const patch = (x: ThreadMessage) => (x.id === f.messageId ? { ...x, body: '', attachments: [], deletedAt: new Date().toISOString() } : x)
            setMessages(list => list.map(patch))
            setReplies(list => list.map(patch))
          } else if (f.type === 'reaction') {
            const patch = (x: ThreadMessage) => (x.id === f.messageId ? { ...x, reactions: f.reactions } : x)
            setMessages(list => list.map(patch))
            setReplies(list => list.map(patch))
          }
        },
        s => s === 'open' && void catchUp()
      ),
    [events, channelId, openThread, catchUp, markRead]
  )

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' })
  }, [messages.length])

  const older = async () => {
    const r = await api<{ messages: ThreadMessage[]; hasMore: boolean }>(`${base}/messages?before=${messages[0].id}`)
    if (!r.ok) return toast.error(r.data.error ?? 'Could not load messages')
    setMessages(m => mergeById(r.data.messages, m))
    setMore(r.data.hasMore)
  }

  const react = async (id: string, emoji: string) => {
    const r = await api(`${apiBase}/messages/${id}/reactions`, { method: 'POST', json: { emoji } })
    if (!r.ok) toast.error(r.data.error ?? 'Could not react')
  }
  const saveEdit = async (id: string) => {
    const r = await api(`${apiBase}/messages/${id}`, { method: 'PATCH', json: { body: draft } })
    if (!r.ok) return toast.error(r.data.error ?? 'Could not save')
    setEditing(null)
  }
  const remove = async (id: string) => {
    const r = await api(`${apiBase}/messages/${id}`, { method: 'DELETE' })
    if (!r.ok) toast.error(r.data.error ?? 'Could not delete')
  }
  const showThread = async (m: ThreadMessage) => {
    setOpenThread(m)
    const r = await api<{ messages: ThreadMessage[] }>(`${base}/messages?thread=${m.id}`)
    if (r.ok) setReplies(r.data.messages.filter(x => x.id !== m.id))
  }

  const row = (m: ThreadMessage, inThread = false) => {
    const mine = m.authorId === me
    return (
      <li key={m.id} className="group rounded-lg px-2 py-1.5 hover:bg-surface-secondary/60">
        <div className="flex items-baseline gap-2 text-xs text-foreground-muted">
          <span className="text-sm font-medium text-foreground">{m.authorName}</span>
          <time dateTime={m.createdAt}>{day(m.createdAt)} {clock(m.createdAt)}</time>
          {m.editedAt && !m.deletedAt && <span>edited</span>}
        </div>
        {m.deletedAt ? (
          <p className="text-sm italic text-foreground-muted">This message was deleted</p>
        ) : editing === m.id ? (
          <div className="mt-1 flex gap-2">
            <input aria-label="Edit message" className={fieldCls} value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void saveEdit(m.id); if (e.key === 'Escape') setEditing(null) }} />
            <button type="button" className={btnGhost} onClick={() => void saveEdit(m.id)}>Save</button>
            <button type="button" className={btnGhost} onClick={() => setEditing(null)}>Cancel</button>
          </div>
        ) : (
          <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
        )}
        {m.attachments.length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-2">
            {m.attachments.map(a => (
              <li key={a.url}>
                <a href={a.url} target="_blank" rel="noopener noreferrer" className="rounded border border-border-default px-2 py-0.5 text-xs underline">{a.name}</a>
              </li>
            ))}
          </ul>
        )}
        {!m.deletedAt && (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {Object.entries(m.reactions).map(([emoji, who]) => (
              <button key={emoji} type="button" aria-pressed={who.includes(me)} aria-label={`${emoji} ${who.length}`} onClick={() => void react(m.id, emoji)} className={`rounded-full border px-2 text-xs ${who.includes(me) ? 'border-accent-500 bg-accent-500/10' : 'border-border-default'}`}>
                {emoji} {who.length}
              </button>
            ))}
            <span className="flex gap-1 opacity-0 focus-within:opacity-100 group-hover:opacity-100">
              {QUICK.map(e => (
                <button key={e} type="button" aria-label={`React ${e}`} className="rounded px-1 text-xs hover:bg-surface-secondary" onClick={() => void react(m.id, e)}>{e}</button>
              ))}
              {!inThread && (
                <button type="button" aria-label="Reply in thread" className="rounded px-1 hover:bg-surface-secondary" onClick={() => void showThread(m)}>
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
              {mine && (
                <>
                  <button type="button" aria-label="Edit message" className="rounded px-1 hover:bg-surface-secondary" onClick={() => { setEditing(m.id); setDraft(m.body) }}>
                    <Pencil className="h-3.5 w-3.5" aria-hidden />
                  </button>
                  <button type="button" aria-label="Delete message" className="rounded px-1 hover:bg-surface-secondary" onClick={() => void remove(m.id)}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </>
              )}
            </span>
            {!inThread && (m.replyCount ?? 0) > 0 && (
              <button type="button" className="text-xs text-accent-600 underline" onClick={() => void showThread(m)}>
                {m.replyCount} {m.replyCount === 1 ? 'reply' : 'replies'}
              </button>
            )}
          </div>
        )}
      </li>
    )
  }

  return (
    <section aria-label={title ?? 'Conversation'} className="flex h-full min-h-[24rem] flex-col gap-2">
      <header className="flex items-center justify-between gap-2">
        <h3 className="truncate text-sm font-semibold">{title ?? 'Conversation'}</h3>
        <button type="button" className={btnGhost} aria-expanded={emailing} onClick={() => setEmailing(v => !v)}>
          <Mail className="h-4 w-4" aria-hidden /> Email this
        </button>
      </header>
      {emailing && <EmailForm apiBase={apiBase} channelId={channelId} onDone={() => setEmailing(false)} />}
      <div role="log" aria-live="polite" className="min-h-0 flex-1 overflow-auto rounded-lg border border-border-default p-2">
        {more && (
          <button type="button" className={`${btnGhost} mb-2 w-full`} onClick={() => void older()}>Load earlier messages</button>
        )}
        {!loaded && <MessageRowsSkeleton />}
        <ul className="space-y-0.5">{messages.map(m => row(m))}</ul>
        {loaded && !messages.length && <p className="p-4 text-center text-sm text-foreground-muted">No messages yet. Say hello.</p>}
        <div ref={end} />
      </div>
      {openThread && (
        <div className="space-y-2 rounded-lg border border-border-default p-2">
          <div className="flex items-center justify-between text-xs text-foreground-muted">
            <span>Thread on {openThread.authorName}</span>
            <button type="button" className="underline" onClick={() => setOpenThread(null)}>Close thread</button>
          </div>
          <ul className="space-y-0.5">{replies.map(m => row(m, true))}</ul>
          <Composer apiBase={apiBase} channelId={channelId} members={members} threadRootId={openThread.id} placeholder="Reply in thread" onPosted={m => setReplies(r => mergeById(r, [m]))} />
        </div>
      )}
      <Composer apiBase={apiBase} channelId={channelId} members={members} onPosted={m => { setMessages(list => mergeById(list, [m])); last.current = m.id }} />
    </section>
  )
}
