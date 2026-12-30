'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Archive, ArchiveRestore, Bell, CheckCheck, MailOpen, MoreHorizontal, Paperclip, Pin, PinOff, Plus, Search, Smartphone, Tag, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import AssignMenu from '@/components/admin/support/AssignMenu'
import NewChatPanel from '@/components/admin/support/NewChatPanel'
import { WaActiveDot, WaActivity, WaWindowChip } from '@/components/admin/support/WaStatus'
import { OpsApiProvider, WHATSAPP_API } from '@/components/admin/support/ops-api'
import { dayLabel, sameDay, timeLabel } from '@/components/chat/format'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { WaChatFilter, WaChatList } from '@/lib/support/inbox-types'
import { isPhoneOnlyText } from '@/lib/support/phone-only'
import { withLiveWindow, type SupportEvent, type SupportSession } from '@/lib/support/types'
import { useUnreadTitle, useWaAlerts } from './alerts/useWaAlerts'
import MuteToggle from './alerts/MuteToggle'
import { chatTitle, waApi } from './api'
import WaAvatar, { initialsOf } from './avatar'
import { useWaApp } from './context'
import { focusMessage } from './focus-store'
import { useWaEvents, useWaReconnect } from './events'
import LabelEditor from './LabelEditor'
import Highlight from './Highlight'
import Popover from '@/components/ui/Popover'

// i18n-keys: admin.customers.waApp.list.filter.*
const FILTERS: WaChatFilter[] = ['all', 'unread', 'mine', 'unassigned', 'archived']
const PAGE = 40

const lastAt = (c: SupportSession) => c.lastMessageAt ?? c.createdAt
/** Pinned first, then the latest message (the server's order). */
const sortRows = (rows: SupportSession[]) =>
  [...rows].sort((a, b) => Number(!!b.pinnedAt) - Number(!!a.pinnedAt) || (a.pinnedAt && b.pinnedAt ? b.pinnedAt.localeCompare(a.pinnedAt) : lastAt(b).localeCompare(lastAt(a))))

function fits(c: SupportSession, filter: WaChatFilter, label: string | null, me: string) {
  if (label && !(c.labels ?? []).includes(label)) return false
  if (filter === 'archived') return !!c.archivedAt
  if (c.archivedAt) return false
  if (filter === 'unread') return c.unread > 0 || !!c.markedUnread
  if (filter === 'mine') return c.assignedAdminId === me
  if (filter === 'unassigned') return !c.assignedAdminId
  return true
}

const rowTime = (iso: string | null, timeZone?: string, country?: string) =>
  !iso ? '' : sameDay(iso, new Date().toISOString(), timeZone) ? timeLabel(iso, 'en', timeZone, country) : dayLabel(iso, undefined, 'en', undefined, timeZone, country)

function Preview({ c, q }: { c: SupportSession; q: string }) {
  const t = useTranslations('admin.customers')
  if (q && c.searchHit) return <Highlight text={c.searchHit.snippet} q={q} />
  const m = c.lastMessage
  if (!m) return <span className="italic">{t('waApp.list.noMessages')}</span>
  const ai = m.sender === 'ai' || m.sender === 'bot'
  return (
    <>
      {m.sender === 'admin' ? t('waApp.list.youPrefix') : ai ? t('waApp.list.aiPrefix') : ''}
      {isPhoneOnlyText(m.text) ? (
        <>
          <Smartphone className="me-0.5 inline h-3.5 w-3.5 align-[-2px]" aria-hidden />
          {t('waApp.list.phoneOnly')}
        </>
      ) : m.text || (
        <>
          <Paperclip className="me-0.5 inline h-3.5 w-3.5 align-[-2px]" />
          {t('waApp.attachment')}
        </>
      )}
    </>
  )
}

interface RowProps {
  c: SupportSession
  q: string
  selected: boolean
  canWrite: boolean
  me: string
  labels: string[]
  onSelect: () => void
  onPatch: (id: string, body: Record<string, unknown>) => Promise<void>
  onRead: (id: string) => Promise<void>
  onSession: (s: SupportSession) => void
}

function ChatRow({ c, q, selected, canWrite, me, labels, onSelect, onPatch, onRead, onSession }: RowProps) {
  const { timeZone, country } = useStoreConfig().region ?? {}
  const t = useTranslations('admin.customers')
  const [menu, setMenu] = useState<null | 'main' | 'labels'>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  const title = chatTitle(c, t('waApp.unknownContact'))
  const unread = c.unread > 0 || !!c.markedUnread
  const due = c.reminder && new Date(c.reminder.at).getTime() <= Date.now()
  const act = async (fn: () => Promise<void>) => {
    setMenu(null)
    await fn()
  }
  const item = 'flex w-full items-center gap-2 px-3 py-2 max-md:min-h-11 text-start text-sm text-foreground hover:bg-surface-secondary'

  return (
    <li className={`group relative border-b border-border-default/40 ${selected ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}>
      <button type="button" onClick={() => {
          onSelect()
          if (q && c.searchHit) focusMessage({ chatId: c.id, messageId: c.searchHit.messageId })
        }} aria-current={selected ? 'true' : undefined} className="flex w-full items-center gap-3 px-3 py-2.5 max-md:min-h-control text-start">
        <span className="relative shrink-0">
          <WaAvatar name={title} colorKey={c.customer.phone ?? c.id} />
          <span className="absolute -bottom-0.5 -end-0.5">
            <WaActiveDot expiresAt={c.waWindowExpiresAt} />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className={`min-w-0 flex-1 truncate text-[15px] ${unread ? 'font-semibold text-foreground' : 'font-medium text-foreground'}`}>{title}</span>
            <span className={`shrink-0 text-xs ${unread ? 'font-medium text-primary-600 dark:text-primary-400' : 'text-foreground-muted'}`}>{rowTime(c.lastMessageAt, timeZone, country)}</span>
          </span>
          <span className="mt-0.5 flex items-center gap-1.5">
            <span className={`min-w-0 flex-1 truncate text-[13px] ${unread ? 'text-foreground-secondary' : 'text-foreground-muted'}`}>
              <Preview c={c} q={q} />
            </span>
            {c.assignedAdminId && (
              <span title={c.assignedAdminId === me ? t('waApp.list.assignedYou') : c.adminName != null ? t('waApp.list.assignedTo', { name: c.adminName }) : t('waApp.list.assignedAgent')} className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-surface-secondary px-1 text-[10px] font-semibold text-foreground-secondary ring-1 ring-border-default whitespace-nowrap">
                {c.assignedAdminId === me ? t('waApp.list.me') : initialsOf(c.adminName)}
              </span>
            )}
            {c.reminder && <Bell aria-label={due ? t('waApp.list.reminderDue') : t('waApp.list.reminderSet')} className={`h-3.5 w-3.5 shrink-0 ${due ? 'fill-amber-400 text-amber-500' : 'text-foreground-muted'}`} />}
            {c.pinnedAt && <Pin aria-label={t('waApp.list.pinned')} className="h-3.5 w-3.5 shrink-0 -rotate-45 text-foreground-muted" />}
            {unread && (
              <span aria-label={c.unread > 0 ? t('waApp.list.unread', { count: c.unread, n: formatNumber(c.unread) }) : t('waApp.list.markedUnread')} className={`flex shrink-0 items-center justify-center rounded-full bg-primary-500 text-[11px] font-semibold text-white whitespace-nowrap ${c.unread > 0 ? 'h-5 min-w-5 px-1.5' : 'h-2.5 w-2.5'}`}>
                {c.unread === 0 ? '' : c.unread > 99 ? '99+' : c.unread}
              </span>
            )}
          </span>
          {/* Right padding clears the "…" button. */}
          <span className={`mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 ${canWrite ? 'pe-7' : ''}`}>
            <WaActivity expiresAt={c.waWindowExpiresAt} />
            <WaWindowChip short expiresAt={c.waWindowExpiresAt} />
            {c.blocked && <span className="rounded bg-red-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-red-600 dark:text-red-400">{t('waApp.list.blocked')}</span>}
          </span>
        </span>
      </button>
      {canWrite && (
        <div className="absolute bottom-2.5 end-2">
          <button
            ref={trigger}
            type="button"
            aria-label={t('waApp.list.actionsFor', { name: title })}
            aria-haspopup="menu"
            aria-expanded={!!menu}
            onClick={() => setMenu(m => (m ? null : 'main'))}
            className={`flex h-6 w-6 max-md:relative max-md:hit-44 items-center justify-center rounded-full bg-surface-elevated text-foreground-secondary shadow ring-1 ring-border-default hover:bg-surface-secondary focus:opacity-100 [@media(hover:none)]:opacity-100 ${menu ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
          {menu && (
            <Popover open anchor={trigger} placement="bottom-end" onDismiss={() => setMenu(null)} role="menu" aria-label={t('waApp.list.chatActions')} className="w-60 rounded-xl border border-border-default bg-surface-elevated py-1 shadow-xl">
              {menu === 'main' ? (
                <>
                  <button type="button" role="menuitem" className={item} onClick={() => act(() => onPatch(c.id, { pinned: !c.pinnedAt }))}>
                    {c.pinnedAt ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />} {c.pinnedAt ? t('waApp.list.unpin') : t('waApp.list.pin')}
                  </button>
                  <button type="button" role="menuitem" className={item} onClick={() => act(() => onPatch(c.id, { archived: !c.archivedAt }))}>
                    {c.archivedAt ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />} {c.archivedAt ? t('waApp.list.unarchive') : t('waApp.list.archive')}
                  </button>
                  {unread ? (
                    <button type="button" role="menuitem" className={item} onClick={() => act(() => onRead(c.id))}>
                      <CheckCheck className="h-4 w-4" /> {t('waApp.list.markRead')}
                    </button>
                  ) : (
                    <button type="button" role="menuitem" className={item} onClick={() => act(() => onPatch(c.id, { unread: true }))}>
                      <MailOpen className="h-4 w-4" /> {t('waApp.list.markUnread')}
                    </button>
                  )}
                  <button type="button" role="menuitem" className={item} onClick={() => setMenu('labels')}>
                    <Tag className="h-4 w-4" /> {c.labels?.length ? t('waApp.list.labelsCount', { count: c.labels.length }) : t('waApp.labels.title')}
                  </button>
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm text-foreground">
                    <span>{t('waApp.list.assign')}</span>
                    <OpsApiProvider value={WHATSAPP_API}>
                      <AssignMenu session={c} me={me} canWrite onAssigned={s => (setMenu(null), onSession(s))} />
                    </OpsApiProvider>
                  </div>
                </>
              ) : (
                <div className="px-3 py-2">
                  <p className="mb-2 text-xs font-semibold text-foreground-secondary">{t('waApp.labels.title')}</p>
                  <LabelEditor labels={c.labels ?? []} suggestions={labels} onChange={next => onPatch(c.id, { labels: next })} />
                  <button type="button" className="mt-3 text-xs font-medium text-primary-600 hover:underline dark:text-primary-400" onClick={() => setMenu(null)}>{t('waApp.done')}</button>
                </div>
              )}
            </Popover>
          )}
        </div>
      )}
    </li>
  )
}

/** The chat list column: search, filter + label chips with counts, rows with a "…" menu, infinite scroll, live updates. */
export default function ChatList({ selectedId, onSelect, externalChat }: { selectedId: string | null; onSelect: (c: SupportSession) => void; externalChat?: SupportSession | null }) {
  const t = useTranslations('admin.customers')
  const { me } = useWaApp()
  const toast = useActionToast()
  const canWrite = useCanWrite('whatsapp')
  const [filter, setFilter] = useState<WaChatFilter>('all')
  const [label, setLabel] = useState<string | null>(null)
  const [qInput, setQInput] = useState('')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<SupportSession[]>([])
  const [counts, setCounts] = useState<Record<WaChatFilter, number>>({ all: 0, unread: 0, mine: 0, unassigned: 0, archived: 0 })
  const [labels, setLabels] = useState<string[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [more, setMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [newChat, setNewChat] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const sentinel = useRef<HTMLDivElement>(null)
  const seq = useRef(0)
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const selectedRef = useRef(selectedId)
  selectedRef.current = selectedId
  const query = useRef({ filter, label, q })
  query.current = { filter, label, q }

  useEffect(() => {
    const timer = setTimeout(() => setQ(qInput.trim()), 300)
    return () => clearTimeout(timer)
  }, [qInput])

  const url = useCallback((cur: string | null, limit = PAGE) => {
    const { filter: f, label: l, q: s } = query.current
    const sp = new URLSearchParams({ filter: f, limit: String(limit) })
    if (l) sp.set('label', l)
    if (s) sp.set('q', s)
    if (cur) sp.set('cursor', cur)
    return `chats?${sp}`
  }, [])

  const load = useCallback(async () => {
    const mine = ++seq.current
    setLoading(true)
    const r = await waApi<WaChatList>(url(null))
    if (mine !== seq.current) return
    setLoading(false)
    if (!r.ok) return void setError(r.error)
    setError(null)
    setRows(r.data.chats ?? [])
    setCounts(r.data.counts)
    setLabels(r.data.labels ?? [])
    setCursor(r.data.nextCursor ?? null)
  }, [url])

  useEffect(() => {
    void load()
  }, [load, filter, label, q])
  useWaReconnect(() => void load())

  const loadMore = useCallback(async () => {
    if (!cursor || more || loading) return
    const mine = seq.current
    setMore(true)
    const r = await waApi<WaChatList>(url(cursor))
    setMore(false)
    if (mine !== seq.current) return
    if (!r.ok) return void toast.error(r.error ?? t('waApp.list.loadMoreFailed'))
    setRows(prev => [...prev, ...(r.data.chats ?? []).filter(c => !prev.some(p => p.id === c.id))])
    setCursor(r.data.nextCursor ?? null)
  }, [cursor, more, loading, url, toast, t])

  useEffect(() => {
    const el = sentinel.current
    if (!el || !cursor || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(es => es[0]?.isIntersecting && void loadMore(), { root: scroller.current, rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [cursor, loadMore])

  // Counts and label chips drift as events arrive; one cheap request, at most every 1.5 s.
  const countsTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (countsTimer.current && clearTimeout(countsTimer.current)), [])
  const refreshCounts = useCallback(() => {
    if (countsTimer.current) clearTimeout(countsTimer.current)
    countsTimer.current = setTimeout(async () => {
      const r = await waApi<WaChatList>('chats?filter=all&limit=1')
      if (r.ok) {
        setCounts(r.data.counts)
        setLabels(r.data.labels ?? [])
      }
    }, 1500)
  }, [])

  /** Merge a chat (or a partial) into the rows; drop it when it no longer fits the open filter (unless it is open). */
  const upsert = useCallback(
    (c: Partial<SupportSession> & { id: string }, opts: { insert?: boolean } = {}) => {
      setRows(prev => {
        const i = prev.findIndex(r => r.id === c.id)
        if (i < 0) {
          if (!opts.insert) return prev
          const full = c as SupportSession
          return query.current.q || !fits(full, query.current.filter, query.current.label, me.adminId) ? prev : sortRows([full, ...prev])
        }
        const next = { ...prev[i], ...c }
        const out = [...prev]
        if (!fits(next, query.current.filter, query.current.label, me.adminId) && next.id !== selectedRef.current && !query.current.q) out.splice(i, 1)
        else out[i] = next
        return sortRows(out)
      })
    },
    [me.adminId]
  )

  useEffect(() => {
    if (externalChat) upsert(externalChat, { insert: true })
  }, [externalChat, upsert])

  const fetchUnknown = useCallback(
    async (id: string) => {
      const r = await waApi<{ chat: SupportSession }>(`chats/${id}`)
      if (r.ok && r.data.chat) upsert(r.data.chat, { insert: true })
    },
    [upsert]
  )

  const openById = useCallback(
    async (id: string) => {
      const row = rowsRef.current.find(r => r.id === id)
      if (row) return onSelect(row)
      const r = await waApi<{ chat: SupportSession }>(`chats/${id}`)
      if (r.ok && r.data.chat) onSelect(r.data.chat)
    },
    [onSelect]
  )
  useWaAlerts({ selectedId, getChat: id => rowsRef.current.find(r => r.id === id), openChat: id => void openById(id) })
  useUnreadTitle(counts.unread)

  useWaEvents((e: SupportEvent) => {
    if (e.kind === 'message') {
      const m = e.message
      if (!rowsRef.current.some(r => r.id === e.sessionId)) void fetchUnknown(e.sessionId)
      setRows(prev => {
        const i = prev.findIndex(r => r.id === e.sessionId)
        if (i < 0) return prev
        const r = prev[i]
        const fromCustomer = m.sender === 'customer'
        const next: SupportSession = {
          ...withLiveWindow(r, m),
          lastMessage: { sender: m.sender, text: m.text, at: m.at },
          lastMessageAt: m.at,
          unread: fromCustomer && e.sessionId !== selectedRef.current ? r.unread + 1 : r.unread,
        }
        return sortRows([next, ...prev.filter((_, j) => j !== i)])
      })
      refreshCounts()
    } else if (e.kind === 'session') {
      // Unarchived (the server does it on inbound): pull it into the list if it is not there.
      if (e.session.archivedAt === null && !rowsRef.current.some(r => r.id === e.sessionId)) void fetchUnknown(e.sessionId)
      else upsert(e.session)
      refreshCounts()
    } else if (e.kind === 'message_update' && e.error) {
      refreshCounts()
    }
  })

  const patch = useCallback(
    async (id: string, body: Record<string, unknown>) => {
      const r = await waApi<{ chat: SupportSession }>(`chats/${id}`, 'PATCH', body)
      if (r.ok && r.data.chat) {
        upsert(r.data.chat)
        refreshCounts()
      } else toast.error(r.error ?? t('waApp.list.updateFailed'))
    },
    [upsert, refreshCounts, toast, t]
  )
  const markRead = useCallback(
    async (id: string) => {
      const r = await waApi(`chats/${id}/read`, 'POST')
      if (r.ok) {
        upsert({ id, unread: 0, markedUnread: false })
        refreshCounts()
      } else toast.error(r.error ?? t('waApp.list.readFailed'))
    },
    [upsert, refreshCounts, toast, t]
  )

  const created = async (sessionId: string) => {
    setNewChat(false)
    const r = await waApi<{ chat: SupportSession }>(`chats/${sessionId}`)
    if (r.ok && r.data.chat) {
      upsert(r.data.chat, { insert: true })
      onSelect(r.data.chat)
    }
  }

  const allLabels = useMemo(() => [...new Set([...labels, ...rows.flatMap(r => r.labels ?? [])])].sort((a, b) => a.localeCompare(b)), [labels, rows])
  const chip = (on: boolean) => `h-7 shrink-0 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors max-md:relative max-md:hit-44 ${on ? 'bg-primary-500/15 text-primary-700 dark:text-primary-300' : 'bg-surface-secondary text-foreground-secondary hover:bg-border-default/50'}`

  return (
    <div data-tour="whatsapp.chats" className="flex min-h-0 flex-1 flex-col bg-surface">
      <div className="space-y-2 px-3 pb-2 pt-2.5">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
            <input
              value={qInput}
              onChange={e => setQInput(e.target.value)}
              aria-label={t('waApp.list.searchChats')}
              placeholder={t('waApp.list.searchPlaceholder')}
              className="h-9 max-md:h-control w-full rounded-lg bg-surface-secondary ps-9 pe-8 max-md:pe-11 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400"
            />
            {qInput && (
              <button type="button" aria-label={t('waApp.list.clearSearch')} onClick={() => setQInput('')} className="absolute end-2 max-md:end-0 top-1/2 flex h-5 max-md:h-control w-5 max-md:w-control -translate-y-1/2 items-center justify-center rounded-full text-foreground-muted hover:bg-border-default/60">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <MuteToggle />
          {canWrite && (
            <button
              type="button"
              onClick={() => setNewChat(v => !v)}
              aria-pressed={newChat}
              aria-label={t('waApp.list.newChat')}
              title={t('waApp.list.newChat')}
              data-tour="whatsapp.newChat"
              className={`flex h-9 max-md:h-control w-9 max-md:w-control shrink-0 items-center justify-center rounded-full ${newChat ? 'bg-primary-500 text-white' : 'bg-primary-500/10 text-primary-700 hover:bg-primary-500/20 dark:text-primary-300'}`}
            >
              <Plus className="h-5 w-5" />
            </button>
          )}
        </div>
        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5 max-md:py-2" role="group" aria-label={t('waApp.list.filterChats')}>
          {FILTERS.map(f => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={chip(filter === f)}>
              {t(`waApp.list.filter.${f}`)}
              {counts[f] > 0 ? <span className={`ms-1.5 tabular-nums ${f === 'unread' ? 'font-semibold' : 'opacity-70'}`}>{counts[f]}</span> : null}
            </button>
          ))}
        </div>
        {allLabels.length > 0 && (
          <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5 max-md:py-2" role="group" aria-label={t('waApp.list.filterByLabel')}>
            {allLabels.map(l => (
              <button key={l} type="button" aria-pressed={label === l} onClick={() => setLabel(label === l ? null : l)} className={`${chip(label === l)} inline-flex items-center gap-1`}>
                <Tag className="h-3 w-3" /> {l}
              </button>
            ))}
          </div>
        )}
      </div>

      {newChat && (
        <OpsApiProvider value={WHATSAPP_API}>
          <NewChatPanel onCreated={created} onClose={() => setNewChat(false)} />
        </OpsApiProvider>
      )}

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto border-t border-border-default">
        {loading && !rows.length ? (
          <div className="space-y-1 p-3" aria-hidden>
            {[0, 1, 2, 3, 4, 5].map(i => (
              <div key={i} className="flex items-center gap-3 py-2">
                <div className="h-11 w-11 shrink-0 animate-pulse rounded-full bg-surface-secondary" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-3 w-1/2 animate-pulse rounded bg-surface-secondary" />
                  <div className="h-3 w-4/5 animate-pulse rounded bg-surface-secondary" />
                </div>
              </div>
            ))}
          </div>
        ) : error && !rows.length ? (
          <div className="p-6 text-center text-sm text-foreground-muted">
            <p className="[overflow-wrap:anywhere]">{error}</p>
            <button type="button" onClick={() => void load()} className="mt-2 font-medium text-primary-600 hover:underline dark:text-primary-400">{t('waApp.tryAgain')}</button>
          </div>
        ) : !rows.length ? (
          <div className="p-8 text-center text-sm text-foreground-muted">
            {q || label || filter !== 'all' ? t('waApp.list.noMatch') : t('waApp.list.empty')}
          </div>
        ) : (
          <ul>
            {rows.map(c => (
              <ChatRow key={c.id} c={c} q={q} selected={c.id === selectedId} canWrite={canWrite} me={me.adminId} labels={allLabels} onSelect={() => onSelect(c)} onPatch={patch} onRead={markRead} onSession={s => upsert(s)} />
            ))}
          </ul>
        )}
        {cursor && (
          <div ref={sentinel} className="p-3 text-center">
            <button type="button" onClick={() => void loadMore()} disabled={more} className="text-xs font-medium text-primary-600 hover:underline disabled:opacity-60 dark:text-primary-400">
              {more ? t('waApp.loading') : t('waApp.loadMore')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
