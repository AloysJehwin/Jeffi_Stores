'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { StickyNote, Tag, UserPlus } from 'lucide-react'
import { SegmentDialog, type Mailing } from './Audience'
import { AdminLink, BoardCard, EmptyNote, SERIES, STAGE_COLOR, useAgo, useBoardFormats } from './ui'
import type { CrmSnapshot } from './data'

// Labels are English on purpose: the mailer saves them as the message title.
const SEGMENTS = [
  { key: 'vip', label: 'VIP', color: 'rgb(234 179 8)' },
  { key: 'loyal', label: 'Loyal', color: STAGE_COLOR.loyal },
  { key: 'repeat', label: 'Repeat', color: SERIES.returning },
  { key: 'new', label: 'New (<30d)', color: SERIES.newer },
  { key: 'one_time', label: 'One-Time', color: 'rgb(100 116 139)' },
  { key: 'at_risk', label: 'At Risk', color: SERIES.warn },
  { key: 'dormant', label: 'Dormant', color: SERIES.bad },
  { key: 'b2b', label: 'B2B', color: 'rgb(99 102 241)' },
  { key: 'lead', label: 'Lead', color: 'rgb(236 72 153)' },
] as const

/** Saved segments (they overlap), each opening its customers and the mailer. */
export function SegmentsCard({ segments, tags, className = '' }: { segments: CrmSnapshot['segments']; tags: CrmSnapshot['topTags']; className?: string }) {
  const { num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const [open, setOpen] = useState<Mailing | null>(null)
  const total = Math.max(1, segments.total)
  const max = Math.max(1, ...SEGMENTS.map(s => segments[s.key]))
  const top = Math.max(1, ...tags.map(x => x.count))
  return (
    <BoardCard title={t('crm.segments.title')} hint={t('crmBoard.segments.hint')} now className={className}>
      <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {SEGMENTS.map(s => {
          const n = segments[s.key]
          // i18n-keys: admin.customers.crm.segmentTile.*
          const name = t(`crm.segmentTile.${s.key}`)
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => setOpen({ segmentKey: s.key, label: s.label, name, count: n })}
              className="group -mx-2 grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg px-2 py-2 max-md:min-h-control text-start transition-colors hover:bg-surface-secondary"
            >
              <span className="flex min-w-0 items-center gap-2 text-xs text-foreground-secondary">
                <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: s.color }} />
                <span className="truncate">{name}</span>
              </span>
              <span className="h-2 overflow-hidden rounded-full bg-surface-secondary">
                <span className="block h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.max(n ? 3 : 0, (n / max) * 100)}%`, background: s.color }} />
              </span>
              <span className="w-16 text-end text-xs tabular-nums">
                <b className="font-semibold text-foreground">{num(n)}</b>
                <span className="ms-1 text-[10px] text-foreground-muted">{Math.round((n / total) * 100)}%</span>
              </span>
            </button>
          )
        })}
      </div>
      {tags.length > 0 && (
        <div className="mt-4 border-t border-border-default pt-3">
          <p className="mb-2 text-[11px] font-medium text-foreground-secondary">{t('crmBoard.segments.tags')}</p>
          <div className="flex flex-wrap gap-1.5">
            {tags.map(x => (
              <AdminLink
                key={x.tag}
                href={`/admin/customers?tag=${encodeURIComponent(x.tag)}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-border-default px-2 py-0.5 text-[11px] text-foreground-secondary transition-colors hover:border-accent-500 hover:text-accent-600"
                style={{ opacity: 0.55 + (x.count / top) * 0.45 }}
              >
                <Tag className="h-3 w-3 text-foreground-muted" />
                {x.tag}
                <span className="tabular-nums text-foreground-muted">{num(x.count)}</span>
              </AdminLink>
            ))}
          </div>
        </div>
      )}
      {open && <SegmentDialog mailing={open} onClose={() => setOpen(null)} />}
    </BoardCard>
  )
}

type Event = { key: string; at: string; kind: 'note' | 'tag' | 'signup'; id: string; title: string; body?: string }

const KIND = {
  note: { icon: StickyNote, color: STAGE_COLOR.loyal },
  tag: { icon: Tag, color: SERIES.warn },
  signup: { icon: UserPlus, color: SERIES.newer },
} as const

/** Notes, tags and sign-ups, newest first, as one timeline. */
export function ActivityCard({ snapshot, className = '' }: { snapshot: CrmSnapshot; className?: string }) {
  const { num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const ago = useAgo()
  const events: Event[] = [
    ...snapshot.recentNotes.map((n, i) => ({ key: `n${i}`, at: n.createdAt, kind: 'note' as const, id: n.userId, title: t('crmBoard.activity.note', { admin: n.adminName, name: n.customerName }), body: n.body })),
    ...snapshot.recentTags.map((x, i) => ({ key: `t${i}`, at: x.createdAt, kind: 'tag' as const, id: x.userId, title: t('crmBoard.activity.tag', { name: x.name, tag: x.tag }) })),
    ...snapshot.recentSignups.map(s => ({ key: `s${s.id}`, at: s.createdAt, kind: 'signup' as const, id: s.id, title: t('crmBoard.activity.signup', { name: s.name }) })),
  ]
    .filter(e => e.at)
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, 9)
  return (
    <BoardCard title={t('crmBoard.activity.title')} hint={t('crmBoard.activity.hint', { n: num(snapshot.leadsThisWeek) })} className={className}>
      {!events.length ? (
        <EmptyNote>{t('crmBoard.activity.empty')}</EmptyNote>
      ) : (
        <ol className="relative">
          <span aria-hidden="true" className="absolute bottom-3 start-[13px] top-3 w-px bg-border-default" />
          {events.map(e => {
            const k = KIND[e.kind]
            const Icon = k.icon
            return (
              <li key={e.key} className="relative">
                <AdminLink href={`/admin/customers/${e.id}`} className="-mx-2 flex gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-surface-secondary">
                  <span className="relative z-[1] mt-0.5 flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-surface-elevated ring-1 ring-border-default">
                    <Icon className="h-3.5 w-3.5" style={{ color: k.color }} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13px] text-foreground">{e.title}</span>
                      <span className="shrink-0 text-[10px] tabular-nums text-foreground-muted">{ago(e.at)}</span>
                    </span>
                    {e.body && <span className="mt-0.5 line-clamp-2 block text-[11px] text-foreground-muted">{e.body}</span>}
                  </span>
                </AdminLink>
              </li>
            )
          })}
        </ol>
      )}
    </BoardCard>
  )
}
