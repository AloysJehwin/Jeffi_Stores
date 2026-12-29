'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { BookText, LifeBuoy, MessageSquarePlus, MessagesSquare, Search, X } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import { ChatAppShell, ChatEmptyState, ChatListHeader } from '@/components/admin/chat-app/ChatAppShell'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import { InfiniteFooter, type InfiniteControl } from '@/components/admin/kit/infinite'
import type { Tone } from '@/components/admin/kit/tones'
import ClosableNote from '@/components/ui/ClosableNote'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { INBOX_BASE, INBOX_CHANNELS, INBOX_VIEWS, type InboxCounts, type InboxListResponse, type InboxPerson, type InboxView, type PersonDetail } from '@controller/lib/owner-support/inbox-types'
import type { SupportChannel, SupportStatus } from '@controller/lib/owner-support/types'
import { TEAM_WA_BASE, type TeamWaNumberStatus } from '@controller/lib/team-whatsapp/types'
import NewConversation from './NewConversation'
import PersonInfoPane from './PersonInfoPane'
import PersonThread, { CHANNEL_ICON } from './PersonThread'
import { agoText, channelText, statusText, type Translate } from './text'

const STATUS_TONE: Record<SupportStatus, Tone> = { open: 'green', pending: 'amber', resolved: 'muted' }
// Live refresh does the work; this only covers a missed event.
const POLL_MS = 20_000
const WIDE = '(min-width: 1400px)'
const isWide = () => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches
const chip = (on: boolean) =>
  `h-7 max-md:h-control shrink-0 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors inline-flex items-center gap-1 ${on ? 'bg-primary-500/15 text-primary-700 dark:text-primary-300' : 'bg-surface-secondary text-foreground-secondary hover:bg-border-default/50'}`
const iconBtn = 'flex h-9 w-9 max-md:h-11 max-md:w-11 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary'

// i18n-keys: controller.console.support.views.*

function preview(t: Translate, p: InboxPerson, me: string | null) {
  const m = p.preview
  if (!m) return t('support.inbox.noMessages')
  if (m.from === 'note') return t('support.inbox.previewNote', { text: m.text })
  if (m.from !== 'team') return m.text
  return m.authorId && m.authorId === me ? t('support.inbox.previewYou', { text: m.text }) : t('support.inbox.previewTeam', { text: m.text })
}

function assigneeText(t: Translate, p: Pick<InboxPerson, 'assigneeId' | 'assigneeName' | 'assigneeRole'>, me: string | null) {
  if (p.assigneeId) return p.assigneeId === me ? t('support.you') : p.assigneeName ?? t('support.teammate')
  return p.assigneeRole ? t('teamWa.thread.teamName', { team: t(`roles.${p.assigneeRole}`) }) : t('support.unassigned')
}

/** Support: one list of people over owner conversations and Team WhatsApp chats | the open person | their context. */
export default function SupportInbox({ me, meName, initialId, onOpenCanned, onOpenIncident }: { me: string | null; meName: string | null; initialId?: string | null; onOpenCanned?: () => void; onOpenIncident?: (incidentId: string) => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('support:write')
  const [view, setView] = useState<InboxView>('open')
  const [channel, setChannel] = useState<SupportChannel | ''>('')
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const [rows, setRows] = useState<InboxPerson[]>([])
  const [counts, setCounts] = useState<Partial<InboxCounts>>({})
  const [next, setNext] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  // Which load failed, not the words: the loaders must not change identity with the translator.
  const [error, setError] = useState<'first' | 'more' | null>(null)
  const [selected, setSelected] = useState<string | null>(initialId ?? null)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [openPerson, setOpenPerson] = useState<PersonDetail | null>(null)
  const [infoOpen, setInfoOpen] = useState(false)
  const [starting, setStarting] = useState(false)
  const [sent, setSent] = useState(0)
  const [number, setNumber] = useState<TeamWaNumberStatus | null>(null)
  const extra = useRef(false)

  useEffect(() => {
    const timer = setTimeout(() => setDq(q.trim()), q ? 300 : 0)
    return () => clearTimeout(timer)
  }, [q])

  useEffect(() => {
    void fetch(`${TEAM_WA_BASE}/status`)
      .then(r => (r.ok ? (r.json() as Promise<TeamWaNumberStatus>) : null))
      .then(s => s && setNumber(s))
      .catch(() => null)
  }, [])

  const url = useCallback(
    (cursor?: string | null) => {
      const sp = new URLSearchParams({ view })
      if (channel) sp.set('channel', channel)
      if (dq) sp.set('q', dq)
      if (cursor) sp.set('cursor', cursor)
      return `${INBOX_BASE}?${sp}`
    },
    [view, channel, dq]
  )

  // Quiet reloads merge the first page into what is held, so a page loaded further down stays.
  const loadFirst = useCallback(
    async (quiet = false) => {
      const r = await fetch(url()).catch(() => null)
      if (!r?.ok) {
        if (!quiet) setError('first')
        setLoading(false)
        return
      }
      const d = (await r.json()) as InboxListResponse
      setError(null)
      setCounts(d.counts ?? {})
      setRows(prev => {
        if (!quiet || !extra.current) {
          extra.current = false
          setNext(d.nextCursor)
          return d.people
        }
        const keys = new Set(d.people.map(p => p.key))
        return [...d.people, ...prev.filter(p => !keys.has(p.key))]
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

  useLiveRefresh(() => void loadFirst(true))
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
      const d = (await r.json()) as InboxListResponse
      extra.current = true
      setRows(prev => {
        const keys = new Set(prev.map(p => p.key))
        return [...prev, ...d.people.filter(p => !keys.has(p.key))]
      })
      setNext(d.nextCursor)
    } else setError('more')
    setLoadingMore(false)
  }, [next, loadingMore, url])

  const open = (id: string | null, key: string | null = null) => {
    setSelected(id)
    setOpenKey(key)
    setOpenPerson(null)
    setInfoOpen(!!id && isWide())
    if (key) setRows(prev => prev.map(p => (p.key === key ? { ...p, unread: 0 } : p)))
    const u = new URL(window.location.href)
    if (id) u.searchParams.set('c', id)
    else u.searchParams.delete('c')
    u.searchParams.delete('tab')
    window.history.replaceState(null, '', u)
  }

  const onChange = useCallback((p: PersonDetail) => {
    setOpenPerson(p)
    setOpenKey(p.key)
    // The open person is being read: they never show unread.
    setRows(prev => prev.map(x => (x.key === p.key ? { ...x, status: p.status, assigneeId: p.assigneeId, assigneeName: p.assigneeName, assigneeRole: p.assigneeRole, unread: 0 } : x)))
  }, [])
  const onClose = useCallback(() => open(null), [])

  const errorText = error ? (error === 'more' ? t('support.inbox.loadMoreError') : t('support.inbox.loadError')) : null
  const control: InfiniteControl = { hasMore: !!next, loadingMore, error: rows.length ? errorText : null, loadMore, retry: loadMore, auto: true }
  const noNumber = number && !number.bound

  const list = (
    <>
      <ChatListHeader
        avatar={<span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-500/15 text-primary-700 dark:text-primary-300"><LifeBuoy className="h-5 w-5" aria-hidden /></span>}
        title={t('support.title')}
        subtitle={t('support.inbox.subtitle', { count: counts.open ?? 0 })}
        primary={
          canWrite ? (
            <button type="button" onClick={() => setStarting(true)} aria-label={t('support.start.title')} title={t('support.start.title')} className={iconBtn}>
              <MessageSquarePlus className="h-5 w-5" aria-hidden />
            </button>
          ) : undefined
        }
        actions={
          onOpenCanned && (
            <button type="button" onClick={onOpenCanned} aria-label={t('support.cannedReplies')} title={t('support.cannedReplies')} className={iconBtn}>
              <BookText className="h-5 w-5" aria-hidden />
            </button>
          )
        }
      />
      {noNumber && (
        <ClosableNote
          id="support-team-number"
          tone="amber"
          className="mx-3 mt-2 shrink-0"
          actions={
            <Link href={number.bindHref} className="font-medium text-primary-600 hover:underline dark:text-primary-400 max-md:inline-flex max-md:min-h-control max-md:items-center">
              {t('teamWa.inbox.bindNumber')}
            </Link>
          }
        >
          {t('teamWa.inbox.noNumber')}
        </ClosableNote>
      )}
      <div className="shrink-0 space-y-2 border-b border-border-default p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" aria-hidden />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            aria-label={t('support.inbox.search')}
            placeholder={t('support.start.searchPlaceholder')}
            className={`h-9 w-full text-ellipsis rounded-lg bg-surface-secondary ps-9 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-500/40 max-md:h-control ${q ? 'pe-8' : 'pe-2'}`}
          />
          {q && (
            <button type="button" aria-label={t('support.inbox.clearSearch')} onClick={() => setQ('')} className="absolute end-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-foreground-muted hover:bg-border-default/60 max-md:hit-44">
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </div>
        {/* On phones the views and the channels share one line that scrolls sideways. */}
        <div className="max-md:-mx-3 max-md:flex max-md:gap-3 max-md:overflow-x-auto max-md:px-3 max-md:py-1 md:space-y-2">
        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5 max-md:m-0 max-md:shrink-0 max-md:overflow-visible max-md:p-0" role="group" aria-label={t('support.inbox.filterViews')}>
          {/* "Mine" needs a controller user id. */}
          {INBOX_VIEWS.filter(v => v !== 'mine' || me).map(v => {
            const n = (counts as Partial<Record<InboxView, number>>)[v] ?? 0
            return (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={chip(view === v)}>
                {t(`support.views.${v}`)}
                {n > 0 && <span className="rounded-full bg-surface px-1.5 text-[10px] font-bold text-foreground-muted">{n}</span>}
              </button>
            )
          })}
        </div>
        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5 max-md:m-0 max-md:shrink-0 max-md:overflow-visible max-md:border-s max-md:border-border-default max-md:p-0 max-md:ps-3" role="group" aria-label={t('support.inbox.filterChannel')}>
          {(['', ...INBOX_CHANNELS] as const).map(c => (
            <button key={c || 'all'} type="button" aria-pressed={channel === c} onClick={() => setChannel(c)} className={chip(channel === c)}>
              {c ? channelText(t, c) : t('support.inbox.allChannels')}
            </button>
          ))}
        </div>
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
            <MessagesSquare className="mx-auto mb-2 h-6 w-6 opacity-50" aria-hidden />
            {t('support.inbox.empty')}
          </p>
        )}
        <ul>
          {rows.map(p => {
            const name = p.name || p.store || p.phone || p.email || t('support.unknownContact')
            const on = openKey ? openKey === p.key : selected === p.id
            const text = preview(t, p, me)
            const who = assigneeText(t, p, me)
            return (
              <li key={p.key} className={`border-b border-border-default/40 ${on ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}>
                <button type="button" onClick={() => open(p.id, p.key)} aria-current={on ? 'true' : undefined} className="flex w-full items-center gap-3 px-3 py-2.5 max-md:min-h-control text-start">
                  <WaAvatar name={name} colorKey={p.ownerId ?? p.key} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span dir="auto" title={name} className={`min-w-0 flex-1 truncate text-[15px] ${p.unread ? 'font-semibold' : 'font-medium'} text-foreground`}>{name}</span>
                      <span className={`shrink-0 whitespace-nowrap text-xs ${p.unread ? 'font-medium text-primary-600 dark:text-primary-400' : 'text-foreground-muted'}`}>{agoText(t, p.lastAt)}</span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5">
                      <span dir="auto" title={text} className={`min-w-0 flex-1 truncate text-[13px] ${p.unread ? 'text-foreground-secondary' : 'text-foreground-muted'}`}>{text}</span>
                      {p.unread > 0 && (
                        <span aria-label={t('support.inbox.unread', { count: p.unread })} className="flex h-5 min-w-5 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-primary-500 px-1.5 text-[11px] font-semibold text-white">
                          {p.unread > 99 ? '99+' : p.unread}
                        </span>
                      )}
                    </span>
                    <span className="mt-1 flex items-center gap-1.5">
                      {p.channels.map(c => {
                        const Icon = CHANNEL_ICON[c]
                        return (
                          <span key={c} role="img" aria-label={channelText(t, c)} title={channelText(t, c)} className={`inline-flex shrink-0 ${c === p.lastChannel ? 'text-foreground-secondary' : 'text-foreground-muted'}`}>
                            <Icon className="h-3 w-3" aria-hidden />
                          </span>
                        )
                      })}
                      {p.store && p.store !== name && <span dir="auto" title={p.store} className="min-w-0 truncate text-[11px] text-foreground-muted">{p.store}</span>}
                      {/* The store's name gives way first, then the assignee's; the badges stay whole. */}
                      <span className="ms-auto flex max-w-[65%] shrink-0 items-center gap-1.5">
                        {p.automated ? <span className="shrink-0"><Badge tone="blue">{t('support.views.automated')}</Badge></span> : p.takenOver ? <span className="shrink-0 text-[10px] text-foreground-muted">{t('teamWa.inbox.takenOver')}</span> : null}
                        <span className="shrink-0"><Badge tone={STATUS_TONE[p.status]}>{statusText(t, p.status)}</Badge></span>
                        <span title={who} className="min-w-0 truncate text-[10px] text-foreground-muted">{who}</span>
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
    <>
      <ChatAppShell
        open={!!selected}
        infoOpen={infoOpen}
        list={list}
        thread={selected && <PersonThread key={selected} id={selected} sent={sent} me={me} meName={meName} onChange={onChange} onClose={onClose} infoOpen={infoOpen} onToggleInfo={() => setInfoOpen(v => !v)} onOpenIncident={onOpenIncident} />}
        empty={<ChatEmptyState icon={<MessagesSquare className="h-8 w-8" aria-hidden />} title={t('support.title')} body={t('support.inbox.emptyBody')} />}
        info={selected && <PersonInfoPane key={selected} person={openPerson} onClose={() => setInfoOpen(false)} />}
      />
      {canWrite && (
        <NewConversation
          open={starting}
          onClose={() => setStarting(false)}
          onStarted={id => {
            open(id)
            setSent(n => n + 1)
            void loadFirst(true)
          }}
        />
      )}
    </>
  )
}
