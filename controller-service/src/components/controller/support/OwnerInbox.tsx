'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Mail, MessageCircle, MessagesSquare, Search } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import { InfiniteFooter, type InfiniteControl } from '@/components/admin/kit/infinite'
import type { Tone } from '@/components/admin/kit/tones'
import { ago } from '@/components/chat/format'
import {
  CHANNEL_LABEL,
  STATUS_LABEL,
  SUPPORT_VIEWS,
  VIEW_LABEL,
  type ConversationListResponse,
  type OwnerConversation as Conversation,
  type SupportChannel,
  type SupportCounts,
  type SupportStatus,
  type SupportView,
} from '@controller/lib/owner-support/types'
import OwnerConversation from './OwnerConversation'

export const CHANNEL_ICON = { whatsapp: MessageCircle, email: Mail, chat: MessagesSquare } as const
const STATUS_TONE: Record<SupportStatus, Tone> = { open: 'green', pending: 'amber', resolved: 'muted' }
const CHANNELS: Array<SupportChannel | ''> = ['', 'whatsapp', 'email', 'chat']
const POLL_MS = 20_000

function preview(c: Conversation, me: string | null) {
  const m = c.lastMessage
  if (!m) return 'No messages yet'
  const who = m.kind === 'note' ? 'Note: ' : m.sender === 'admin' ? (c.assigneeId && c.assigneeId === me ? 'You: ' : 'Team: ') : ''
  return `${who}${m.text}`
}

/** The owner inbox: conversations on the left, the open one beside it. */
export default function OwnerInbox({ me, meName, initialId }: { me: string | null; meName: string | null; initialId?: string | null }) {
  const [view, setView] = useState<SupportView>('open')
  const [channel, setChannel] = useState<SupportChannel | ''>('')
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const [rows, setRows] = useState<Conversation[]>([])
  const [counts, setCounts] = useState<SupportCounts>({})
  const [next, setNext] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(initialId ?? null)
  const extra = useRef(false)

  useEffect(() => {
    const t = setTimeout(() => setDq(q.trim()), q ? 300 : 0)
    return () => clearTimeout(t)
  }, [q])

  const url = useCallback(
    (cursor?: string | null) => {
      const sp = new URLSearchParams({ view })
      if (channel) sp.set('channel', channel)
      if (dq) sp.set('q', dq)
      if (cursor) sp.set('cursor', cursor)
      return `/api/admin/ecom/support/conversations?${sp}`
    },
    [view, channel, dq]
  )

  const loadFirst = useCallback(
    async (quiet = false) => {
      const r = await fetch(url()).catch(() => null)
      if (!r?.ok) {
        if (!quiet) setError('Could not load conversations.')
        setLoading(false)
        return
      }
      const d = (await r.json()) as ConversationListResponse
      setError(null)
      setCounts(d.counts ?? {})
      setRows(prev => {
        if (!quiet || !extra.current) {
          extra.current = false
          setNext(d.nextCursor)
          return d.conversations
        }
        const ids = new Set(d.conversations.map(c => c.id))
        return [...d.conversations, ...prev.filter(c => !ids.has(c.id))]
      })
      setLoading(false)
    },
    [url]
  )

  useEffect(() => {
    setLoading(true)
    extra.current = false
    void loadFirst()
  }, [loadFirst])

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== 'hidden') void loadFirst(true)
    }, POLL_MS)
    return () => clearInterval(t)
  }, [loadFirst])

  const landed = useRef(false)
  useEffect(() => {
    if (landed.current || loading) return
    landed.current = true
    if (!initialId && view === 'open' && (counts.unassigned ?? 0) > 0) setView('unassigned')
  }, [loading, counts, initialId, view])

  const loadMore = useCallback(async () => {
    if (!next || loadingMore) return
    setLoadingMore(true)
    const r = await fetch(url(next)).catch(() => null)
    if (r?.ok) {
      const d = (await r.json()) as ConversationListResponse
      extra.current = true
      setRows(prev => {
        const ids = new Set(prev.map(c => c.id))
        return [...prev, ...d.conversations.filter(c => !ids.has(c.id))]
      })
      setNext(d.nextCursor)
    } else setError('Could not load more conversations.')
    setLoadingMore(false)
  }, [next, loadingMore, url])

  const pick = (id: string | null) => {
    setSelected(id)
    if (id) setRows(prev => prev.map(c => (c.id === id ? { ...c, unread: 0 } : c)))
    const u = new URL(window.location.href)
    if (id) u.searchParams.set('c', id)
    else u.searchParams.delete('c')
    window.history.replaceState(null, '', u)
  }

  const onChange = useCallback((c: Conversation) => {
    // The open conversation is being read: it never shows unread.
    setRows(prev => prev.map(x => (x.id === c.id ? { ...x, ...c, unread: 0 } : x)))
  }, [])
  const onClose = useCallback(() => pick(null), [])

  const control: InfiniteControl = { hasMore: !!next, loadingMore, error: rows.length ? error : null, loadMore, retry: loadMore, auto: true }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(300px,360px)_1fr] gap-0 rounded-xl border border-border-default bg-surface-elevated overflow-hidden h-[calc(100dvh-15rem)] min-h-[520px]">
      <aside className={`min-h-0 flex-col border-r border-border-default ${selected ? 'hidden lg:flex' : 'flex'}`}>
        <div className="p-3 space-y-2 border-b border-border-default">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" />
            <input
              value={q}
              onChange={e => setQ(e.target.value)}
              aria-label="Search conversations"
              placeholder="Search owner, store, phone, email"
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-border-default bg-surface text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500/40"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {/* "Mine" needs a controller user id; none exist until the controller identity branch merges. */}
            {SUPPORT_VIEWS.filter(v => v !== 'mine' || me).map(v => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => setView(v)}
                className={`shrink-0 h-7 px-2.5 rounded-full text-xs font-medium inline-flex items-center gap-1 ${view === v ? 'bg-accent-500 text-white' : 'bg-surface-secondary text-foreground-secondary hover:text-foreground'}`}
              >
                {VIEW_LABEL[v]}
                {(counts[v] ?? 0) > 0 && <span className="rounded-full px-1.5 text-[10px] font-bold bg-surface text-foreground-muted">{counts[v]}</span>}
              </button>
            ))}
          </div>
          <div className="flex gap-1">
            {CHANNELS.map(c => (
              <button
                key={c || 'all'}
                type="button"
                aria-pressed={channel === c}
                onClick={() => setChannel(c)}
                className={`h-6 px-2 rounded-md text-[11px] ${channel === c ? 'bg-foreground text-surface' : 'text-foreground-muted hover:bg-surface-secondary'}`}
              >
                {c ? CHANNEL_LABEL[c] : 'All channels'}
              </button>
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading && <p className="p-8 text-center text-xs text-foreground-muted">Loading...</p>}
          {!loading && error && rows.length === 0 && (
            <p role="alert" className="p-8 text-center text-xs text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
          {!loading && !error && rows.length === 0 && (
            <p className="p-8 text-center text-xs text-foreground-muted">
              <MessagesSquare className="w-6 h-6 mx-auto mb-2 opacity-50" />
              Nothing here right now.
            </p>
          )}
          <ul className="divide-y divide-border-default">
            {rows.map(c => {
              const Icon = CHANNEL_ICON[c.channel]
              const name = c.ownerName || c.contactName || c.contactPhone || c.contactEmail || 'Unknown contact'
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => pick(c.id)}
                    aria-current={selected === c.id}
                    className={`w-full text-left px-3 py-2.5 ${selected === c.id ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}
                  >
                    <span className="flex items-center gap-1.5">
                      <span className={`truncate text-sm ${c.unread ? 'font-bold' : 'font-medium'} text-foreground`}>{name}</span>
                      <Icon className="w-3 h-3 shrink-0 text-foreground-muted" aria-label={CHANNEL_LABEL[c.channel]} />
                      <span className="ml-auto shrink-0 text-[10px] text-foreground-muted">{ago(c.lastMessageAt ?? c.createdAt)}</span>
                    </span>
                    {c.tenantName && <span className="block truncate text-[11px] text-foreground-muted">{c.tenantName}</span>}
                    <span className="flex items-center gap-1.5 mt-0.5">
                      <span className={`truncate text-xs ${c.unread ? 'text-foreground' : 'text-foreground-muted'}`}>{preview(c, me)}</span>
                      {c.unread > 0 && (
                        <span aria-label={`${c.unread} unread`} className="ml-auto shrink-0 rounded-full bg-accent-500 text-white text-[10px] font-bold min-w-[18px] h-[18px] px-1 flex items-center justify-center">
                          {c.unread}
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-1.5 mt-1">
                      <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
                      <span className="text-[10px] text-foreground-muted">{c.assigneeId ? (c.assigneeId === me ? 'You' : c.assigneeName ?? 'Teammate') : 'Unassigned'}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          <InfiniteFooter shown={rows.length} control={control} noun="conversations" />
        </div>
      </aside>
      <section className={`min-h-0 ${selected ? 'flex' : 'hidden lg:flex'} flex-col`}>
        {selected ? (
          <OwnerConversation key={selected} conversationId={selected} me={me} meName={meName} onChange={onChange} onClose={onClose} />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center text-sm text-foreground-muted gap-2 p-6">
            <MessagesSquare className="w-8 h-8 opacity-40" />
            Pick a conversation to read it and reply.
          </div>
        )}
      </section>
    </div>
  )
}
