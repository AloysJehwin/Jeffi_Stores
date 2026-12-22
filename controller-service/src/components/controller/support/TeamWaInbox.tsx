'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { MessageCircle, MessagesSquare, Search, Users, X } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import { ChatAppShell, ChatEmptyState, ChatListHeader } from '@/components/admin/chat-app/ChatAppShell'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import { InfiniteFooter, type InfiniteControl } from '@/components/admin/kit/infinite'
import type { Tone } from '@/components/admin/kit/tones'
import { TEAM_WA_BASE, TEAM_WA_VIEWS, teamWaName, type TeamWaContactPane, type TeamWaConversation, type TeamWaNumberStatus, type TeamWaStatus, type TeamWaView } from '@controller/lib/team-whatsapp/types'
import TeamWaThread from './TeamWaThread'
import TeamWaContact from './TeamWaContact'
import { agoText } from './text'

export const TEAM_STATUS_TONE: Record<TeamWaStatus, Tone> = { open: 'green', pending: 'amber', resolved: 'muted' }
const POLL_MS = 20_000
const WIDE = '(min-width: 1400px)'
const isWide = () => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches
const chip = (on: boolean) =>
  `h-7 shrink-0 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors inline-flex items-center gap-1 ${on ? 'bg-primary-500/15 text-primary-700 dark:text-primary-300' : 'bg-surface-secondary text-foreground-secondary hover:bg-border-default/50'}`

type ListResponse = { conversations: TeamWaConversation[]; nextCursor: string | null; counts: Partial<Record<TeamWaView, number>> }

// i18n-keys: controller.console.teamWa.views.*
// i18n-keys: controller.console.teamWa.status.*

/** Team WhatsApp in Support: one timeline per lead on the Team number (workflow and AI sends, their replies, the team's
 *  messages, AI calls), where a team member takes a lead over from the workflow and hands it back. */
export default function TeamWaInbox({ me, meName, initialId }: { me: string | null; meName: string | null; initialId?: string | null }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [number, setNumber] = useState<TeamWaNumberStatus | null>(null)
  const [view, setView] = useState<TeamWaView>(initialId ? 'all' : 'open')
  const [q, setQ] = useState('')
  const [dq, setDq] = useState('')
  const [rows, setRows] = useState<TeamWaConversation[]>([])
  const [counts, setCounts] = useState<ListResponse['counts']>({})
  const [next, setNext] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<'first' | 'more' | null>(null)
  const [selected, setSelected] = useState<string | null>(initialId ?? null)
  const [infoOpen, setInfoOpen] = useState(false)
  // The open chat and its outreach contact, as the thread last loaded them (undefined: not yet).
  const [openConv, setOpenConv] = useState<TeamWaConversation | null>(null)
  const [contact, setContact] = useState<TeamWaContactPane | null | undefined>(undefined)
  const extra = useRef(false)

  useEffect(() => {
    void fetch(`${TEAM_WA_BASE}/status`)
      .then(r => (r.ok ? (r.json() as Promise<TeamWaNumberStatus>) : null))
      .catch(() => null)
      .then(s => setNumber(s ?? { bound: false, number: null, provider: null, pending: false, bindHref: '/providers/numbers#team' }))
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => setDq(q.trim()), q ? 300 : 0)
    return () => clearTimeout(timer)
  }, [q])

  const url = useCallback(
    (cursor?: string | null) => {
      const sp = new URLSearchParams({ view })
      if (dq) sp.set('q', dq)
      if (cursor) sp.set('cursor', cursor)
      return `${TEAM_WA_BASE}/conversations?${sp}`
    },
    [view, dq]
  )

  const loadFirst = useCallback(
    async (quiet = false) => {
      const r = await fetch(url()).catch(() => null)
      if (!r?.ok) {
        if (!quiet) setError('first')
        setLoading(false)
        return
      }
      const d = (await r.json()) as ListResponse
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

  const loadMore = useCallback(async () => {
    if (!next || loadingMore) return
    setLoadingMore(true)
    const r = await fetch(url(next)).catch(() => null)
    if (r?.ok) {
      const d = (await r.json()) as ListResponse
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
    setContact(undefined)
    setInfoOpen(!!id && isWide())
    if (id) setRows(prev => prev.map(c => (c.id === id ? { ...c, unread: 0 } : c)))
    const u = new URL(window.location.href)
    if (id) u.searchParams.set('c', id)
    else u.searchParams.delete('c')
    window.history.replaceState(null, '', u)
  }

  const onChange = useCallback((c: TeamWaConversation, pane?: TeamWaContactPane | null) => {
    setOpenConv(c)
    if (pane !== undefined) setContact(pane)
    setRows(prev => prev.map(x => (x.id === c.id ? { ...x, ...c, unread: 0 } : x)))
  }, [])
  const onClose = useCallback(() => pick(null), [])

  const errorText = error ? (error === 'more' ? t('teamWa.inbox.loadMoreError') : t('teamWa.inbox.loadError')) : null
  const control: InfiniteControl = { hasMore: !!next, loadingMore, error: rows.length ? errorText : null, loadMore, retry: loadMore, auto: true }

  const noNumber = number && !number.bound
  const list = (
    <>
      <ChatListHeader
        avatar={<span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-500/15 text-primary-700 dark:text-primary-300"><Users className="h-5 w-5" /></span>}
        title={t('teamWa.inbox.title')}
        subtitle={number?.bound ? (number.pending ? t('teamWa.inbox.numberPending', { number: number.number ?? '' }) : t('teamWa.inbox.numberLine', { number: number.number ?? '' })) : t('teamWa.inbox.subtitle', { count: counts.open ?? 0 })}
      />
      {noNumber && (
        <div role="status" className="shrink-0 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          <p>{t('teamWa.inbox.noNumber')}</p>
          <Link href={number.bindHref} className="mt-1 inline-block font-medium text-primary-600 hover:underline dark:text-primary-400">
            {t('teamWa.inbox.bindNumber')}
          </Link>
        </div>
      )}
      <div className="shrink-0 space-y-2 border-b border-border-default p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            aria-label={t('teamWa.inbox.search')}
            placeholder={t('teamWa.inbox.searchPlaceholder')}
            className="h-9 w-full rounded-lg bg-surface-secondary pl-9 pr-8 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-500/40"
          />
          {q && (
            <button type="button" aria-label={t('teamWa.inbox.clearSearch')} onClick={() => setQ('')} className="max-md:hit-44 absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-foreground-muted hover:bg-border-default/60">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5" role="group" aria-label={t('teamWa.inbox.filterViews')}>
          {TEAM_WA_VIEWS.filter(v => v !== 'mine' || me).map(v => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={chip(view === v)}>
              {t(`teamWa.views.${v}`)}
              {(counts[v] ?? 0) > 0 && <span className="rounded-full bg-surface px-1.5 text-[10px] font-bold text-foreground-muted">{counts[v]}</span>}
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
            {t('teamWa.inbox.empty')}
          </p>
        )}
        <ul>
          {rows.map(c => {
            const name = teamWaName(c)
            const who = c.assigneeId ? (c.assigneeId === me ? t('support.you') : c.assigneeName ?? t('support.teammate')) : c.assigneeRole ? t(`roles.${c.assigneeRole}`) : t('support.unassigned')
            return (
              <li key={c.id} className={`border-b border-border-default/40 ${selected === c.id ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}>
                <button type="button" onClick={() => pick(c.id)} aria-current={selected === c.id ? 'true' : undefined} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
                  <WaAvatar name={name} colorKey={c.contactId ?? c.id} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span title={name} className={`min-w-0 flex-1 truncate text-[15px] ${c.unread ? 'font-semibold' : 'font-medium'} text-foreground`}>{name}</span>
                      <span className={`shrink-0 whitespace-nowrap text-xs ${c.unread ? 'font-medium text-primary-600 dark:text-primary-400' : 'text-foreground-muted'}`}>{agoText(t, c.lastMessageAt ?? c.createdAt)}</span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5">
                      <span title={c.lastPreview ?? undefined} className={`min-w-0 flex-1 truncate text-[13px] ${c.unread ? 'text-foreground-secondary' : 'text-foreground-muted'}`}>{c.lastPreview ?? t('teamWa.inbox.noMessages')}</span>
                      {c.unread > 0 && (
                        <span aria-label={t('support.inbox.unread', { count: c.unread })} className="flex h-5 min-w-5 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-primary-500 px-1.5 text-[11px] font-semibold text-white">
                          {c.unread > 99 ? '99+' : c.unread}
                        </span>
                      )}
                    </span>
                    <span className="mt-1 flex items-center gap-1.5">
                      <MessageCircle className="h-3 w-3 shrink-0 text-foreground-muted" aria-hidden />
                      {(c.takenOverAt || c.handoffAt) && <span className="min-w-0 truncate text-[11px] text-foreground-muted">{c.takenOverAt ? t('teamWa.inbox.takenOver') : t('teamWa.inbox.handedOff')}</span>}
                      <span className="ml-auto flex min-w-0 items-center gap-1.5">
                        <Badge tone={TEAM_STATUS_TONE[c.status]}>{t(`teamWa.status.${c.status}`)}</Badge>
                        <span title={who} className="min-w-0 truncate text-[10px] text-foreground-muted">{who}</span>
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        <InfiniteFooter shown={rows.length} control={control} noun={t('teamWa.inbox.noun')} />
      </div>
    </>
  )

  return (
    <ChatAppShell
      open={!!selected}
      infoOpen={infoOpen}
      list={list}
      thread={selected && <TeamWaThread key={selected} conversationId={selected} me={me} meName={meName} onChange={onChange} onClose={onClose} infoOpen={infoOpen} onToggleInfo={() => setInfoOpen(v => !v)} />}
      empty={<ChatEmptyState icon={<Users className="h-8 w-8" />} title={t('teamWa.inbox.emptyTitle')} body={t('teamWa.inbox.emptyBody')} />}
      info={selected && <TeamWaContact key={selected} conv={openConv} contact={contact} onClose={() => setInfoOpen(false)} />}
    />
  )
}
