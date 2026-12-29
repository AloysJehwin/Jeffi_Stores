'use client'

import { useState } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate } from '@jeffi/i18n'
import IconButton from '@/components/ui/IconButton'
import { Badge, Empty } from '@/components/admin/channels/ui'
import PostGroup from './PostGroup'
import { STATUS_TONE, dayKey, label, statusLabel, toLocalInput, type Post } from './shared'

// 10:00 on that day, or the next full hour once that has passed.
function slotFor(day: Date): string {
  const now = new Date()
  const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 10)
  if (at <= now) at.setHours(Math.min(now.getHours() + 1, 23), now.getHours() >= 23 ? 45 : 0)
  return toLocalInput(at.toISOString())
}

/** Phone view of the month: one block per day, each post opening to its full actions. */
export default function Agenda({
  month,
  byDay,
  onChange,
  onAdd,
}: {
  month: Date
  byDay: Map<string, Post[][]>
  onChange: () => void
  onAdd?: (at: string) => void
}) {
  const t = useTranslations('admin.marketing')
  const locale = useLocale()
  const region = useStoreConfig().region
  const [open, setOpen] = useState<string | null>(null)
  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const todayKey = dayKey(now)
  const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const all = Array.from({ length }, (_, i) => {
    const date = new Date(month.getFullYear(), month.getMonth(), i + 1)
    const key = dayKey(date)
    return { date, key, groups: byDay.get(key) ?? [], canAdd: !!onAdd && date >= todayStart }
  })
  const days = all.filter(d => d.groups.length || d.canAdd)

  return (
    <div>
      {!all.some(d => d.groups.length) && <Empty msg={t('socialPosts.calendar.noPosts')} />}
      <ul className="divide-y divide-border-default">
        {days.map(d => {
          const day = Date.UTC(d.date.getFullYear(), d.date.getMonth(), d.date.getDate())
          const name = formatDate(day, locale, { weekday: 'short', day: 'numeric', month: 'short' }, 'UTC')
          return (
            <li key={d.key} className="py-1">
              <div className="flex min-h-11 items-center justify-between gap-2">
                <p className={`text-sm font-medium ${d.key === todayKey ? 'text-accent-500' : 'text-foreground'}`}>{name}</p>
                {d.canAdd && <IconButton icon={Plus} label={t('socialPosts.calendar.newPostOn', { date: name })} onClick={() => onAdd?.(slotFor(d.date))} />}
              </div>
              {d.groups.length > 0 && (
                <div className="space-y-2 pb-2">
                  {d.groups.map(g => {
                    const head = g[0]
                    const id = head.group_id ?? head.id
                    const isOpen = open === id
                    const text = head.title || head.caption
                    return (
                      <div key={id} className="space-y-2">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => setOpen(isOpen ? null : id)}
                          className="flex min-h-11 max-md:min-h-control w-full items-center gap-2 rounded-lg border border-border-default px-3 py-2 text-start hover:bg-surface-secondary"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground-muted">
                              <span className="font-medium tabular-nums text-foreground">
                                {formatDate(head.scheduled_at, locale, { hour: '2-digit', minute: '2-digit' }, region?.timeZone, region?.country)}
                              </span>
                              <Badge tone={STATUS_TONE[head.status]}>{statusLabel(t, head.status)}</Badge>
                              <span>{g.map(p => label(p.platform)).join(', ')}</span>
                            </span>
                            <span className="block truncate text-sm text-foreground" title={text || undefined}>
                              {text || t('socialPosts.calendar.captionFromProduct')}
                            </span>
                          </span>
                          <ChevronDown className={`h-4 w-4 shrink-0 text-foreground-muted ${isOpen ? 'rotate-180' : ''}`} />
                        </button>
                        {isOpen && <PostGroup posts={g} onChange={onChange} />}
                      </div>
                    )
                  })}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
