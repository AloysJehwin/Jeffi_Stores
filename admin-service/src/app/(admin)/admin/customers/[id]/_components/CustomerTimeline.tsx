'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  ShoppingCart,
  Package,
  CreditCard,
  Undo2,
  Tag,
  StickyNote,
  MessageSquare,
  Unlock,
  Lock,
  Sparkles,
  MapPin,
  User,
  Flag,
  CheckCircle,
  Check,
  Circle,
  Heart,
  Star,
  KeyRound,
  BellOff,
  BellRing,
  MessagesSquare,
  Eye,
  ShoppingBag,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { categoryFor, type ActivityCategory } from '@/lib/shared/activity-shared'
import { Pager, usePagedRows, type PagerControl } from '@/components/admin/kit/pager'
import { Sk } from '@/components/admin/kit/skeleton'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { ap } from '@/lib/shared/admin-path'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import type { Formatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

interface ActivityEvent {
  id: string
  kind: string
  reference_id: string | null
  reference_type: string | null
  summary: string
  metadata: Record<string, any> | null
  created_at: string
  actor_id: string | null
  actor_first_name: string | null
  actor_last_name: string | null
  actor_username: string | null
}

const KIND_META: Record<string, { Icon: LucideIcon; color: string; label: string }> = {
  order_placed: { Icon: ShoppingCart, color: 'bg-blue-500', label: 'Order placed' },
  order_status: { Icon: Package, color: 'bg-indigo-500', label: 'Order status' },
  payment_status: { Icon: CreditCard, color: 'bg-emerald-500', label: 'Payment' },
  return_requested: { Icon: Undo2, color: 'bg-purple-500', label: 'Return' },
  return_status: { Icon: Undo2, color: 'bg-purple-500', label: 'Return status' },
  cart_abandoned: { Icon: ShoppingCart, color: 'bg-orange-500', label: 'Cart abandoned' },
  cart_item_added: { Icon: ShoppingBag, color: 'bg-blue-400', label: 'Cart add' },
  cart_item_removed: { Icon: ShoppingBag, color: 'bg-border-default', label: 'Cart remove' },
  product_viewed: { Icon: Eye, color: 'bg-border-default', label: 'Viewed' },
  tag_added: { Icon: Tag, color: 'bg-cyan-500', label: 'Tag added' },
  tag_removed: { Icon: Tag, color: 'bg-foreground-muted', label: 'Tag removed' },
  note_added: { Icon: StickyNote, color: 'bg-amber-500', label: 'Note' },
  support_message: { Icon: MessageSquare, color: 'bg-sky-500', label: 'Support' },
  support_session_started: { Icon: MessagesSquare, color: 'bg-sky-600', label: 'Support chat' },
  login: { Icon: Unlock, color: 'bg-foreground-muted', label: 'Login' },
  logout: { Icon: Lock, color: 'bg-border-default', label: 'Logout' },
  signup: { Icon: Sparkles, color: 'bg-pink-500', label: 'Signup' },
  address_added: { Icon: MapPin, color: 'bg-foreground-muted', label: 'Address added' },
  address_updated: { Icon: MapPin, color: 'bg-foreground-muted', label: 'Address updated' },
  address_removed: { Icon: MapPin, color: 'bg-border-default', label: 'Address removed' },
  profile_updated: { Icon: User, color: 'bg-foreground-muted', label: 'Profile' },
  password_changed: { Icon: KeyRound, color: 'bg-foreground-muted', label: 'Password' },
  wishlist_added: { Icon: Heart, color: 'bg-rose-500', label: 'Wishlist' },
  wishlist_removed: { Icon: Heart, color: 'bg-border-default', label: 'Wishlist removed' },
  review_submitted: { Icon: Star, color: 'bg-amber-500', label: 'Review' },
  flagged: { Icon: Flag, color: 'bg-red-500', label: 'Flagged' },
  unflagged: { Icon: CheckCircle, color: 'bg-green-500', label: 'Reactivated' },
  task_created: { Icon: Check, color: 'bg-violet-500', label: 'Task' },
  task_completed: { Icon: Check, color: 'bg-green-500', label: 'Task done' },
  marketing_opted_in: { Icon: BellRing, color: 'bg-emerald-500', label: 'Marketing on' },
  marketing_opted_out: { Icon: BellOff, color: 'bg-border-default', label: 'Marketing off' },
}

type FilterKey = ActivityCategory | 'all'
type T = ReturnType<typeof useTranslations<'admin.customers'>>

// i18n-keys: admin.customers.customers.timeline.filter.*
// i18n-keys: admin.customers.customers.timeline.none.*
const FILTERS: { key: FilterKey; ringColor: string }[] = [
  { key: 'all', ringColor: 'ring-foreground' },
  { key: 'auth', ringColor: 'ring-foreground-muted' },
  { key: 'orders', ringColor: 'ring-blue-500' },
  { key: 'support', ringColor: 'ring-sky-500' },
  { key: 'account', ringColor: 'ring-rose-500' },
  { key: 'admin', ringColor: 'ring-amber-500' },
  { key: 'marketing', ringColor: 'ring-emerald-500' },
]

function relTime(iso: string, t: T, sf: Formatters) {
  const then = new Date(iso).getTime()
  const now = Date.now()
  const sec = Math.round((now - then) / 1000)
  if (sec < 60) return t('customers.rel.justNow')
  if (sec < 3600) return t('customers.rel.minutesAgo', { n: Math.round(sec / 60) })
  if (sec < 86400) return t('customers.rel.hoursAgo', { n: Math.round(sec / 3600) })
  if (sec < 86400 * 30) return t('customers.rel.daysAgo', { n: Math.round(sec / 86400) })
  return sf.date(iso, { day: '2-digit', month: 'short', year: 'numeric' })
}

function dateGroup(iso: string, t: T, sf: Formatters) {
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

export default function CustomerTimeline({ customerId }: { customerId: string }) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const [events, setEvents] = useState<ActivityEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [hasMore, setHasMore] = useState(true)
  const [filter, setFilter] = useState<FilterKey>('all')
  const [loadingMore, setLoadingMore] = useState(false)
  const loadingMoreRef = useRef(false)

  async function load(before?: string) {
    if (loadingMoreRef.current) return
    loadingMoreRef.current = true
    try {
      const url = `/api/admin/customers/${customerId}/activity?limit=50${before ? `&before=${encodeURIComponent(before)}` : ''}`
      const res = await fetch(url, { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        const newEvents: ActivityEvent[] = data.events || []
        setEvents(prev => (before ? [...prev, ...newEvents] : newEvents))
        setHasMore(newEvents.length === 50)
      }
    } finally {
      setLoading(false)
      setLoadingMore(false)
      loadingMoreRef.current = false
    }
  }

  const loadMore = useCallback(() => {
    if (!hasMore || loadingMoreRef.current || !events.length) return
    load(events[events.length - 1].created_at)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, events])

  useEffect(() => {
    load()
  }, [customerId])

  // The newest page again; pages loaded past it stay.
  useLiveRefresh(() => {
    if (loadingMoreRef.current) return
    fetch(`/api/admin/customers/${customerId}/activity?limit=50`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!data || loadingMoreRef.current) return
        const head: ActivityEvent[] = data.events || []
        if (events.length <= 50) {
          setEvents(head)
          setHasMore(head.length === 50)
          return
        }
        const ids = new Set(head.map(e => e.id))
        const last = head[head.length - 1]?.created_at
        setEvents(prev => [...head, ...prev.filter(e => !ids.has(e.id) && (!last || e.created_at < last))])
      })
      .catch(() => {})
  })

  function actorLabel(e: ActivityEvent) {
    if (!e.actor_id) return t('customers.timeline.customer')
    const f = e.actor_first_name || ''
    const l = e.actor_last_name || ''
    return `${f} ${l}`.trim() || e.actor_username || t('customers.timeline.admin')
  }

  function refLink(e: ActivityEvent) {
    if (e.reference_type === 'orders' && e.reference_id) {
      return ap(`/admin/orders/${e.reference_id}/view`)
    }
    return null
  }

  const counts = useMemo(() => {
    const c: Record<FilterKey, number> = {
      all: events.length,
      auth: 0,
      orders: 0,
      support: 0,
      account: 0,
      admin: 0,
      marketing: 0,
      other: 0,
    } as any
    for (const e of events) {
      const cat = categoryFor(e.kind) as FilterKey
      c[cat] = (c[cat] || 0) + 1
    }
    return c
  }, [events])

  const visibleEvents = filter === 'all' ? events : events.filter(e => categoryFor(e.kind) === filter)
  // Ten at a time; the arrow past the last loaded page fetches the next batch from the API.
  const paged = usePagedRows(visibleEvents, 10, filter)
  const lastPage = Math.max(1, Math.ceil(visibleEvents.length / 10))
  const pager: PagerControl = {
    ...paged.pager,
    total: hasMore ? null : visibleEvents.length,
    hasNext: paged.pager.hasNext || hasMore,
    loading: loadingMore,
    setPage: p => {
      if (p > lastPage && hasMore && !loadingMore) {
        setLoadingMore(true)
        loadMore()
      }
      paged.pager.setPage(p)
    },
  }

  const grouped = paged.shown.reduce<Record<string, ActivityEvent[]>>((acc, e) => {
    const g = dateGroup(e.created_at, t, sf)
    if (!acc[g]) acc[g] = []
    acc[g].push(e)
    return acc
  }, {})

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('customers.timeline.title')}</h2>
      </div>

      {!loading && events.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-4">
          {FILTERS.map(f => {
            const n = counts[f.key] || 0
            if (f.key !== 'all' && n === 0) return null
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
                {t(`customers.timeline.filter.${f.key}`)}
                <span className={`ms-1.5 text-[10px] ${active ? 'opacity-80' : 'opacity-60'}`}>{n}</span>
              </button>
            )
          })}
        </div>
      )}

      {loading ? (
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
      ) : events.length === 0 ? (
        <p className="text-sm text-foreground-muted italic">{t('customers.timeline.empty')}</p>
      ) : visibleEvents.length === 0 ? (
        <p className="text-sm text-foreground-muted italic">{t(`customers.timeline.none.${filter}`)}</p>
      ) : (
        <>
        <ListBusy busy={loadingMore} nav={false}>
        <div className="space-y-5 max-md:space-y-4 max-h-[600px] overflow-y-auto pe-1">
          {Object.entries(grouped).map(([group, items]) => (
            <div key={group}>
              <p className="text-[10px] font-semibold text-foreground-muted uppercase tracking-widest mb-2 sticky top-0 z-20 bg-surface-elevated py-1">
                {group}
              </p>
              <div className="relative space-y-3">
                <div className="absolute start-[15px] top-1 bottom-1 w-px bg-border-default" aria-hidden />
                {items.map(e => {
                  const meta = KIND_META[e.kind] || { Icon: Circle, color: 'bg-foreground-muted', label: e.kind }
                  const Icon = meta.Icon
                  const link = refLink(e)
                  const content = (
                    <>
                      <div
                        className={`relative z-10 w-8 h-8 rounded-full ${meta.color} flex items-center justify-center text-white shrink-0 ring-4 ring-surface-elevated`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0 pt-0.5">
                        <p className="text-sm text-foreground break-words">{e.summary}</p>
                        <p className="text-[10px] text-foreground-muted mt-0.5 [overflow-wrap:anywhere]">
                          {actorLabel(e)} · {relTime(e.created_at, t, sf)}
                        </p>
                      </div>
                    </>
                  )
                  return link ? (
                    <Link
                      key={e.id}
                      href={link}
                      className="flex gap-3 items-start hover:bg-surface-secondary/50 -mx-2 px-2 min-h-[32px] rounded transition-colors"
                    >
                      {content}
                    </Link>
                  ) : (
                    <div key={e.id} className="flex gap-3 items-start">
                      {content}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
        </ListBusy>
        <Pager control={pager} noun={t('customers.timeline.noun')} />
        </>
      )}
    </div>
  )
}
