'use client'

import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormField } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import Toggle from '@/components/ui/Toggle'
import { CALCS, DERIVES, isDimChart, isTimeChart, type CatalogMeta, type WidgetConfig } from '@/lib/dashboards/types'

// What a card's values show besides themselves: a value worked out from the first two, the rest past the top ones,
// and each step as a running total, a recent average or a share of the whole.

const DERIVED_TYPES = new Set(['tile', 'number', 'progress', 'gauge', 'table', 'line', 'area', 'bar', 'combo', 'multi'])

export function ShowsField({ cfg, onChange, catalog }: { cfg: WidgetConfig; onChange: (cfg: WidgetConfig) => void; catalog: CatalogMeta }) {
  // i18n-keys: admin.adjust.cardKit.calc.*
  // i18n-keys: admin.adjust.cardKit.derive.*
  const t = useTranslations('admin.adjust.cardKit')
  const set = (patch: Partial<WidgetConfig>) => onChange({ ...cfg, ...patch })
  const series = cfg.series ?? []
  const time = isTimeChart(cfg.type) || cfg.type === 'heat'
  const byDim = isDimChart(cfg.type) || (cfg.type === 'table' && !!cfg.dim)
  const adds = !!catalog.measures.find((m) => m.id === series[0]?.measure)?.adds
  const calcs = time ? CALCS : byDim ? (['share'] as const) : []
  const canDerive = series.length > 1 && DERIVED_TYPES.has(cfg.type)
  if (!calcs.length && !canDerive && !(byDim && adds)) return null
  return (
    <div className="space-y-5">
      {canDerive && (
        <FormField label={t('deriveLabel')} hint={t('deriveHint')}>
          <AdminSelect
            ariaLabel={t('deriveLabel')}
            value={cfg.derive ?? ''}
            onChange={(v) => set({ derive: (v || undefined) as WidgetConfig['derive'] })}
            options={[{ value: '', label: t('derive.none') }, ...DERIVES.map((d) => ({ value: d, label: t(`derive.${d}`) }))]}
          />
        </FormField>
      )}
      {calcs.length > 0 && (
        <FormField label={t('calcLabel')}>
          <SegmentedControl
            ariaLabel={t('calcLabel')}
            value={cfg.calc ?? ''}
            onChange={(v) => set({ calc: (v || undefined) as WidgetConfig['calc'] })}
            options={[{ value: '', label: t('calc.none') }, ...calcs.map((c) => ({ value: c, label: t(`calc.${c}`) }))]}
          />
        </FormField>
      )}
      {byDim && adds && <Toggle size="sm" checked={!!cfg.others} onChange={(on) => set({ others: on || undefined })} label={t('othersToggle')} />}
    </div>
  )
}

/** How a chart over time draws its values: bars on each other or side by side, numbers on the marks, the colour key. */
export function ChartOptions({ cfg, onChange }: { cfg: WidgetConfig; onChange: (cfg: WidgetConfig) => void }) {
  const t = useTranslations('admin.adjust.cardKit')
  const set = (patch: Partial<WidgetConfig>) => onChange({ ...cfg, ...patch })
  if (!isTimeChart(cfg.type) || cfg.type === 'multi') return null
  const several = (cfg.series?.length ?? 0) > 1 || !!cfg.split
  const bars = cfg.type === 'bar' || cfg.type === 'combo'
  return (
    <div className="space-y-5">
      {bars && several && (
        <FormField label={t('stackLabel')}>
          <SegmentedControl
            ariaLabel={t('stackLabel')}
            value={cfg.stack ?? ''}
            onChange={(v) => set({ stack: (v || undefined) as WidgetConfig['stack'] })}
            options={[
              { value: '', label: t('stack.auto') },
              { value: 'stack', label: t('stack.stack') },
              { value: 'group', label: t('stack.group') },
            ]}
          />
        </FormField>
      )}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Toggle size="sm" checked={!!cfg.labels} onChange={(on) => set({ labels: on || undefined })} label={t('labels')} />
        {several && <Toggle size="sm" checked={cfg.legend !== false} onChange={(on) => set({ legend: on ? undefined : false })} label={t('legend')} />}
      </div>
    </div>
  )
}
