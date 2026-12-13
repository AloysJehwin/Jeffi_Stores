'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, CalendarPlus, Loader2, Mail, PanelRight } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import { dayLabel, sameDay } from '@/components/chat/format'
import Composer from './Composer'
import type { ChannelRow } from './hooks'
import MessageBubble, { mergeById, type ThreadMessage } from './MessageBubble'
import { ChannelAvatar } from './TeamAvatar'
import { iconBtn, seenLabel, type MemberLite, type TeamBase } from './shared'
import { MessageRowsSkeleton } from './TeamHubSkeletons'

export type { ThreadMessage } from './MessageBubble'
export type SidePanel = 'details' | 'email' | 'meeting'

export interface MessageThreadProps extends TeamBase {
  channelId: string
  /** The conversation's list row (name, kind, members); the title alone works too. */
  channel?: ChannelRow | null
  me: string
  members: MemberLite[]
  title?: string
  infoOpen?: boolean
  onBack?: () => void
  onPanel?: (panel: SidePanel) => void
  onToggleInfo?: () => void
  onOpenThread?: (root: ThreadMessage) => void
  /** After this member posts, so the list can move the conversation up. */
  onSent?: () => void
}

const RUN_MS = 5 * 60_000

/** Who's in it: presence for a DM, the member names for a group. */
function subtitle(channel: ChannelRow | null | undefined, me: string, members: MemberLite[]) {
  if (!channel) return ''
  if (channel.kind === 'dm') {
    const other = channel.members?.find(m => m.adminId !== me)
    return seenLabel(members.find(m => m.adminId === other?.adminId)) || 'Direct message'
  }
  const names = (channel.members ?? []).map(m => (m.adminId === me ? 'You' : m.name.split(/\s+/)[0]))
  return names.length ? names.sort((a, b) => (a === 'You' ? 1 : b === 'You' ? -1 : 0)).join(', ') : 'Group'
}

export default function MessageThread({ apiBase, events, channelId, channel, me, members, title, infoOpen = false, onBack, onPanel, onToggleInfo, onOpenThread, onSent }: MessageThreadProps) {
  const toast = useActionToast()
  const [messages, setMessages] = useState<ThreadMessage[]>([])
  const [more, setMore] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [older, setOlder] = useState(false)
  const last = useRef<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const base = `${apiBase}/channels/${channelId}`
  const name = channel?.name ?? title ?? 'Conversation'
  const isGroup = channel?.kind === 'group'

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
            } else {
              setMessages(list => mergeById(list, [m]))
              last.current = m.id
              markRead()
            }
          } else if (f.type === 'message_edited') {
            const m = f.message as ThreadMessage
            setMessages(list => list.map(x => (x.id === m.id ? { ...x, ...m } : x)))
          } else if (f.type === 'message_deleted') {
            setMessages(list => list.map(x => (x.id === f.messageId ? { ...x, body: '', attachments: [], deletedAt: new Date().toISOString() } : x)))
          } else if (f.type === 'reaction') {
            setMessages(list => list.map(x => (x.id === f.messageId ? { ...x, reactions: f.reactions } : x)))
          }
        },
        s => s === 'open' && void catchUp()
      ),
    [events, channelId, catchUp, markRead]
  )

  // Follow the newest message; paging back keeps the reader where they were.
  const newest = messages.at(-1)?.id
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' })
  }, [newest])

  const loadOlder = async () => {
    setOlder(true)
    const r = await api<{ messages: ThreadMessage[]; hasMore: boolean }>(`${base}/messages?before=${messages[0].id}`)
    setOlder(false)
    if (!r.ok) return toast.error(r.data.error ?? 'Could not load messages')
    setMessages(m => mergeById(r.data.messages, m))
    setMore(r.data.hasMore)
  }

  const react = async (id: string, emoji: string) => {
    const r = await api(`${apiBase}/messages/${id}/reactions`, { method: 'POST', json: { emoji } })
    if (!r.ok) toast.error(r.data.error ?? 'Could not react')
  }
  const edit = async (id: string, body: string) => {
    const r = await api(`${apiBase}/messages/${id}`, { method: 'PATCH', json: { body } })
    if (!r.ok) toast.error(r.data.error ?? 'Could not save')
    return r.ok
  }
  const remove = async (id: string) => {
    const r = await api(`${apiBase}/messages/${id}`, { method: 'DELETE' })
    if (!r.ok) toast.error(r.data.error ?? 'Could not delete')
  }

  return (
    <section aria-label={name} className="relative flex h-full min-h-0 flex-col bg-surface-secondary">
      <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-border-default bg-surface-elevated px-2 sm:px-3">
        {onBack && (
          <button type="button" onClick={onBack} aria-label="Back to conversations" className={`${iconBtn} lg:hidden`}>
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <button type="button" onClick={onToggleInfo} aria-label="Conversation info" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-0.5 text-left hover:bg-surface-secondary">
          {channel ? <ChannelAvatar channel={channel} me={me} online={id => !!members.find(m => m.adminId === id)?.online} size="sm" /> : <span className="h-8 w-8 shrink-0 rounded-full bg-surface-secondary" aria-hidden />}
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-foreground">{name}</span>
            <span className="block truncate text-[11px] text-foreground-muted">{subtitle(channel, me, members)}</span>
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5">
          <button type="button" aria-label="Email this" title="Email this conversation" onClick={() => onPanel?.('email')} className={iconBtn}>
            <Mail className="h-[18px] w-[18px]" />
          </button>
          <button type="button" aria-label="Schedule a meeting" title="Schedule a meeting" onClick={() => onPanel?.('meeting')} className={iconBtn}>
            <CalendarPlus className="h-[18px] w-[18px]" />
          </button>
          <button type="button" aria-pressed={infoOpen} aria-label={infoOpen ? 'Hide info' : 'Show info'} title={infoOpen ? 'Hide info' : 'Show info'} onClick={onToggleInfo} className={`${iconBtn} hidden sm:flex ${infoOpen ? 'bg-surface-secondary text-foreground' : ''}`}>
            <PanelRight className="h-[18px] w-[18px]" />
          </button>
        </div>
      </header>
      <div role="log" aria-live="polite" aria-label="Messages" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-2 sm:px-4">
        {more && (
          <div className="flex justify-center py-1">
            <button type="button" disabled={older} onClick={() => void loadOlder()} className="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-surface-elevated px-3 py-1 text-[11px] text-foreground-secondary hover:bg-surface disabled:opacity-60">
              {older && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />} Load earlier messages
            </button>
          </div>
        )}
        {!loaded && <MessageRowsSkeleton />}
        {messages.map((m, i) => {
          const prev = messages[i - 1]
          const newDay = !prev || !sameDay(prev.createdAt, m.createdAt)
          const first = newDay || prev.authorId !== m.authorId || !!prev.deletedAt !== !!m.deletedAt || +new Date(m.createdAt) - +new Date(prev.createdAt) > RUN_MS
          return (
            <div key={m.id}>
              {newDay && (
                <div className="flex justify-center py-2">
                  <span className="rounded-full border border-border-default bg-surface-elevated px-3 py-0.5 text-[11px] text-foreground-secondary shadow-sm">{dayLabel(m.createdAt)}</span>
                </div>
              )}
              <MessageBubble m={m} me={me} members={members} first={first} showName={isGroup && first} onReact={(id, e) => void react(id, e)} onThread={onOpenThread} onEdit={edit} onDelete={id => void remove(id)} />
            </div>
          )
        })}
        {loaded && !messages.length && (
          <div className="flex justify-center py-8">
            <p className="rounded-xl bg-surface-elevated px-4 py-2 text-center text-xs text-foreground-muted shadow-sm">No messages yet. Say hello.</p>
          </div>
        )}
        <div ref={end} />
      </div>
      <Composer apiBase={apiBase} channelId={channelId} members={members.filter(x => x.adminId !== me)} onPosted={m => { onSent?.(); if (!m) return; setMessages(list => mergeById(list, [m])); last.current = m.id }} />
    </section>
  )
}
