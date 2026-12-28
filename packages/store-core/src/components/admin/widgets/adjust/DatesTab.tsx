'use client'

import { useLocale } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormField, FormGrid } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import DatePicker, { formatDisplay } from '@/components/ui/DatePicker'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { RANGE_PRESETS, comparePeriod, resolveRange } from '@/lib/dashboards/ranges'
import { PICK_GRAINS, isDimChart, isTimeChart, type Compare, type DeltaAs, type Grain, type RangeSpec, type WidgetConfig } from '@/lib/dashboards/types'
import { addDays, istToday, type Period } from '@/lib/overview/period'
import type { WidgetContext } from '../query'
import { useCatalog, useWidgetText } from '../stores'

const NO_COMPARE = new Set(['hbar', 'pie', 'donut', 'table', 'funnel'])
export const compares = (cfg: WidgetConfig) => !cfg.split && (!!cfg.builtin || !NO_COMPARE.has(cfg.type))

/** The days a card covers and the ones it is compared with, in words. */
export function usePeriods(cfg: WidgetConfig, ctx: WidgetContext) {
  const locale = useLocale()
  const region = useStoreConfig().region
  const today = istToday(new Date(), region?.timeZone)
  const of = (range: RangeSpec | undefined) => resolveRange(range, ctx.period, today, region?.fyStartMonth)
  const day = (d: string) => formatDisplay(d, locale) || d
  const words = (p: Period) => (p.from === p.to ? day(p.from) : `${day(p.from)} – ${day(p.to)}`)
  const compare = cfg.compare ?? ctx.compare ?? (cfg.type === 'tile' ? 'previous' : 'none')
  const before = compares(cfg) ? comparePeriod(of(cfg.range), compare) : null
  return { today, words: (range: RangeSpec | undefined) => words(of(range)), before: before && words(before) }
}

/** The days a card covers, under its preview. */
export function Covers({ cfg, ctx }: { cfg: WidgetConfig; ctx: WidgetContext }) {
  const { t } = useWidgetText()
  const { words, before } = usePeriods(cfg, ctx)
  return (
    <>
      {words(cfg.range)}
      {before && ` · ${t('vsCompare', { value: before })}`}
    </>
  )
}

export function DatesTab({ cfg, onChange, ctx, follow }: { cfg: WidgetConfig; onChange: (cfg: WidgetConfig) => void; ctx: WidgetContext; follow: 'page' | 'dashboard' }) {
  const { t } = useWidgetText()
  const { today, words, before } = usePeriods(cfg, ctx)
  const set = (patch: Partial<WidgetConfig>) => onChange({ ...cfg, ...patch })
  const range = cfg.range ?? { kind: 'page' }
  const table = cfg.type === 'table' && !cfg.dim
  const steps = isTimeChart(cfg.type) || table || !!cfg.show?.spark
  const { catalog } = useCatalog()
  // A value kept by the day has no hours to step by.
  const daily = cfg.series?.some((s) => catalog?.measures.find((m) => m.id === s.measure)?.daily)
  const grains = daily ? PICK_GRAINS.filter((g) => g !== 'hour' && g !== 'hour_of_day') : PICK_GRAINS
  const choice = (on: boolean, spec: RangeSpec | undefined, name: string, days?: string) => (
    <button
      key={name}
      type="button"
      aria-pressed={on}
      onClick={() => set({ range: spec })}
      className={`min-w-0 rounded-xl border px-3 py-2 max-md:min-h-control text-start ${on ? 'border-accent-500 bg-accent-500/5' : 'border-border-default bg-surface hover:bg-surface-secondary'}`}
    >
      <span className="block text-sm font-medium text-foreground">{name}</span>
      {days && <span className="block text-xs text-foreground-muted"><bdi>{days}</bdi></span>}
    </button>
  )
  return (
    <div className="space-y-5">
      <FormField label={t('form.dates')}>
        <div role="group" aria-label={t('form.dates')} className="grid grid-cols-2 gap-2">
          {choice(range.kind === 'page', undefined, t(`range.${follow}`), ctx.period || follow === 'dashboard' ? words(undefined) : t('range.pageNone', { days: words(undefined) }))}
          {RANGE_PRESETS.map((preset) => {
            const spec: RangeSpec = { kind: 'preset', preset }
            return choice(range.kind === 'preset' && range.preset === preset, spec, t(`presets.${preset}`), words(spec))
          })}
          {choice(range.kind === 'custom', range.kind === 'custom' ? range : { kind: 'custom', from: addDays(today, -29), to: today }, t('range.custom'))}
        </div>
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
      {compares(cfg) && (
        <FormField label={t('form.compare')} hint={before ? t('vsCompare', { value: before }) : undefined}>
          <SegmentedControl<Compare | 'default'>
            ariaLabel={t('form.compare')}
            value={cfg.compare ?? 'default'}
            onChange={(v) => set({ compare: v === 'default' ? undefined : v })}
            options={(['default', 'none', 'previous', 'year'] as const).map((v) => ({ value: v, label: t(`compare.${v}`) }))}
          />
        </FormField>
      )}
      {!cfg.builtin && !isTimeChart(cfg.type) && !isDimChart(cfg.type) && before && cfg.show?.delta !== false && (
        <FormField label={t('adjust.changeAs')}>
          <SegmentedControl<DeltaAs | 'pct'>
            ariaLabel={t('adjust.changeAs')}
            value={cfg.deltaAs ?? 'pct'}
            onChange={(v) => set({ deltaAs: v === 'pct' ? undefined : v })}
            options={(['pct', 'abs', 'value'] as const).map((v) => ({ value: v, label: t(`adjust.changes.${v}`) }))}
          />
        </FormField>
      )}
      {steps && (
        <FormField label={t('form.grain')}>
          <AdminSelect
            ariaLabel={t('form.grain')}
            value={cfg.grain ?? (table ? '' : 'auto')}
            options={[...(table ? [{ value: '', label: t('form.totalsOnly') }] : []), ...grains.map((g) => ({ value: g, label: t(`grains.${g}`) }))]}
            onChange={(v) => set({ grain: (v || undefined) as Grain | undefined })}
          />
        </FormField>
      )}
    </div>
  )
}
