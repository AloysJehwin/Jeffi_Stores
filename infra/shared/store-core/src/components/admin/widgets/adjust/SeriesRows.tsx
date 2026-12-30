'use client'

import { useRef, useState } from 'react'
import { ArrowUp, Filter, Plus, X } from 'lucide-react'
import { TextInput } from '@/components/admin/kit/form'
import Popover from '@/components/ui/Popover'
import { colorOf } from '@/lib/dashboards/format'
import type { CatalogMeta, SeriesSpec } from '@/lib/dashboards/types'
import { FiltersField } from '../FiltersField'
import { MetricPicker } from '../MetricPicker'
import { useWidgetText } from '../stores'
import { ColorField } from './ColorField'
import { sharedDims } from './edit'
import type { LiveValues } from './live-values'

const ICON = 'control-md control-icon shrink-0 text-foreground-muted hover:bg-surface-secondary hover:text-foreground'

/** The values of a card, one block each: which value, its name, its colour, and which of its records count. */
export function SeriesRows({
  rows,
  onChange,
  catalog,
  groups,
  similar,
  live,
  min = 1,
  max,
  colorsFrom = 0,
}: {
  rows: SeriesSpec[]
  onChange: (rows: SeriesSpec[]) => void
  catalog: CatalogMeta
  groups: string[]
  similar: string[]
  live: LiveValues
  min?: number
  max: number
  /** The first row with a colour of its own (a KPI card's main value takes the card's). */
  colorsFrom?: number
}) {
  const { t } = useWidgetText()
  const set = (i: number, patch: Partial<SeriesSpec>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  // The next value offered: one that is like the card, else of the same kind as the last.
  const next = () => {
    const used = new Set(rows.map((r) => r.measure))
    const last = catalog.measures.find((m) => m.id === rows[rows.length - 1]?.measure)
    const near = [...similar, ...catalog.measures.filter((m) => m.cube === last?.cube).map((m) => m.id), ...catalog.measures.filter((m) => m.group === groups[0]).map((m) => m.id), ...catalog.measures.map((m) => m.id)]
    return near.find((id) => !used.has(id))
  }
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <SeriesRow
          key={i}
          row={r}
          set={(patch) => set(i, patch)}
          up={i > 0 ? () => onChange([...rows.slice(0, i - 1), r, rows[i - 1], ...rows.slice(i + 1)]) : undefined}
          remove={rows.length > min ? () => onChange(rows.filter((_, j) => j !== i)) : undefined}
          color={i >= colorsFrom ? { shown: colorOf(r.color, i) } : undefined}
          {...{ catalog, groups, similar, live }}
        />
      ))}
      {rows.length < max && (
        <button
          type="button"
          onClick={() => {
            const measure = next()
            if (measure) onChange([...rows, { measure }])
          }}
          className="control-md w-full border border-dashed border-border-default font-medium text-accent-500 hover:bg-surface-secondary"
        >
          <Plus className="h-4 w-4" aria-hidden />
          {t('form.addMetric')}
        </button>
      )}
    </div>
  )
}

function SeriesRow({
  row,
  set,
  up,
  remove,
  color,
  catalog,
  groups,
  similar,
  live,
}: {
  row: SeriesSpec
  set: (patch: Partial<SeriesSpec>) => void
  up?: () => void
  remove?: () => void
  color?: { shown: string }
  catalog: CatalogMeta
  groups: string[]
  similar: string[]
  live: LiveValues
}) {
  const { t, measure } = useWidgetText()
  const dims = sharedDims(catalog, [row])
  const filtering = !!row.filters?.length
  const [coloring, setColoring] = useState(false)
  const dot = useRef<HTMLButtonElement>(null)
  return (
    <div className="space-y-2 rounded-xl border border-border-default bg-surface p-3">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <MetricPicker catalog={catalog} value={row.measure} groups={groups} similar={similar} live={live} onChange={(id) => set({ measure: id, filters: undefined })} />
        </div>
        {up && (
          <button type="button" onClick={up} aria-label={t('moveUp')} title={t('moveUp')} className={ICON}>
            <ArrowUp className="h-4 w-4" />
          </button>
        )}
        {remove && (
          <button type="button" onClick={remove} aria-label={t('form.removeMetric')} title={t('form.removeMetric')} className={ICON}>
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="flex items-center gap-1">
        <TextInput aria-label={t('adjust.shownName')} placeholder={t('adjust.shownAs', { name: measure(row.measure) })} value={row.label ?? ''} maxLength={60} onChange={(e) => set({ label: e.target.value || undefined })} />
        {color && (
          <>
            <button ref={dot} type="button" aria-expanded={coloring} aria-label={t('form.color')} title={t('form.color')} onClick={() => setColoring((o) => !o)} className={ICON}>
              <span className="h-4 w-4 rounded-full" style={{ background: color.shown }} />
            </button>
            <Popover open={coloring} anchor={dot} placement="bottom-end" onDismiss={() => setColoring(false)} role="dialog" aria-label={t('form.color')} className="w-64 rounded-xl border border-border-default bg-surface-elevated p-3 shadow-lg">
              <ColorField label={t('form.color')} value={row.color} onChange={(c) => set({ color: c })} />
            </Popover>
          </>
        )}
        {dims.length > 0 && (
          <button type="button" aria-pressed={filtering} aria-label={t('adjust.only')} title={t('adjust.only')} onClick={() => set({ filters: filtering ? undefined : [{ dim: dims[0].id, op: 'is', values: [] }] })} className={`${ICON} ${filtering ? '!text-accent-500' : ''}`}>
            <Filter className="h-4 w-4" />
          </button>
        )}
      </div>
      {filtering && (
        <div className="border-t border-border-default pt-2">
          <p className="mb-2 text-xs font-medium text-foreground-secondary">{t('adjust.only')}</p>
          <FiltersField dims={dims} value={row.filters ?? []} onChange={(f) => set({ filters: f.length ? f : undefined })} />
        </div>
      )}
    </div>
  )
}
