'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronRight } from 'lucide-react'
import type { OverviewAttention } from '@/lib/crm/overview'
import type { AttentionItem } from '@/lib/shared/crm-insights-shared'
import { LabelRow, sizeOf, useOwnCard } from '@/components/admin/kit/own-card'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { AdminLink, BoardCard, EmptyNote, SERIES, SEVERITY_COLOR, useBoardFormats } from './ui'
import type { CrmSnapshot } from './data'
import type { Period } from '@/lib/overview/period'

interface Row {
  key: string
  severity: 'high' | 'medium' | 'low'
  title: string
  sub: string
  href: string
  chip?: string
}

const RANK = { high: 0, medium: 1, low: 2 } as const
const SHOWN = 6

/** Today's queue: open tasks, trends that slipped, and people waiting on a reply. */
export default function ActNow({ trends, people, tasks, period }: { trends: OverviewAttention[]; people: AttentionItem[]; tasks: CrmSnapshot['tasks']; period?: Period | null }) {
  const { inrShort, num } = useBoardFormats()
  const t = useTranslations('admin.customers')
  const [all, setAll] = useState(false)
  const trendRow = (a: OverviewAttention): Row => {
    const p = { ...a.params, count: a.params?.n ?? 0, n: num(a.params?.n ?? 0), amount: inrShort(a.params?.amount ?? 0) }
    // i18n-keys: admin.customers.crmBoard.attention.trend.*
    const known = t.has(`crmBoard.attention.trend.${a.key}.title`)
    return {
      key: a.key,
      severity: a.severity,
      title: known ? t(`crmBoard.attention.trend.${a.key}.title`, p) : a.label,
      sub: known ? t(`crmBoard.attention.trend.${a.key}.sub`, p) : a.sub,
      href: a.href,
    }
  }
  const rows: Row[] = [
    ...trends.map(trendRow),
    // Names and details come from the server as written; the kind is translated.
    // i18n-keys: admin.customers.crmBoard.attention.kind.*
    ...people.map((a, i) => ({ key: `${a.kind}-${i}`, severity: a.severity, title: a.label, sub: a.sub, href: a.href, chip: t(`crmBoard.attention.kind.${a.kind}`) })),
  ].sort((a, b) => RANK[a.severity] - RANK[b.severity])
  const shown = all ? rows : rows.slice(0, SHOWN)
  return (
    <BoardCard title={t('crmBoard.attention.title')} hint={t('crmBoard.attention.hint')} className="h-full">
      <WidgetArea area="crm.board.tasks" period={period} className="grid grid-cols-3 gap-2">
        <TaskTile key="mine" label={t('crmBoard.attention.mine')} value={tasks.mine} href="/admin/tasks?scope=mine&status=open" />
        <TaskTile key="overdue" label={t('crmBoard.attention.overdue')} value={tasks.overdue} href="/admin/tasks?status=overdue" alert />
        <TaskTile key="open" label={t('crmBoard.attention.open')} value={tasks.open} href="/admin/tasks?status=open" />
      </WidgetArea>
      <div className="mt-3 flex-1">
        {rows.length === 0 ? (
          <EmptyNote>{t('crm.attention.empty')}</EmptyNote>
        ) : (
          <ul>
            {shown.map(r => (
              <li key={r.key}>
                <AdminLink href={r.href} className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-surface-secondary">
                  <span aria-hidden="true" className="h-8 w-1 shrink-0 rounded-full" style={{ background: SEVERITY_COLOR[r.severity] }} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[13px] font-medium text-foreground">{r.title}</span>
                      {r.chip && <span className="shrink-0 rounded-full border border-border-default px-1.5 py-px text-[10px] text-foreground-muted">{r.chip}</span>}
                    </span>
                    <span className="block truncate text-[11px] text-foreground-muted" title={r.sub}>{r.sub}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-foreground-muted transition-opacity md:opacity-0 md:group-hover:opacity-100" />
                </AdminLink>
              </li>
            ))}
          </ul>
        )}
        {rows.length > SHOWN && (
          <button type="button" onClick={() => setAll(a => !a)} className="relative hit-44 mt-1 text-xs font-medium text-accent-600 hover:text-accent-500">
            {all ? t('crmBoard.attention.less') : t('crm.common.more', { n: rows.length - SHOWN })}
          </button>
        )}
      </div>
    </BoardCard>
  )
}

function TaskTile({ label, value, href, alert }: { label: string; value: number; href: string; alert?: boolean }) {
  const { num } = useBoardFormats()
  const { look, attrs, valueStyle, note, icon } = useOwnCard()
  const hot = alert && value > 0
  return (
    <AdminLink {...attrs} href={look?.href ?? href} className="rounded-xl border border-transparent bg-surface-secondary px-3 py-2.5 transition-colors hover:border-border-default">
      <p className={`${sizeOf(look, ['text-lg', 'text-xl', 'text-2xl'])} font-semibold leading-7 tabular-nums text-foreground`} style={valueStyle ?? { color: hot ? SERIES.bad : undefined }}>{num(value)}</p>
      <LabelRow icon={icon}>
        <p className="truncate text-[11px] text-foreground-muted">
          {label}
          {note}
        </p>
      </LabelRow>
      {look?.after}
    </AdminLink>
  )
}
