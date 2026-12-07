'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { BookText, LifeBuoy, Mail, MessageCircle, MessagesSquare, Search, X } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import { ChatAppShell, ChatEmptyState, ChatListHeader } from '@/components/admin/chat-app/ChatAppShell'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import { InfiniteFooter, type InfiniteControl } from '@/components/admin/kit/infinite'
import type { Tone } from '@/components/admin/kit/tones'
import { ago } from '@/components/chat/format'
import {
  SUPPORT_VIEWS,
  type ConversationListResponse,
  type OwnerConversation as Conversation,
  type SupportChannel,
  type SupportCounts,
  type SupportStatus,
  type SupportView,
} from '@controller/lib/owner-support/types'
import OwnerConversation from './OwnerConversation'
import TenantInfoPane from './TenantInfoPane'
import { channelText, statusText, type Translate } from './text'

export const CHANNEL_ICON = { whatsapp: MessageCircle, email: Mail, chat: MessagesSquare } as const
const STATUS_TONE: Record<SupportStatus, Tone> = { open: 'green', pending: 'amber', resolved: 'muted' }
const CHANNELS: Array<SupportChannel | ''> = ['', 'whatsapp', 'email', 'chat']
const POLL_MS = 20_000
const WIDE = '(min-width: 1400px)'
const isWide = () => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches
const chip = (on: boolean) =>
  `h-7 shrink-0 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors inline-flex items-center gap-1 ${on ? 'bg-primary-500/15 text-primary-700 dark:text-primary-300' : 'bg-surface-secondary text-foreground-secondary hover:bg-border-default/50'}`

// i18n-keys: controller.console.support.views.*
// i18n-keys: controller.console.support.inbox.ago.*

function preview(t: Translate, c: Conversation, me: string | null) {
  const m = c.lastMessage
  if (!m) return t('support.inbox.noMessages')
  if (m.kind === 'note') return t('support.inbox.previewNote', { text: m.text })
  if (m.sender !== 'admin') return m.text
  return c.assigneeId && c.assigneeId === me ? t('support.inbox.previewYou', { text: m.text }) : t('support.inbox.previewTeam', { text: m.text })
}

// The shared ago() answers in English ("now", "2m", "1h", "3d"): shown by key.
const AGO_UNIT: Record<string, string> = { m: 'minutes', h: 'hours', d: 'days' }
function agoText(t: Translate, iso: string) {
  const short = ago(iso)
  if (short === 'now') return t('support.inbox.ago.now')
  const parts = /^(\d+)([mhd])$/.exec(short)
  return parts ? t(`support.inbox.ago.${AGO_UNIT[parts[2]]}`, { count: parts[1] }) : short
}

/** The owner inbox, full page like WhatsApp: conversations | the open thread | the store's context. */
export default function OwnerInbox({ me, meName, initialId, onOpenCanned }: { me: string | null; meName: string | null; initialId?: string | null; onOpenCanned?: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [view, setView] = useState<SupportView>('open')
  const [channel, setChannel] = useState<SupportChannel | ''>('')
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const [rows, setRows] = useState<Conversation[]>([])
  const [counts, setCounts] = useState<SupportCounts>({})
  const [next, setNext] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  // Which load failed, not the words: the loaders must not change identity with the translator.
  const [error, setError] = useState<'first' | 'more' | null>(null)
  const [selected, setSelected] = useState<string | null>(initialId ?? null)
  const [infoOpen, setInfoOpen] = useState(false)
  const [openConv, setOpenConv] = useState<Conversation | null>(null)
  const extra = useRef(false)

  useEffect(() => {
    const timer = setTimeout(() => setDq(q.trim()), q ? 300 : 0)
    return () => clearTimeout(timer)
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
        if (!quiet) setError('first')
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
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') void loadFirst(true)
    }, POLL_MS)
    return () => clearInterval(timer)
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
    } else setError('more')
    setLoadingMore(false)
  }, [next, loadingMore, url])

  const pick = (id: string | null) => {
    setSelected(id)
    setOpenConv(null)
    setInfoOpen(!!id && isWide())
    if (id) setRows(prev => prev.map(c => (c.id === id ? { ...c, unread: 0 } : c)))
    const u = new URL(window.location.href)
    if (id) u.searchParams.set('c', id)
    else u.searchParams.delete('c')
    window.history.replaceState(null, '', u)
  }

  const onChange = useCallback((c: Conversation) => {
    setOpenConv(c)
    // The open conversation is being read: it never shows unread.
    setRows(prev => prev.map(x => (x.id === c.id ? { ...x, ...c, unread: 0 } : x)))
  }, [])
  const onClose = useCallback(() => pick(null), [])

  const errorText = error ? (error === 'more' ? t('support.inbox.loadMoreError') : t('support.inbox.loadError')) : null
  const control: InfiniteControl = { hasMore: !!next, loadingMore, error: rows.length ? errorText : null, loadMore, retry: loadMore, auto: true }
  const open = openConv ?? rows.find(c => c.id === selected) ?? null

  const list = (
    <>
      <ChatListHeader
        avatar={<span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-500/15 text-primary-700 dark:text-primary-300"><LifeBuoy className="h-5 w-5" /></span>}
        title={t('support.title')}
        subtitle={t('support.inbox.subtitle', { count: counts.open ?? 0 })}
        actions={
          onOpenCanned && (
            <button type="button" onClick={onOpenCanned} aria-label={t('support.cannedReplies')} title={t('support.cannedReplies')} className="flex h-9 w-9 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary">
              <BookText className="h-5 w-5" />
            </button>
          )
        }
      />
      <div className="shrink-0 space-y-2 border-b border-border-default p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            aria-label={t('support.inbox.search')}
            placeholder={t('support.inbox.searchPlaceholder')}
            className="h-9 w-full rounded-lg bg-surface-secondary pl-9 pr-8 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-500/40"
          />
          {q && (
            <button type="button" aria-label={t('support.inbox.clearSearch')} onClick={() => setQ('')} className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-foreground-muted hover:bg-border-default/60">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5" role="group" aria-label={t('support.inbox.filterViews')}>
          {/* "Mine" needs a controller user id; none exist until the controller identity branch merges. */}
          {SUPPORT_VIEWS.filter(v => v !== 'mine' || me).map(v => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={chip(view === v)}>
              {t(`support.views.${v}`)}
              {(counts[v] ?? 0) > 0 && <span className="rounded-full bg-surface px-1.5 text-[10px] font-bold text-foreground-muted">{counts[v]}</span>}
            </button>
          ))}
        </div>
        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5" role="group" aria-label={t('support.inbox.filterChannel')}>
          {CHANNELS.map(c => (
            <button key={c || 'all'} type="button" aria-pressed={channel === c} onClick={() => setChannel(c)} className={chip(channel === c)}>
              {c ? channelText(t, c) : t('support.inbox.allChannels')}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading && <p className="p-8 text-center text-xs text-foreground-muted">{tc('status.loading')}</p>}
        {!loading && error && rows.length === 0 && (
          <p role="alert" className="p-8 text-center text-xs text-red-600 dark:text-red-400">
            {errorText}
          </p>
        )}
        {!loading && !error && rows.length === 0 && (
          <p className="p-8 text-center text-xs text-foreground-muted">
            <MessagesSquare className="mx-auto mb-2 h-6 w-6 opacity-50" />
            {t('support.inbox.empty')}
          </p>
        )}
        <ul>
          {rows.map(c => {
            const Icon = CHANNEL_ICON[c.channel]
            const name = c.ownerName || c.contactName || c.contactPhone || c.contactEmail || t('support.unknownContact')
            return (
              <li key={c.id} className={`border-b border-border-default/40 ${selected === c.id ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}>
                <button type="button" onClick={() => pick(c.id)} aria-current={selected === c.id ? 'true' : undefined} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
                  <WaAvatar name={name} colorKey={c.ownerId ?? c.id} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span title={name} className={`min-w-0 flex-1 truncate text-[15px] ${c.unread ? 'font-semibold' : 'font-medium'} text-foreground`}>{name}</span>
                      <span className={`shrink-0 whitespace-nowrap text-xs ${c.unread ? 'font-medium text-primary-600 dark:text-primary-400' : 'text-foreground-muted'}`}>{agoText(t, c.lastMessageAt ?? c.createdAt)}</span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5">
                      <span title={preview(t, c, me)} className={`min-w-0 flex-1 truncate text-[13px] ${c.unread ? 'text-foreground-secondary' : 'text-foreground-muted'}`}>{preview(t, c, me)}</span>
                      {c.unread > 0 && (
                        <span aria-label={t('support.inbox.unread', { count: c.unread })} className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary-500 px-1.5 text-[11px] font-semibold text-white whitespace-nowrap">
                          {c.unread > 99 ? '99+' : c.unread}
                        </span>
                      )}
                    </span>
                    <span className="mt-1 flex items-center gap-1.5">
                      <Icon className="h-3 w-3 shrink-0 text-foreground-muted" aria-label={channelText(t, c.channel)} />
                      {c.tenantName && <span title={c.tenantName} className="min-w-0 truncate text-[11px] text-foreground-muted">{c.tenantName}</span>}
                      <span className="ml-auto flex min-w-0 items-center gap-1.5">
                        <Badge tone={STATUS_TONE[c.status]}>{statusText(t, c.status)}</Badge>
                        <span title={c.assigneeName ?? undefined} className="min-w-0 truncate text-[10px] text-foreground-muted">{c.assigneeId ? (c.assigneeId === me ? t('support.you') : c.assigneeName ?? t('support.teammate')) : t('support.unassigned')}</span>
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        <InfiniteFooter shown={rows.length} control={control} noun={t('support.inbox.noun')} />
      </div>
    </>
  )

  return (
    <ChatAppShell
      open={!!selected}
      infoOpen={infoOpen}
      list={list}
      thread={selected && <OwnerConversation key={selected} conversationId={selected} me={me} meName={meName} onChange={onChange} onClose={onClose} infoOpen={infoOpen} onToggleInfo={() => setInfoOpen(v => !v)} />}
      empty={<ChatEmptyState icon={<MessagesSquare className="h-8 w-8" />} title={t('support.inbox.emptyTitle')} body={t('support.inbox.emptyBody')} />}
      info={selected && <TenantInfoPane key={selected} conv={open} onClose={() => setInfoOpen(false)} />}
    />
  )
}
