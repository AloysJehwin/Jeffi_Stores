'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, CalendarPlus, Mail, PanelRight, Search } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import { dayLabel, sameDay } from '@/components/chat/format'
import { JumpToLatest, OlderHistory } from '@/components/chat/OlderHistory'
import { useOlderHistory } from '@/components/chat/useOlderHistory'
import { historyParams } from '@/lib/shared/chat-history'
import Composer from './Composer'
import DropZone from './DropZone'
import { useTeamFeatures, type ChannelRow } from './hooks'
import MessageBubble, { afterClear, mergeById, type ThreadMessage } from './MessageBubble'
import { ChannelAvatar } from './TeamAvatar'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { iconBtn, seenLabel, type MemberLite, type TeamBase } from './shared'
import { MessageRowsSkeleton } from './TeamHubSkeletons'

export type { ThreadMessage } from './MessageBubble'
export type SidePanel = 'details' | 'email' | 'meeting' | 'search'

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
  onForward?: (m: ThreadMessage) => void
  onTask?: (m: ThreadMessage) => void
  /** Scroll to and highlight this message (loading the window around it when it isn't held). */
  focusId?: string | null
  onFocused?: () => void
  /** After this member posts, so the list can move the conversation up. */
  onSent?: () => void
}

const RUN_MS = 5 * 60_000

/** Who's in it: presence for a DM, the member names for a group. */
function subtitle(channel: ChannelRow | null | undefined, me: string, members: MemberLite[], timeZone?: string) {
  if (!channel) return ''
  if (channel.kind === 'dm') {
    const other = channel.members?.find(m => m.adminId !== me)
    return seenLabel(members.find(m => m.adminId === other?.adminId), timeZone) || 'Direct message'
  }
  const names = (channel.members ?? []).map(m => (m.adminId === me ? 'You' : m.name.split(/\s+/)[0]))
  return names.length ? names.sort((a, b) => (a === 'You' ? 1 : b === 'You' ? -1 : 0)).join(', ') : 'Group'
}

export default function MessageThread({ apiBase, events, channelId, channel, me, members, title, infoOpen = false, onBack, onPanel, onToggleInfo, onOpenThread, onForward, onTask, focusId, onFocused, onSent }: MessageThreadProps) {
  const timeZone = useStoreConfig().region?.timeZone
  const toast = useActionToast()
  const features = useTeamFeatures()
  const [messages, setMessages] = useState<ThreadMessage[]>([])
  const [more, setMore] = useState(false)
  const [loaded, setLoaded] = useState(false)
  // A window around a found message: newer ones exist that we don't hold, so live messages are only counted.
  const [hasNewer, setHasNewer] = useState(false)
  const [newerCount, setNewerCount] = useState(0)
  const [hl, setHl] = useState<string | null>(null)
  const [incoming, setIncoming] = useState<{ files: File[] } | null>(null)
  const target = useRef<string | null>(null)
  const last = useRef<string | null>(null)
  const hasNewerRef = useRef(false)
  hasNewerRef.current = hasNewer
  const end = useRef<HTMLDivElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const base = `${apiBase}/channels/${channelId}`
  const held = useRef(messages)
  held.current = messages
  const baseRef = useRef(base)
  baseRef.current = base
  const name = channel?.name ?? title ?? 'Conversation'
  const isGroup = channel?.kind === 'group'

  const markRead = useCallback(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    void api(`${base}/read`, { method: 'POST' })
  }, [base])

  const load = useCallback(async () => {
    try {
      const r = await api<{ messages: ThreadMessage[]; hasMore: boolean }>(`${base}/messages?${historyParams(null)}`)
      if (!r.ok) return toast.error(r.data.error ?? 'Could not load messages')
      setMessages(r.data.messages)
      setMore(r.data.hasMore)
      setHasNewer(false)
      setNewerCount(0)
      last.current = r.data.messages.at(-1)?.id ?? null
      markRead()
    } finally {
      setLoaded(true)
    }
  }, [base, markRead, toast])

  const loadAround = useCallback(
    async (id: string) => {
      const r = await api<{ messages: ThreadMessage[]; hasMore: boolean; hasNewer?: boolean }>(`${base}/messages?around=${id}`)
      if (!r.ok) {
        toast.error(r.data.error ?? 'Could not load that message')
        return load()
      }
      target.current = id
      setMessages(r.data.messages)
      setMore(r.data.hasMore)
      setHasNewer(!!r.data.hasNewer)
      setNewerCount(0)
      last.current = r.data.messages.at(-1)?.id ?? null
      if (!r.data.hasNewer) markRead()
      setLoaded(true)
    },
    [base, load, markRead, toast]
  )

  const reveal = useCallback((id: string) => {
    log.current?.querySelector(`[data-message-id="${id}"]`)?.scrollIntoView?.({ block: 'center' })
    setHl(id)
  }, [])

  // Open on a found message, or (same chat) move to it.
  useEffect(() => {
    if (!focusId) return
    if (messages.some(m => m.id === focusId)) {
      reveal(focusId)
      onFocused?.()
    } else void loadAround(focusId).then(onFocused)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId])

  useEffect(() => {
    setLoaded(false)
    setMessages([])
    if (!focusId) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId])

  // Catch up after a dropped stream: everything after the newest message we hold.
  const catchUp = useCallback(async () => {
    if (hasNewerRef.current) return
    if (!last.current) return load()
    const r = await api<{ messages: ThreadMessage[]; gone?: boolean }>(`${base}/messages?after=${last.current}`)
    if (r.ok && r.data.gone) return load()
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
            } else if (hasNewerRef.current) setNewerCount(c => c + 1)
            else {
              setMessages(list => mergeById(list, [m]))
              last.current = m.id
              markRead()
            }
          } else if (f.type === 'message_edited') {
            const m = f.message as ThreadMessage
            setMessages(list => list.map(x => (x.id === m.id ? { ...x, ...m } : x)))
          } else if (f.type === 'message_deleted') {
            setMessages(list => list.map(x => (x.id === f.messageId ? { ...x, body: '', attachments: [], records: [], deletedAt: new Date().toISOString() } : x)))
          } else if (f.type === 'cleared') {
            setMessages(list => afterClear(list, f.authorId))
          } else if (f.type === 'reaction') {
            setMessages(list => list.map(x => (x.id === f.messageId ? { ...x, reactions: f.reactions } : x)))
          } else if (f.type === 'pin') {
            setMessages(list => list.map(x => (x.id === f.messageId ? { ...x, pinnedAt: f.pinnedAt ?? null, pinnedBy: f.pinnedBy ?? null } : x)))
          }
        },
        s => s === 'open' && void catchUp()
      ),
    [events, channelId, catchUp, markRead]
  )

  // The page above the oldest held message; useOlderHistory keeps the reader's place.
  const loadOlder = useCallback(async () => {
    const first = held.current[0]
    if (!first) return false
    const r = await api<{ messages: ThreadMessage[]; hasMore: boolean }>(`${base}/messages?${historyParams(first.id)}`)
    if (baseRef.current !== base) return false
    if (!r.ok) throw new Error(r.data.error ?? 'Could not load messages')
    setMessages(m => mergeById(r.data.messages, m))
    setMore(r.data.hasMore)
    return r.data.messages.length > 0
  }, [base])
  const history = useOlderHistory({ scrollRef: log, firstKey: messages[0]?.id ?? null, hasMore: more, loadOlder, enabled: loaded, resetKey: channelId })

  // Follow the newest message while at the bottom (or when it is mine); reading back stays put.
  const newestMsg = messages.at(-1)
  const newest = newestMsg?.id
  useLayoutEffect(() => {
    if (hasNewer || target.current) return
    if (history.atBottom || newestMsg?.authorId === me) end.current?.scrollIntoView?.({ block: 'end' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newest, hasNewer])

  // After a jump: bring the message to the middle and ring it for two seconds.
  useEffect(() => {
    const id = target.current
    if (!id || !messages.some(m => m.id === id)) return
    target.current = null
    reveal(id)
  }, [messages, reveal])
  useEffect(() => {
    if (!hl) return
    const t = setTimeout(() => setHl(null), 2000)
    return () => clearTimeout(t)
  }, [hl])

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
  const pin = async (m: ThreadMessage, pinned: boolean) => {
    const was = { pinnedAt: m.pinnedAt ?? null, pinnedBy: m.pinnedBy ?? null }
    const set = (v: { pinnedAt: string | null; pinnedBy: string | null }) => setMessages(list => list.map(x => (x.id === m.id ? { ...x, ...v } : x)))
    set(pinned ? { pinnedAt: new Date().toISOString(), pinnedBy: me } : { pinnedAt: null, pinnedBy: null })
    const r = await api(`${apiBase}/messages/${m.id}/pin`, { method: pinned ? 'POST' : 'DELETE' })
    if (!r.ok) {
      set(was)
      toast.error(r.data.error ?? (pinned ? 'Could not pin' : 'Could not unpin'))
    }
  }
  const jumpLatest = () => {
    target.current = null
    setLoaded(false)
    void load().then(() => requestAnimationFrame(() => end.current?.scrollIntoView?.({ block: 'end' })))
  }

  return (
    <DropZone className="h-full min-h-0" onFiles={files => setIncoming({ files })}>
    <section aria-label={name} className="relative flex h-full min-h-0 flex-col bg-surface-secondary">
      <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-border-default bg-surface-elevated px-2 sm:px-3">
        {onBack && (
          <button type="button" onClick={onBack} aria-label="Back to conversations" className={`${iconBtn} lg:hidden`}>
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}
        <button type="button" onClick={onToggleInfo} aria-label="Conversation info" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-0.5 text-start hover:bg-surface-secondary">
          {channel ? <ChannelAvatar channel={channel} me={me} online={id => !!members.find(m => m.adminId === id)?.online} size="sm" /> : <span className="h-8 w-8 shrink-0 rounded-full bg-surface-secondary" aria-hidden />}
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-foreground">{name}</span>
            <span className="block truncate text-[11px] text-foreground-muted">{subtitle(channel, me, members, timeZone)}</span>
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5">
          {features.search && (
            <button type="button" aria-label="Search this chat" title="Search this chat" onClick={() => onPanel?.('search')} className={iconBtn}>
              <Search className="h-[18px] w-[18px]" />
            </button>
          )}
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
      <div ref={log} role="log" aria-live="polite" aria-label="Messages" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-2 sm:px-4">
        {loaded && <OlderHistory {...history} hasMore={more} />}
        {!loaded && <MessageRowsSkeleton />}
        {messages.map((m, i) => {
          const prev = messages[i - 1]
          const newDay = !prev || !sameDay(prev.createdAt, m.createdAt, timeZone)
          const first = newDay || prev.authorId !== m.authorId || !!prev.deletedAt !== !!m.deletedAt || +new Date(m.createdAt) - +new Date(prev.createdAt) > RUN_MS
          return (
            <div key={m.id}>
              {newDay && (
                <div className="flex justify-center py-2">
                  <span className="rounded-full border border-border-default bg-surface-elevated px-3 py-0.5 text-[11px] text-foreground-secondary shadow-sm">{dayLabel(m.createdAt, undefined, 'en', undefined, timeZone)}</span>
                </div>
              )}
              <MessageBubble m={m} me={me} members={members} first={first} showName={isGroup && first} onReact={(id, e) => void react(id, e)} onThread={onOpenThread} onEdit={edit} onDelete={id => void remove(id)} onPin={pin} onForward={onForward} onTask={onTask} highlight={hl === m.id} />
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
      <JumpToLatest show={hasNewer || (loaded && !history.atBottom)} count={newerCount} onClick={hasNewer ? jumpLatest : () => history.toBottom(true)} className="absolute bottom-20 end-4" />
      <Composer
        apiBase={apiBase}
        channelId={channelId}
        members={members.filter(x => x.adminId !== me)}
        incoming={incoming}
        onPosted={m => {
          onSent?.()
          if (!m) return
          if (hasNewerRef.current) return jumpLatest()
          setMessages(list => mergeById(list, [m]))
          last.current = m.id
        }}
      />
    </section>
    </DropZone>
  )
}
