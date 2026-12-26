'use client'

import { useEffect, useMemo, useState } from 'react'
import { Plus, Search } from 'lucide-react'
import type { CatalogMeta } from '@/lib/dashboards/types'
import { findMetrics, useMetrics } from '../MetricPicker'
import type { WidgetContext } from '../query'
import { useWidgetText } from '../stores'
import { useLiveValues } from './live-values'

/** Every value a card can show, one group at a time, with what it comes to now. A press adds a card for it. */
export function Library({ catalog, groups, ctx, onAdd }: { catalog: CatalogMeta; groups: string[]; ctx: WidgetContext; onAdd: (measure: string) => void }) {
  const { t, group: groupName } = useWidgetText()
  const [q, setQ] = useState('')
  const all = useMetrics(catalog, groups)
  const own = useMemo(() => groups.filter((g) => all.some((x) => x.m.group === g)), [groups, all])
  const [group, setGroup] = useState(own[0])
  const shown = q.trim() ? findMetrics(all, q).slice(0, 48) : all.filter((x) => x.m.group === group)
  const ids = shown.map((x) => x.m.id).join()
  const { want, of: valueOf } = useLiveValues(undefined, ctx)
  useEffect(() => {
    if (ids) want(ids.split(','))
  }, [ids, want])
  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label={t('searchMetrics')}
          placeholder={t('searchMetrics')}
          className="field-md w-full border border-border-default bg-surface !ps-9 text-foreground placeholder:text-foreground-muted focus:border-accent-500 focus:outline-none"
        />
      </div>
      {!q.trim() && (
        <div role="group" aria-label={t('adjust.groups')} className="flex flex-wrap gap-1.5 max-md:-mx-4 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-4 max-md:pb-1">
          {own.map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={g === group}
              onClick={() => setGroup(g)}
              className={`control-sm shrink-0 border ${g === group ? 'border-accent-500 bg-accent-500/5 font-medium text-accent-500' : 'border-border-default bg-surface text-foreground-secondary hover:bg-surface-secondary'}`}
            >
              {groupName(g)}
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 && <p className="text-sm text-foreground-muted">{t('noMetrics')}</p>}
      <ul className="grid grid-cols-2 gap-2">
        {shown.map(({ m, name, group: of }) => (
          <li key={m.id} className="list-none">
            <button type="button" onClick={() => onAdd(m.id)} className="group flex h-full w-full flex-col items-start gap-1 rounded-xl border border-border-default bg-surface px-3 py-2.5 max-md:min-h-control text-start hover:border-accent-500">
              <span className="flex w-full items-start justify-between gap-2 text-xs text-foreground-muted">
                <span className="min-w-0 break-words">{q.trim() ? `${of} · ${name}` : name}</span>
                <Plus className="h-4 w-4 shrink-0 group-hover:text-accent-500" aria-hidden />
              </span>
              <span className="min-h-6 text-base font-bold tabular-nums text-foreground">{valueOf(m.id) ?? <span className="inline-block h-4 w-12 animate-pulse rounded bg-surface-secondary align-middle" />}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
