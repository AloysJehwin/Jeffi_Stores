'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate } from '@jeffi/i18n'
import IconButton from '@/components/ui/IconButton'
import { Badge, Empty, Section, api, btnGhost } from '@/components/admin/channels/ui'
import PostGroup from './PostGroup'
import Agenda from './Agenda'
import { CalendarGridLoading } from './loading-parts'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { useIsMobile } from '@/hooks/useIsMobile'
import { STATUS_TONE, WEEKDAYS, dayKey, groupPosts, label, postsWeek, type Post } from './shared'
import { useLiveRefresh } from '@/lib/client/live-refresh'

/** Whole weeks covering the month. */
function monthGrid(month: Date, week: readonly number[]): Date[] {
  const offset = week.indexOf(new Date(month.getFullYear(), month.getMonth(), 1).getDay())
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells = offset + days <= 35 ? 35 : 42
  return Array.from({ length: cells }, (_, i) => new Date(month.getFullYear(), month.getMonth(), 1 - offset + i))
}

export default function Calendar({ reloadKey, onAdd }: { reloadKey: number; onAdd?: (at: string) => void }) {
  const t = useTranslations('admin.marketing')
  const locale = useLocale()
  const region = useStoreConfig().region
  const timeZone = region?.timeZone
  const week = postsWeek(region)
  const phone = useIsMobile()
  const [view, setView] = useState<'month' | 'list'>('month')
  const [month, setMonth] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })
  const [posts, setPosts] = useState<Post[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [day, setDay] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const reload = useCallback(() => setTick(n => n + 1), [])
  // A live refresh reloads quietly: a failed read keeps the month shown.
  const quietRef = useRef(false)
  useLiveRefresh(() => {
    quietRef.current = true
    reload()
  })

  const cells = useMemo(() => monthGrid(month, week), [month, week])

  useEffect(() => {
    const from = cells[0]
    const to = new Date(cells[cells.length - 1])
    to.setDate(to.getDate() + 1)
    const quiet = quietRef.current
    quietRef.current = false
    if (!quiet) setError(null)
    api<{ posts: Post[] }>(`/api/admin/social-posts?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })}`).then(r =>
      r.ok ? (setPosts(r.data.posts ?? []), setError(null)) : !quiet && setError(r.data.error || t('socialPosts.calendar.loadFailed'))
    )
  }, [cells, reloadKey, tick, t])

  const groups = useMemo(() => groupPosts(posts ?? []), [posts])
  const byDay = useMemo(() => {
    const m = new Map<string, Post[][]>()
    for (const g of groups) {
      const k = dayKey(new Date(g[0].scheduled_at))
      m.set(k, [...(m.get(k) ?? []), g])
    }
    return m
  }, [groups])

  const shift = (n: number) => {
    setDay(null)
    setMonth(m => new Date(m.getFullYear(), m.getMonth() + n, 1))
  }
  const todayKey = dayKey(new Date())
  const selected = day ? (byDay.get(day) ?? []) : []

  return (
    <Section
      title={formatDate(Date.UTC(month.getFullYear(), month.getMonth(), 1), locale, { month: 'long', year: 'numeric' }, 'UTC')}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <IconButton icon={ChevronLeft} label={t('socialPosts.calendar.previousMonth')} onClick={() => shift(-1)} />
          <button type="button" className={`${btnGhost} max-md:relative max-md:hit-44`} onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>
            {t('socialPosts.calendar.today')}
          </button>
          <IconButton icon={ChevronRight} label={t('socialPosts.calendar.nextMonth')} onClick={() => shift(1)} />
          <div className="flex max-md:hidden h-control w-fit gap-0.5 p-0.5 bg-surface border border-border-default rounded-lg">
            {(['month', 'list'] as const).map(v => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`flex items-center px-3 text-xs font-medium rounded-md ${view === v ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
              >
                {v === 'month' ? t('socialPosts.calendar.month') : t('socialPosts.calendar.list')}
              </button>
            ))}
          </div>
          <ExportButton
            exportKey="social-posts.posts"
            range={{ from: cells[0].toLocaleDateString('en-CA'), to: cells[cells.length - 1].toLocaleDateString('en-CA') }}
          />
        </div>
      }
    >
      {error ? (
        <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>
      ) : !posts ? (
        <CalendarGridLoading />
      ) : phone ? (
        <Agenda key={month.getTime()} month={month} byDay={byDay} onChange={reload} onAdd={onAdd} />
      ) : view === 'list' ? (
        groups.length ? (
          <div className="space-y-3">
            {groups.map(g => (
              <PostGroup key={g[0].group_id ?? g[0].id} posts={g} onChange={reload} />
            ))}
          </div>
        ) : (
          <Empty msg={t('socialPosts.calendar.noPosts')} />
        )
      ) : (
        <div className="space-y-4">
          <div className="overflow-x-auto">
            <div className="grid grid-cols-7 sm:min-w-[700px] border-s border-t border-border-default">
              {week.map(d => (
                <div key={d} className="min-w-0 px-1 sm:px-2 py-1 text-center sm:text-start text-xs text-foreground-muted border-e border-b border-border-default bg-surface-secondary">
                  {/* i18n-keys: admin.marketing.socialPosts.weekdays.* */}
                  {t(`socialPosts.weekdays.${WEEKDAYS[d]}`)}
                </div>
              ))}
              {cells.map(c => {
                const k = dayKey(c)
                const items = byDay.get(k) ?? []
                const inMonth = c.getMonth() === month.getMonth()
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setDay(d => (d === k ? null : k))}
                    className={`min-w-0 min-h-[52px] md:min-h-[92px] p-1 text-start align-top border-e border-b border-border-default flex flex-col gap-1 ${inMonth ? '' : 'bg-surface-secondary/50 text-foreground-muted'} ${day === k ? 'ring-2 ring-inset ring-accent-500' : 'hover:bg-surface-secondary'}`}
                  >
                    <span className={`text-xs ${k === todayKey ? 'font-bold text-accent-500' : ''}`}>{c.getDate()}</span>
                    <span className="flex min-w-0 flex-row flex-wrap gap-1 sm:flex-col">
                      {items.slice(0, 3).map(g => {
                        const time = formatDate(g[0].scheduled_at, locale, { hour: '2-digit', minute: '2-digit' }, timeZone, region?.country)
                        const platforms = g.map(p => label(p.platform)).join(', ')
                        return (
                          <span key={g[0].group_id ?? g[0].id} className="block min-w-0 text-[11px] leading-tight sm:truncate" title={`${time} ${platforms}`}>
                            <span className="hidden sm:inline">
                              <Badge tone={STATUS_TONE[g[0].status]}>{time}</Badge> {platforms}
                            </span>
                          </span>
                        )
                      })}
                    </span>
                    {items.length > 3 && <span className="hidden sm:block text-[11px] text-foreground-muted">{t('socialPosts.calendar.more', { count: items.length - 3 })}</span>}
                  </button>
                )
              })}
            </div>
          </div>
          {day && (
            <div className="space-y-3">
              {selected.length ? (
                selected.map(g => <PostGroup key={g[0].group_id ?? g[0].id} posts={g} onChange={reload} />)
              ) : (
                <Empty msg={t('socialPosts.calendar.nothingThatDay')} />
              )}
            </div>
          )}
        </div>
      )}
    </Section>
  )
}
