'use client'

import { Plus, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import DatePicker from '@/components/ui/DatePicker'
import { FormField, FormGrid, NumberInput, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { PALETTE, PALETTE_KEYS } from '@/lib/dashboards/format'
import { RANGE_PRESETS } from '@/lib/dashboards/ranges'
import { GRAINS, MAX_LIMIT, MAX_SERIES, WIDGET_TYPES, isDimChart, isTimeChart, type CatalogDimMeta, type CatalogMeta, type Compare, type RangeSpec, type WidgetConfig, type WidgetType } from '@/lib/dashboards/types'
import { istToday, addDays } from '@/lib/overview/period'
import { FiltersField } from './FiltersField'
import { MetricPicker } from './MetricPicker'
import { useWidgetText } from './stores'

// One widget's settings: what it measures, how it is drawn, over which dates, and its size.

const MULTI = new Set<WidgetType>(['line', 'area', 'bar', 'number', 'table', 'funnel'])
const COLORED = new Set<WidgetType>(['number', 'progress', 'line', 'area', 'bar'])

/** Dimensions every series' cube has, so filters and group-by work across all of them. */
export function sharedDims(catalog: CatalogMeta, cfg: WidgetConfig): CatalogDimMeta[] {
  const cubes = [...new Set((cfg.series ?? []).map((s) => catalog.measures.find((m) => m.id === s.measure)?.cube).filter(Boolean))]
  if (!cubes.length) return []
  const lists = cubes.map((c) => catalog.cubes.find((x) => x.id === c)?.dims ?? [])
  return lists[0].filter((d) => lists.every((l) => l.some((x) => x.id === d.id)))
}

export interface BuiltinInfo {
  id: string
  label: string
  /** A KPI card: its label and sub line can be renamed. */
  kpi: boolean
  /** Has a title that can be renamed. */
  titled: boolean
}

export function WidgetForm({
  cfg,
  onChange,
  catalog,
  kind,
  builtin,
  pageRange,
}: {
  cfg: WidgetConfig
  onChange: (cfg: WidgetConfig) => void
  catalog: CatalogMeta
  kind: 'kpis' | 'blocks'
  builtin?: BuiltinInfo
  /** Offer "follow the page's dates" (false on Analytics dashboards, where it means the dashboard's). */
  pageRange: 'page' | 'dashboard'
}) {
  const text = useWidgetText()
  const { t } = text
  const timeZone = useStoreConfig().region?.timeZone
  const set = (patch: Partial<WidgetConfig>) => onChange({ ...cfg, ...patch })
  const series = cfg.series ?? []
  const dims = sharedDims(catalog, cfg)
  const time = isTimeChart(cfg.type)
  const sized = !(kind === 'kpis' && (cfg.type === 'tile' || builtin))
  const tall = time || isDimChart(cfg.type) || cfg.type === 'table' || cfg.type === 'funnel'

  const sizeFields = sized && (
    <FormGrid cols={2}>
      <FormField label={t('form.width')}>
        <SegmentedControl ariaLabel={t('form.width')} value={String(cfg.w)} onChange={(v) => set({ w: +v as WidgetConfig['w'] })} options={['1', '2', '3', '4'].map((v) => ({ value: v, label: t(`widths.${v}`) }))} />
      </FormField>
      {tall && (
        <FormField label={t('form.height')}>
          <SegmentedControl ariaLabel={t('form.height')} value={String(cfg.h)} onChange={(v) => set({ h: +v as WidgetConfig['h'] })} options={['1', '2', '3'].map((v) => ({ value: v, label: t(`heights.${v}`) }))} />
        </FormField>
      )}
    </FormGrid>
  )

  if (builtin) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-foreground-secondary">{t('form.builtinNote', { name: builtin.label || t('pageItem') })}</p>
        {(builtin.kpi || builtin.titled) && (
          <FormField label={t('form.title')} hint={t('form.blankKeeps')}>
            <TextInput value={cfg.title ?? ''} maxLength={80} placeholder={builtin.label} onChange={(e) => set({ title: e.target.value || undefined })} />
          </FormField>
        )}
        {builtin.kpi && (
          <FormField label={t('form.sub')}>
            <TextInput value={cfg.sub ?? ''} maxLength={120} onChange={(e) => set({ sub: e.target.value || undefined })} />
          </FormField>
        )}
        {sizeFields}
        <button
          type="button"
          onClick={() => onChange({ id: cfg.id, type: builtin.kpi ? 'tile' : 'line', w: cfg.w, h: builtin.kpi ? 1 : 2, title: cfg.title, series: [] })}
          className="text-sm text-accent-500 hover:text-accent-600"
        >
          {t('form.useOwnMetric')}
        </button>
      </div>
    )
  }

  const range: RangeSpec = cfg.range ?? { kind: 'page' }
  const rangeValue = range.kind === 'preset' ? range.preset : range.kind
  const rangeOptions = [{ value: 'page', label: t(`range.${pageRange}`) }, ...RANGE_PRESETS.map((p) => ({ value: p, label: t(`presets.${p}`) })), { value: 'custom', label: t('range.custom') }]
  const today = istToday(new Date(), timeZone)
  const showCompare = !cfg.split && !isDimChart(cfg.type) && cfg.type !== 'table' && cfg.type !== 'funnel'
  const groupBy = isDimChart(cfg.type) || cfg.type === 'table' || (time && series.length === 1)
  const setSeries = (i: number, patch: Partial<(typeof series)[number]>) => set({ series: series.map((s, j) => (j === i ? { ...s, ...patch } : s)) })

  return (
    <div className="space-y-4">
      <FormField label={t('form.type')}>
        <AdminSelect
          ariaLabel={t('form.type')}
          value={cfg.type}
          options={WIDGET_TYPES.map((v) => ({ value: v, label: t(`types.${v}`) }))}
          onChange={(v) => {
            const type = v as WidgetType
            const next: Partial<WidgetConfig> = { type }
            if (!MULTI.has(type)) next.series = series.slice(0, 1)
            if (isDimChart(type) && !cfg.dim && dims[0]) next.dim = dims[0].id
            if (!isTimeChart(type)) next.split = undefined
            if (type !== 'tile' && cfg.type === 'tile' && cfg.h === 1) next.h = 2
            set(next)
          }}
        />
      </FormField>

      <FormField label={series.length > 1 ? t('form.metrics') : t('form.metric')}>
        <div className="space-y-2">
          {(series.length ? series : [{ measure: '' }]).map((s, i) => (
            <div key={i} className="space-y-1.5">
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <MetricPicker catalog={catalog} value={s.measure || undefined} onChange={(measure) => (series.length ? setSeries(i, { measure }) : set({ series: [{ measure }] }))} />
                </div>
                {series.length > 1 && (
                  <button type="button" aria-label={t('form.removeMetric')} title={t('form.removeMetric')} onClick={() => set({ series: series.filter((_, j) => j !== i) })} className="h-control w-8 shrink-0 inline-flex items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary">
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              {series.length > 1 && (
                <TextInput aria-label={t('form.seriesLabel')} placeholder={t('form.seriesLabel')} value={s.label ?? ''} maxLength={60} onChange={(e) => setSeries(i, { label: e.target.value || undefined })} />
              )}
            </div>
          ))}
          {MULTI.has(cfg.type) && !cfg.split && series.length > 0 && series.length < MAX_SERIES && (
            <button type="button" onClick={() => set({ series: [...series, { measure: series[series.length - 1].measure }] })} className="inline-flex items-center gap-1.5 text-sm text-accent-500 hover:text-accent-600">
              <Plus className="w-4 h-4" />
              {t('form.addMetric')}
            </button>
          )}
        </div>
      </FormField>

      {groupBy && dims.length > 0 && (
        <FormField label={time ? t('form.splitBy') : t('form.groupBy')}>
          <AdminSelect
            ariaLabel={time ? t('form.splitBy') : t('form.groupBy')}
            value={time ? (cfg.split ? (cfg.dim ?? '') : '') : (cfg.dim ?? '')}
            options={[...(isDimChart(cfg.type) ? [] : [{ value: '', label: t('form.none') }]), ...dims.map((d) => ({ value: d.id, label: text.dim(d.label) }))]}
            onChange={(v) => (time ? set({ dim: v || undefined, split: v ? true : undefined, compare: v ? undefined : cfg.compare }) : set({ dim: v || undefined }))}
          />
        </FormField>
      )}

      {(time || (cfg.type === 'table' && !cfg.dim)) && (
        <FormField label={t('form.grain')}>
          <AdminSelect ariaLabel={t('form.grain')} value={cfg.grain ?? (cfg.type === 'table' ? '' : 'auto')} options={[...(cfg.type === 'table' ? [{ value: '', label: t('form.totalsOnly') }] : []), ...GRAINS.map((g) => ({ value: g, label: t(`grains.${g}`) }))]} onChange={(v) => set({ grain: (v || undefined) as WidgetConfig['grain'] })} />
        </FormField>
      )}

      <FormField label={t('form.dates')}>
        <AdminSelect
          ariaLabel={t('form.dates')}
          value={rangeValue}
          options={rangeOptions}
          onChange={(v) =>
            set({ range: v === 'page' ? undefined : v === 'custom' ? { kind: 'custom', from: addDays(today, -29), to: today } : { kind: 'preset', preset: v as (typeof RANGE_PRESETS)[number] } })
          }
        />
      </FormField>
      {range.kind === 'custom' && (
        <FormGrid cols={2}>
          <FormField label={t('form.from')}>
            <DatePicker aria-label={t('form.from')} value={range.from} max={range.to} onChange={(v) => v && set({ range: { ...range, from: v } })} />
          </FormField>
          <FormField label={t('form.to')}>
            <DatePicker aria-label={t('form.to')} value={range.to} min={range.from} max={today} onChange={(v) => v && set({ range: { ...range, to: v } })} />
          </FormField>
        </FormGrid>
      )}

      {showCompare && (
        <FormField label={t('form.compare')}>
          <SegmentedControl<Compare | 'default'>
            ariaLabel={t('form.compare')}
            value={cfg.compare ?? 'default'}
            onChange={(v) => set({ compare: v === 'default' ? undefined : v })}
            options={(['default', 'none', 'previous', 'year'] as const).map((v) => ({ value: v, label: t(`compare.${v}`) }))}
          />
        </FormField>
      )}

      {dims.length > 0 && (
        <FormField label={t('form.filters')}>
          <FiltersField dims={dims} value={cfg.filters ?? []} onChange={(filters) => set({ filters: filters.length ? filters : undefined })} />
        </FormField>
      )}

      {cfg.type === 'progress' && (
        <FormField label={t('form.target')}>
          <NumberInput value={cfg.target ?? ''} min={0} onChange={(e) => set({ target: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </FormField>
      )}
      {cfg.dim && !time && (
        <FormField label={t('form.limit')}>
          <NumberInput value={cfg.limit ?? 10} min={1} max={MAX_LIMIT} onChange={(e) => set({ limit: Math.min(MAX_LIMIT, Math.max(1, Math.round(Number(e.target.value) || 10))) })} />
        </FormField>
      )}

      <FormGrid cols={2}>
        <FormField label={t('form.title')} hint={t('form.blankNames')}>
          <TextInput value={cfg.title ?? ''} maxLength={80} onChange={(e) => set({ title: e.target.value || undefined })} />
        </FormField>
        <FormField label={t('form.sub')}>
          <TextInput value={cfg.sub ?? ''} maxLength={120} onChange={(e) => set({ sub: e.target.value || undefined })} />
        </FormField>
      </FormGrid>

      {COLORED.has(cfg.type) && (
        <FormField label={t('form.color')}>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('form.color')}>
            {PALETTE_KEYS.map((k, i) => {
              const on = (cfg.color ?? PALETTE_KEYS[0]) === k
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={t(`colors.${k}`)}
                  title={t(`colors.${k}`)}
                  onClick={() => set({ color: i === 0 ? undefined : k })}
                  className={`h-7 w-7 rounded-full border-2 ${on ? 'border-foreground' : 'border-transparent'}`}
                  style={{ background: PALETTE[k] }}
                />
              )
            })}
          </div>
        </FormField>
      )}

      {sizeFields}
    </div>
  )
}
