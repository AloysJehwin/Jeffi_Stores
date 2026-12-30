'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bot, MessageCircle, MessagesSquare, Plus, Search, UserRound, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite, useHasScope } from '@/contexts/AdminScopesContext'
import PresenceBadge from '@/components/chat/PresenceBadge'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { ChatAppShell, ChatEmptyState, ChatListHeader } from '@/components/admin/chat-app/ChatAppShell'
import WaAvatar from '@/components/admin/whatsapp/app/avatar'
import { dayLabel, previewOf, sameDay, timeLabel } from '@/components/chat/format'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { withLiveWindow, type SupportChannel, type SupportEvent, type SupportSession } from '@/lib/support/types'
import SupportConversation, { CHANNEL_ICON, CHANNEL_LABEL } from './SupportConversation'
import NewChatPanel from './NewChatPanel'
import SupportInfoPane from './SupportInfoPane'
import { SessionRowsLoading } from './SupportInboxLoading'
import { useSupportBus } from './support-bus'
import { resetTemplateCache } from './templates'
import { WaActiveDot, WaActivity, WaWindowChip } from './WaStatus'

type Filter = 'needs_human' | 'approval' | 'mine' | 'ai' | 'open' | 'closed'
// i18n-keys: admin.customers.support.filter.*
// i18n-keys: admin.customers.support.channel.*
const TABS: Filter[] = ['needs_human', 'approval', 'mine', 'ai', 'open', 'closed']
const CHANNELS = ['', 'web', 'app', 'whatsapp', 'email'] as const

const needsHuman = (s: SupportSession) => s.status === 'open' && s.handler === 'human' && !s.assignedAdminId
const order = (a: SupportSession, b: SupportSession) =>
  Number(needsHuman(b)) - Number(needsHuman(a)) || (b.lastMessageAt ?? b.createdAt).localeCompare(a.lastMessageAt ?? a.createdAt)

function fits(s: SupportSession, f: Filter, me: string | null) {
  if (f === 'closed') return s.status === 'closed'
  if (s.status !== 'open') return false
  if (f === 'needs_human') return needsHuman(s)
  if (f === 'approval') return (s.approvals ?? 0) > 0
  if (f === 'mine') return !!me && s.assignedAdminId === me
  if (f === 'ai') return s.handler === 'ai'
  return true
}

const rowTime = (iso: string, timeZone?: string, country?: string) =>
  sameDay(iso, new Date().toISOString(), timeZone) ? timeLabel(iso, 'en', timeZone, country) : dayLabel(iso, undefined, 'en', undefined, timeZone, country)
const chip = (on: boolean) => `h-7 shrink-0 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors max-md:relative max-md:hit-44 ${on ? 'bg-primary-500/15 text-primary-700 dark:text-primary-300' : 'bg-surface-secondary text-foreground-secondary hover:bg-border-default/50'}`

const WIDE = '(min-width: 1400px)'
const isWide = () => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches

/** A small link in the list header when the store has its own WhatsApp number linked: those chats live on the WhatsApp page. */
function WhatsAppPageLink() {
  const t = useTranslations('admin.customers')
  const allowed = useHasScope('whatsapp:read')
  const [linked, setLinked] = useState(false)
  useEffect(() => {
    if (!allowed) return
    let dead = false
    fetch('/api/admin/whatsapp', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => !dead && setLinked(!!d?.connection?.connected))
      .catch(() => {})
    return () => {
      dead = true
    }
  }, [allowed])
  if (!allowed || !linked) return null
  return (
    <a
      href={ap('/admin/whatsapp')}
      aria-label={t('support.inbox.openWhatsApp')}
      title={t('support.inbox.openWhatsAppTitle')}
      className="flex h-control w-8 shrink-0 items-center justify-center rounded-full text-primary-600 hover:bg-surface-secondary max-md:relative max-md:hit-44 dark:text-primary-400"
    >
      <MessageCircle className="h-5 w-5" />
    </a>
  )
}

/** The support inbox: every conversation, the ones needing a person first, and the open one beside it. */
export default function SupportInbox({ initialId, initialFilter, me }: { initialId?: string | null; initialFilter?: Filter | null; me: string | null }) {
  const { timeZone, country } = useStoreConfig().region ?? {}
  // WhatsApp is off outside India: no link to it, no new chat by number, no WhatsApp channel.
  const isIndia = useStoreIsIndia()
  const t = useTranslations('admin.customers')
  const [filter, setFilter] = useState<Filter>(initialFilter ?? 'open')
  const [channel, setChannel] = useState<SupportChannel | ''>('')
  const [q, setQ] = useState('')
  const [sessions, setSessions] = useState<SupportSession[]>([])
  const [counts, setCounts] = useState<Partial<Record<Filter, number>>>({})
  const [selected, setSelected] = useState<string | null>(initialId ?? null)
  const [loading, setLoading] = useState(true)
  const [newChat, setNewChat] = useState(false)
  const [active, setActive] = useState<SupportSession | null>(null)
  const [infoOpen, setInfoOpen] = useState(() => !!initialId && isWide())
  const bus = useSupportBus()
  const canWrite = useCanWrite('customers')
  const [, tick] = useState(0)
  const selectedRef = useRef(selected)
  selectedRef.current = selected

  // Templates are fetched once per inbox visit.
  useEffect(() => {
    resetTemplateCache()
    return resetTemplateCache
  }, [])

  const load = useCallback(async () => {
    const sp = new URLSearchParams({ filter })
    if (channel) sp.set('channel', channel)
    if (q.trim()) sp.set('q', q.trim())
    const r = await fetch(`/api/admin/support/sessions?${sp}`).catch(() => null)
    if (r?.ok) {
      const d = await r.json()
      setSessions(d.sessions ?? [])
      setCounts(d.counts ?? {})
    }
    setLoading(false)
  }, [filter, channel, q])

  useEffect(() => {
    const timer = setTimeout(load, q ? 300 : 0)
    return () => clearTimeout(timer)
  }, [load, q])

  // Land on "Needs a person" when someone is waiting.
  const landed = useRef(false)
  useEffect(() => {
    if (landed.current || !counts.open) return
    landed.current = true
    if ((counts.needs_human ?? 0) > 0 && !initialId && !initialFilter) setFilter('needs_human')
  }, [counts, initialId, initialFilter])

  useEffect(() => {
    const timer = setInterval(() => tick(x => x + 1), 30_000)
    return () => clearInterval(timer)
  }, [])

  const refetchSoon = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scheduleReload = useCallback(() => {
    if (refetchSoon.current) clearTimeout(refetchSoon.current)
    refetchSoon.current = setTimeout(() => loadRef.current(), 800)
  }, [])
  const loadRef = useRef(load)
  loadRef.current = load

  const countsSoon = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scheduleCounts = () => {
    if (countsSoon.current) clearTimeout(countsSoon.current)
    countsSoon.current = setTimeout(() => loadRef.current(), 1500)
  }

  useEffect(() => {
    const es = new EventSource('/api/admin/support/stream', { withCredentials: true })
    es.onmessage = ev => {
      let e: SupportEvent | { kind: 'hello' }
      try {
        e = JSON.parse(ev.data)
      } catch {
        return
      }
      if (e.kind === 'hello') return
      if (e.kind === 'message') {
        const m = e.message
        let known = false
        setSessions(prev =>
          prev
            .map(s => {
              if (s.id !== e.sessionId) return s
              known = true
              return {
                ...withLiveWindow(s, m),
                lastMessageAt: m.at,
                lastMessage: { sender: m.sender, text: previewOf(m), at: m.at },
                unread: m.sender === 'customer' && selectedRef.current !== s.id ? s.unread + 1 : s.unread,
              }
            })
            .sort(order)
        )
        if (!known) scheduleReload()
      } else if (e.kind === 'session') {
        let known = false
        setSessions(prev =>
          prev
            .map(s => {
              if (s.id !== e.sessionId) return s
              known = true
              return { ...s, ...e.session }
            })
            .sort(order)
        )
        if (!known) scheduleReload()
        else scheduleCounts()
      } else if (e.kind === 'presence' && e.side === 'customer') {
        setSessions(prev => prev.map(s => (s.id === e.sessionId ? { ...s, customerLastSeenAt: e.lastSeenAt } : s)))
      }
    }
    return () => es.close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const pick = (id: string | null) => {
    setSelected(id)
    setInfoOpen(!!id && isWide())
    if (!id) setActive(null)
    else setActive(a => (a?.id === id ? a : sessions.find(s => s.id === id) ?? null))
    if (id) setSessions(prev => prev.map(s => (s.id === id ? { ...s, unread: 0 } : s)))
    const url = new URL(window.location.href)
    if (id) url.searchParams.set('s', id)
    else url.searchParams.delete('s')
    window.history.replaceState(null, '', url)
  }

  const onSession = useCallback((s: SupportSession) => {
    setActive(s)
    setSessions(prev => {
      const i = prev.findIndex(x => x.id === s.id)
      if (i < 0) return prev
      const next = prev.slice()
      next[i] = { ...next[i], ...s, unread: 0, lastMessage: next[i].lastMessage }
      return next.sort(order)
    })
  }, [])

  const visible = useMemo(() => sessions.filter(s => fits(s, filter, me) || s.id === selected), [sessions, filter, me, selected])

  const list = (
    <>
      <ChatListHeader
        title={t('support.title')}
        subtitle={(counts.open ?? 0) > 0 ? t('support.inbox.openCount', { count: counts.open!, n: counts.open! }) : t('support.inbox.subtitle')}
        primary={
          canWrite &&
          isIndia && (
            <button
              type="button"
              onClick={() => setNewChat(v => !v)}
              aria-pressed={newChat}
              aria-label={t('support.newChat.title')}
              title={t('support.newChat.title')}
              data-tour="support.newChat"
              className={`flex h-control w-8 max-md:w-control shrink-0 items-center justify-center rounded-full max-md:relative max-md:hit-44 ${newChat ? 'bg-primary-500 text-white' : 'bg-primary-500/10 text-primary-700 hover:bg-primary-500/20 dark:text-primary-300'}`}
            >
              <Plus className="h-5 w-5" />
            </button>
          )
        }
        actions={
          <>
            {isIndia && <WhatsAppPageLink />}
            <ExportButton exportKey="support.tickets" query={`q=${encodeURIComponent(q.trim())}`} filters={{ views: [filter], channels: channel ? [channel] : Object.keys(CHANNEL_LABEL) }} />
          </>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col bg-surface">
        <div className="space-y-2 px-3 pb-2 pt-2.5">
          <div data-tour="support.search" className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
            <input
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder={t('support.inbox.searchPlaceholder')}
              aria-label={t('support.inbox.search')}
              className="h-9 max-md:h-control w-full rounded-lg bg-surface-secondary ps-9 pe-8 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400"
            />
            {q && (
              <button type="button" aria-label={t('support.inbox.clearSearch')} onClick={() => setQ('')} className="hit-44 absolute end-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-foreground-muted hover:bg-border-default/60">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {/* On phones the views and the channels share one line that scrolls sideways. */}
          <div className="max-md:-mx-3 max-md:flex max-md:gap-3 max-md:overflow-x-auto max-md:px-3 max-md:py-2 md:space-y-2">
          <div data-tour="support.filters" className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5 max-md:m-0 max-md:shrink-0 max-md:overflow-visible max-md:p-0" role="group" aria-label={t('support.inbox.filterConversations')}>
            {TABS.map(key => (
              <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`${chip(filter === key)} inline-flex items-center`}>
                {t(`support.filter.${key}`)}
                {key !== 'closed' && (counts[key] ?? 0) > 0 && (
                  <span className={`ms-1.5 rounded-full px-1.5 text-[10px] font-bold tabular-nums ${key === 'needs_human' || key === 'approval' ? 'bg-red-500 text-white' : filter === key ? 'bg-primary-500/20' : 'bg-surface text-foreground-muted'}`}>{counts[key]}</span>
                )}
              </button>
            ))}
          </div>
          <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5 max-md:m-0 max-md:shrink-0 max-md:overflow-visible max-md:border-s max-md:border-border-default max-md:p-0 max-md:ps-3" role="group" aria-label={t('support.inbox.filterByChannel')}>
            {(isIndia ? CHANNELS : CHANNELS.filter(c => c !== 'whatsapp')).map(c => (
              <button key={c || 'all'} type="button" aria-pressed={channel === c} onClick={() => setChannel(c)} className={chip(channel === c)}>
                {t(`support.channel.${c || 'all'}`)}
              </button>
            ))}
          </div>
          </div>
        </div>
        {newChat && (
          <NewChatPanel
            onClose={() => setNewChat(false)}
            onCreated={id => {
              setNewChat(false)
              setFilter('open')
              pick(id)
              load()
            }}
          />
        )}
        <ul data-tour="support.list" className="min-h-0 flex-1 overflow-y-auto border-t border-border-default">
          {loading && <SessionRowsLoading />}
          {!loading && visible.length === 0 && (
            <li className="p-8 text-center text-sm text-foreground-muted">
              <MessagesSquare className="mx-auto mb-2 h-6 w-6 opacity-50" />
              {t('support.inbox.empty')}
            </li>
          )}
          {visible.map(s => {
            const Icon = CHANNEL_ICON[s.channel]
            const who = s.lastMessage?.sender
            const preview = (text: string) =>
              who === 'admin'
                ? s.assignedAdminId === me ? t('support.inbox.previewYou', { text }) : `${s.adminName ?? t('support.sender.agent')}: ${text}`
                : who === 'ai' || who === 'bot' ? t('support.inbox.previewAssistant', { text }) : text
            const last = s.lastMessage ? preview(s.lastMessage.text) : null
            const at = s.lastMessageAt ?? s.createdAt
            const isWa = s.channel === 'whatsapp'
            // Presence needs an account (or an earlier chat on the site) to hang on.
            const present = !isWa && !!(s.customer.id || s.customerLastSeenAt)
            return (
              <li key={s.id} className={`border-b border-border-default/40 ${selected === s.id ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}>
                <button type="button" onClick={() => pick(s.id)} aria-current={selected === s.id ? 'true' : undefined} className="flex w-full items-center gap-3 px-3 py-2.5 max-md:min-h-control text-start">
                  <span className="relative shrink-0">
                    <WaAvatar name={s.customer.name} colorKey={s.customer.phone ?? s.customer.id ?? s.id} size="md" />
                    <span className="absolute -bottom-0.5 -end-0.5">
                      {isWa && <WaActiveDot expiresAt={s.waWindowExpiresAt} />}
                      {present && <PresenceBadge compact lastSeenAt={s.customerLastSeenAt} />}
                    </span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span title={s.customer.name} className={`min-w-0 truncate text-[15px] ${s.unread ? 'font-semibold text-foreground' : 'font-medium text-foreground'}`}>{s.customer.name}</span>
                      <Icon className="h-3 w-3 shrink-0 self-center text-foreground-muted" aria-label={t(`support.channel.${s.channel}`)} />
                      <span className={`ms-auto shrink-0 whitespace-nowrap text-xs ${s.unread ? 'font-medium text-primary-600 dark:text-primary-400' : 'text-foreground-muted'}`}>{rowTime(at, timeZone, country)}</span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5">
                      <span title={last ?? undefined} className={`min-w-0 flex-1 truncate text-[13px] ${s.unread ? 'text-foreground-secondary' : 'text-foreground-muted'}`}>{last ?? t('support.noMessages')}</span>
                      {s.unread > 0 && (
                        <span aria-label={t('support.inbox.unread', { count: s.unread, n: s.unread })} className="flex h-5 min-w-5 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-primary-500 px-1.5 text-[11px] font-semibold text-white">
                          {s.unread}
                        </span>
                      )}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      {needsHuman(s) ? (
                        <span className="whitespace-nowrap rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-600 dark:bg-red-900/20 dark:text-red-400">{t('support.filter.needs_human')}</span>
                      ) : s.status === 'closed' ? (
                        <span className="text-[10px] text-foreground-muted">{t('support.filter.closed')}</span>
                      ) : s.handler === 'ai' ? (
                        <span className="inline-flex items-center gap-0.5 whitespace-nowrap text-[10px] text-violet-600 dark:text-violet-400">
                          <Bot className="h-3 w-3" /> {t('support.sender.assistant')}
                        </span>
                      ) : (
                        <span className="inline-flex min-w-0 items-center gap-0.5 text-[10px] text-emerald-600 dark:text-emerald-400">
                          <UserRound className="h-3 w-3 shrink-0" /> <span className="truncate">{s.assignedAdminId === me ? t('support.sender.you') : s.adminName ?? t('support.sender.agent')}</span>
                        </span>
                      )}
                      {(s.approvals ?? 0) > 0 && (
                        <span className="whitespace-nowrap rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-900/20 dark:text-amber-400">{t('support.filter.approval')}</span>
                      )}
                      {present && <PresenceBadge lastSeenAt={s.customerLastSeenAt} />}
                      {isWa && (
                        <>
                          <WaActivity expiresAt={s.waWindowExpiresAt} />
                          <WaWindowChip short expiresAt={s.waWindowExpiresAt} />
                        </>
                      )}
                      {s.ticket && <span className="truncate font-mono text-[10px] text-foreground-muted">{s.ticket}</span>}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )

  return (
    <ChatAppShell
      open={!!selected}
      infoOpen={infoOpen}
      list={list}
      thread={
        selected && (
          <SupportConversation
            key={selected}
            sessionId={selected}
            bus={bus}
            onSession={onSession}
            onBack={() => pick(null)}
            onToggleInfo={() => setInfoOpen(v => !v)}
            infoOpen={infoOpen}
          />
        )
      }
      empty={
        <ChatEmptyState
          icon={<MessagesSquare className="h-8 w-8" />}
          title={t('support.inbox.emptyTitle')}
          body={t('support.inbox.emptyBody')}
        />
      }
      info={active && active.id === selected ? <SupportInfoPane key={active.id} session={active} bus={bus} onClose={() => setInfoOpen(false)} /> : undefined}
    />
  )
}
