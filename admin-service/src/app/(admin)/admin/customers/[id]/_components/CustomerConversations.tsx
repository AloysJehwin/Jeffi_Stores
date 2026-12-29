'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  MessageSquare,
  Mail,
  MessageCircle,
  Smartphone,
  StickyNote,
  FileText,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Reply,
  Send,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { Pager, usePagedList } from '@/components/admin/kit/pager'
import { Sk } from '@/components/admin/kit/skeleton'
import { useMessagingChannels } from '@/hooks/useStoreFlags'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import NoteAttachments from '@/components/admin/NoteAttachments'
import type { NoteAttachment } from '@/lib/shared/customer-notes-shared'
import {
  CONVERSATION_CHANNELS,
  type ConversationChannel,
  type ConversationItem,
  type ConversationSummary,
} from '@/lib/shared/customer-conversations-shared'
import type { Formatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { codeLabel } from '@/lib/i18n/code-label'

// i18n-keys: admin.customers.customers.conversations.channel.*
// i18n-keys: admin.customers.customers.conversations.failedStatus.*
// i18n-keys: admin.core.audit.logKind.*
type T = ReturnType<typeof useTranslations<'admin.customers'>>

const CHANNEL_ICON: Record<ConversationChannel, LucideIcon> = {
  chat: MessageSquare,
  email: Mail,
  whatsapp: MessageCircle,
  sms: Smartphone,
  note: StickyNote,
  rfq: FileText,
}

const channelLabel = (channel: ConversationChannel, t: T) => t(`customers.conversations.channel.${channel}`)

function filtersFor(
  isBusiness: boolean,
  on: { sms: boolean; whatsapp: boolean },
  t: T
): { key: 'all' | ConversationChannel; label: string }[] {
  const channels = CONVERSATION_CHANNELS.filter(
    c => (c !== 'rfq' || isBusiness) && (c !== 'sms' || on.sms) && (c !== 'whatsapp' || on.whatsapp)
  )
  return [{ key: 'all', label: t('customers.conversations.all') }, ...channels.map(c => ({ key: c, label: channelLabel(c, t) }))]
}

const FAILED_STATUSES = new Set(['failed', 'bounced', 'undelivered', 'error', 'rejected'])

const DIRECTION_BADGE: Record<ConversationItem['direction'], string> = {
  inbound: 'bg-blue-500/10 text-blue-700 dark:text-blue-400',
  outbound: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  internal: 'bg-surface-secondary text-foreground-muted',
}

const PAGE_LIMIT = 10

/** `dated`: for a time that no day heading stands above. */
function relTime(iso: string, t: T, sf: Formatters, dated = false): string {
  const sec = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (sec < 60) return t('customers.rel.justNow')
  if (sec < 3600) return t('customers.rel.minutesAgo', { n: String(Math.round(sec / 60)) })
  if (sec < 86400) return t('customers.rel.hoursAgo', { n: String(Math.round(sec / 3600)) })
  if (!dated) return sf.date(iso, { hour: '2-digit', minute: '2-digit' })
  if (sec < 86400 * 30) return t('customers.rel.daysAgo', { n: String(Math.round(sec / 86400)) })
  return sf.date(iso, { day: '2-digit', month: 'short', year: 'numeric' })
}

function dayGroup(iso: string, t: T, sf: Formatters): string {
  const d = new Date(iso)
  d.setHours(0, 0, 0, 0)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const diff = Math.round((today.getTime() - d.getTime()) / 86400000)
  if (diff === 0) return t('customers.rel.today')
  if (diff === 1) return t('customers.rel.yesterday')
  if (diff < 7) return sf.date(iso, { weekday: 'long' })
  return sf.date(iso, { day: '2-digit', month: 'short', year: 'numeric' })
}

function toNoteAttachments(list: ConversationItem['attachments']): NoteAttachment[] {
  return list.map((a, i) => ({
    id: `${i}-${a.url}`,
    kind: a.kind === 'audio' ? 'audio' : 'image',
    url: a.url,
    thumbnailUrl: a.thumbnailUrl,
    mimeType: '',
    sizeBytes: 0,
    width: null,
    height: null,
    durationSeconds: null,
    originalName: null,
  }))
}

function median(minutes: number | null, t: T): string {
  if (minutes == null) return '—'
  if (minutes < 60) return t('customers.rel.minutes', { n: String(Math.round(minutes)) })
  if (minutes < 1440) return t('customers.rel.hours', { n: String(Math.round(minutes / 60)) })
  return t('customers.rel.days', { n: String(Math.round(minutes / 1440)) })
}

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function Chip({ label, value, tone }: { label: string; value: string; tone?: 'amber' | 'default' }) {
  return (
    <div data-card=""
      className={`rounded-lg border px-3 py-2 ${
        tone === 'amber' ? 'border-amber-500/40 bg-amber-500/5' : 'border-border-default bg-surface'
      }`}
    >
      <p
        className={`text-[10px] uppercase tracking-widest font-medium ${tone === 'amber' ? 'text-amber-700 dark:text-amber-400' : 'text-foreground-muted'}`}
      >
        {label}
      </p>
      <p
        className={`text-sm font-semibold mt-0.5 ${tone === 'amber' ? 'text-amber-700 dark:text-amber-400' : 'text-foreground'}`}
      >
        {value}
      </p>
    </div>
  )
}

function SummaryStrip({ summary }: { summary: ConversationSummary }) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const counts = Object.entries(summary.counts30d).filter(([, n]) => n > 0)
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4">
      <Chip label={t('customers.conversations.lastInbound')} value={summary.lastInboundAt ? relTime(summary.lastInboundAt, t, sf, true) : t('customers.conversations.never')} />
      <Chip label={t('customers.conversations.lastOutbound')} value={summary.lastOutboundAt ? relTime(summary.lastOutboundAt, t, sf, true) : t('customers.conversations.never')} />
      {summary.awaitingReply && summary.awaitingReplySince ? (
        <Chip label={t('customers.conversations.awaitingSince')} value={relTime(summary.awaitingReplySince, t, sf, true)} tone="amber" />
      ) : (
        <Chip label={t('customers.conversations.openChats')} value={String(summary.openChats)} />
      )}
      <Chip label={t('customers.conversations.medianResponse')} value={median(summary.medianFirstResponseMinutes, t)} />
      <div data-card="" className="col-span-2 sm:col-span-3 rounded-lg border border-border-default bg-surface px-3 py-2">
        <p className="text-[10px] uppercase tracking-widest font-medium text-foreground-muted">{t('customers.conversations.last30')}</p>
        {counts.length ? (
          <div className="flex flex-wrap gap-2 mt-1">
            {counts.map(([c, n]) => (
              <span key={c} className="text-xs text-foreground-secondary">
                {channelLabel(c as ConversationChannel, t)} {n}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-sm text-foreground-muted mt-0.5">{t('customers.conversations.noMessages')}</p>
        )}
      </div>
    </div>
  )
}

function ItemBody({ body }: { body: string }) {
  const t = useTranslations('admin.customers')
  const [expanded, setExpanded] = useState(false)
  const [clamped, setClamped] = useState(false)
  const ref = useRef<HTMLParagraphElement>(null)
  // A short message can still pass three lines on a narrow screen, so measure the clamp too.
  useEffect(() => {
    const el = ref.current
    if (!el || expanded || typeof ResizeObserver === 'undefined') return
    const check = () => setClamped(el.scrollHeight > el.clientHeight + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [body, expanded])
  const long = clamped || body.split('\n').length > 3 || body.length > 240
  return (
    <div className="mt-1">
      <p
        ref={ref}
        title={long && !expanded ? body : undefined}
        className={`text-sm text-foreground-secondary whitespace-pre-line break-words ${expanded ? '' : 'line-clamp-3'}`}
      >
        {body}
      </p>
      {long && (
        <button
          type="button"
          onClick={() => setExpanded(v => !v)}
          className="text-[11px] font-medium text-accent-500 hover:text-accent-600 mt-1 flex items-center gap-0.5 max-md:relative max-md:hit-44"
        >
          {expanded ? (
            <>
              <ChevronUp className="w-3 h-3" /> {t('customers.conversations.showLess')}
            </>
          ) : (
            <>
              <ChevronDown className="w-3 h-3" /> {t('customers.conversations.showMore')}
            </>
          )}
        </button>
      )}
    </div>
  )
}

function FeedItem({ item, phone }: { item: ConversationItem; phone: string | null }) {
  const t = useTranslations('admin.customers')
  const tc = useTranslations('admin.core')
  const sf = useStoreFormatters()
  const Icon = CHANNEL_ICON[item.channel]
  // A mail comes with the name it is stored under.
  const actor = item.channel === 'email' ? codeLabel(tc, 'audit.logKind', item.actor) : item.actor
  const label = channelLabel(item.channel, t)
  const direction =
    item.direction === 'inbound'
      ? t('customers.conversations.in')
      : item.direction === 'outbound'
        ? t('customers.conversations.out')
        : t('customers.conversations.internal')
  const statusKey = `customers.conversations.failedStatus.${item.status}`
  const failed = item.status ? FAILED_STATUSES.has(item.status.toLowerCase()) : false
  return (
    <div className="flex gap-3 py-3 hover:bg-surface-secondary/50 -mx-2 px-2 rounded-lg transition-colors">
      <div className="w-8 h-8 rounded-full bg-surface-secondary flex items-center justify-center text-foreground-secondary shrink-0">
        <Icon className="w-4 h-4" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-foreground">{label}</span>
          <span className={`inline-block px-1.5 py-0.5 text-[11px] font-medium rounded ${DIRECTION_BADGE[item.direction]}`}>{direction}</span>
          {actor && <span className="min-w-0 text-[11px] text-foreground-muted [overflow-wrap:anywhere]">{actor}</span>}
          <span className="text-[11px] text-foreground-muted">· {relTime(item.at, t, sf)}</span>
          {failed && (
            <span className="inline-block px-1.5 py-0.5 text-[11px] font-medium rounded bg-red-500/10 text-red-700 dark:text-red-400">
              {t.has(statusKey) ? t(statusKey) : item.status}
            </span>
          )}
          {item.href && (
            <a href={item.href} className="text-foreground-muted hover:text-accent-500 max-md:-my-[15px] max-md:inline-flex max-md:size-control max-md:items-center max-md:justify-center" title={t('customers.conversations.openRecord')} aria-label={t('customers.conversations.openRecord')}>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
        {item.subject && item.channel === 'email' && (
          <p className="text-sm font-semibold text-foreground mt-1 break-words">{item.subject}</p>
        )}
        {item.subject && item.channel !== 'email' && (
          <p className="text-xs text-foreground-secondary mt-1 break-words">{item.subject}</p>
        )}
        {item.body && <ItemBody body={item.body} />}
        {item.attachments.length > 0 && <NoteAttachments attachments={toNoteAttachments(item.attachments)} size="sm" />}
        <div className="flex gap-3 mt-2">
          <button
            type="button"
            onClick={() => scrollToId('mailer')}
            className="text-[11px] font-medium text-foreground-muted hover:text-accent-500 flex items-center gap-1 max-md:relative max-md:hit-44"
          >
            <Reply className="w-3 h-3" /> {t('customers.conversations.replyEmail')}
          </button>
          {phone && (
            <button
              type="button"
              onClick={() => scrollToId('engagement')}
              className="text-[11px] font-medium text-foreground-muted hover:text-accent-500 flex items-center gap-1 max-md:relative max-md:hit-44"
            >
              {/* i18n-ignore */}
              <Send className="w-3 h-3" /> WhatsApp
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function groupByThread(items: ConversationItem[]): ConversationItem[][] {
  const out: ConversationItem[][] = []
  for (const item of items) {
    const last = out[out.length - 1]
    if (last && item.threadId && last[0].threadId === item.threadId) last.push(item)
    else out.push([item])
  }
  return out
}

export default function CustomerConversations({
  customerId,
  phone,
  isBusiness = false,
}: {
  customerId: string
  email: string | null
  phone: string | null
  canWrite: boolean
  isBusiness?: boolean
}) {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const sf = useStoreFormatters()
  const [summary, setSummary] = useState<ConversationSummary | null>(null)
  const [filter, setFilter] = useState<'all' | ConversationChannel>('all')
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  // The API pages by cursor: page N+1 starts before the last item of page N.
  const cursors = useRef<Record<number, string | null>>({ 1: null })
  const { sms: smsOn, whatsapp: waOn } = useMessagingChannels()
  // The WhatsApp reply action needs a phone and Site Controls' WhatsApp switch on.
  const waPhone = waOn ? phone : null

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])

  // Bumped by a live refresh: the summary reloads quietly (it only replaces on success).
  const [liveTick, setLiveTick] = useState(0)
  useLiveRefresh(() => setLiveTick(n => n + 1))
  useEffect(() => {
    let alive = true
    fetch(`/api/admin/customers/${customerId}/conversations/summary`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (alive && d) setSummary(d)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [customerId, liveTick])

  const list = usePagedList<ConversationItem>({
    key: `${customerId}|${filter}|${debounced}`,
    pageSize: PAGE_LIMIT,
    fetchPage: async (page, signal) => {
      if (page === 1) cursors.current = { 1: null }
      const sp = new URLSearchParams({ limit: String(PAGE_LIMIT) })
      if (filter !== 'all') sp.set('channels', filter)
      if (debounced) sp.set('q', debounced)
      const before = cursors.current[page]
      if (before) sp.set('before', before)
      const res = await fetch(`/api/admin/customers/${customerId}/conversations?${sp.toString()}`, {
        credentials: 'include',
        signal,
      })
      if (!res.ok) throw new Error(t('customers.conversations.loadFailed'))
      const data = await res.json()
      cursors.current[page + 1] = data.nextBefore ?? null
      return { rows: data.items || [], hasMore: !!data.nextBefore }
    },
  })
  const items = list.rows

  const groups = useMemo(() => {
    const byDay = new Map<string, ConversationItem[]>()
    for (const item of items) {
      const g = dayGroup(item.at, t, sf)
      if (!byDay.has(g)) byDay.set(g, [])
      byDay.get(g)!.push(item)
    }
    return [...byDay.entries()]
  }, [items, t, locale])

  const filters = useMemo(() => filtersFor(isBusiness, { sms: smsOn, whatsapp: waOn }, t), [isBusiness, smsOn, waOn, t])

  return (
    <div>
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-4">{t('customers.conversations.title')}</h2>

      {summary && <SummaryStrip summary={summary} />}

      <div className="flex flex-wrap gap-1.5 mb-3">
        {filters.map(f => {
          const active = filter === f.key
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`text-[11px] font-medium px-2.5 py-1 rounded-full border transition-colors max-md:relative max-md:hit-44 ${
                active
                  ? 'bg-accent-500 text-white border-accent-500'
                  : 'bg-surface border-border-default text-foreground-muted hover:bg-surface-secondary'
              }`}
            >
              {f.label}
            </button>
          )
        })}
      </div>

      <input
        type="search"
        value={search}
        onChange={e => setSearch(e.target.value)}
        placeholder={t('customers.conversations.search')}
        className="w-full mb-4 rounded-lg border border-border-default bg-surface px-3 h-control text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
      />

      {list.loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map(i => (
            <div key={i} className="flex gap-3">
              <Sk className="h-8 w-8 shrink-0 rounded-full" />
              <div className="flex-1 space-y-1.5">
                <Sk className="h-3 w-3/4" />
                <Sk className="h-2 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      ) : list.error ? (
        <p className="[overflow-wrap:anywhere] text-sm text-red-600 dark:text-red-400">{list.error}</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t('customers.conversations.noneFound')}</p>
      ) : (
        <>
        <div className="space-y-5 max-md:space-y-4 max-h-[700px] overflow-y-auto pe-1">
          {groups.map(([group, groupItems]) => (
            <div key={group}>
              <p className="text-[10px] font-semibold text-foreground-muted uppercase tracking-widest mb-1 sticky top-0 z-10 bg-surface-elevated py-1">
                {group}
              </p>
              <div className="divide-y divide-border-default">
                {groupByThread(groupItems).map((thread, ti) =>
                  thread.length > 1 ? (
                    <div key={`${group}-${ti}`} className="py-1">
                      <p className="text-[11px] font-medium text-foreground-secondary py-1">
                        {t('customers.conversations.thread', {
                          label: thread[0].threadLabel || channelLabel(thread[0].channel, t),
                          count: thread.length,
                          n: String(thread.length),
                        })}
                      </p>
                      <div className="ps-3 border-s-2 border-border-default">
                        {thread.map(item => (
                          <FeedItem key={item.id} item={item} phone={waPhone} />
                        ))}
                      </div>
                    </div>
                  ) : (
                    <FeedItem key={thread[0].id} item={thread[0]} phone={waPhone} />
                  )
                )}
              </div>
            </div>
          ))}
        </div>
        <Pager control={list.pager} noun={t('customers.conversations.noun')} />
        </>
      )}
    </div>
  )
}
