'use client'

import { FormField } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { MAX_EXTRAS, type CatalogMeta, type WidgetConfig } from '@/lib/dashboards/types'
import type { WidgetContext } from '../query'
import { useWidgetText } from '../stores'
import { maxSeries, seriesOf, toOwn, toPage, withSeries, type BuiltinInfo } from './edit'
import { useLiveValues } from './live-values'
import { SeriesRows } from './SeriesRows'

/** What a card shows: the page's own value, with more under it, or values chosen from the catalog. */
export function ValuesTab({
  cfg,
  onChange,
  page,
  catalog,
  groups,
  similar,
  ctx,
}: {
  cfg: WidgetConfig
  onChange: (cfg: WidgetConfig) => void
  /** The page's card this one is, or was. */
  page?: BuiltinInfo
  catalog: CatalogMeta
  groups: string[]
  similar: string[]
  ctx: WidgetContext
}) {
  const { t } = useWidgetText()
  const live = useLiveValues(cfg.range, ctx)
  const rows = seriesOf(cfg)
  const fits = similar[0] ?? catalog.measures.find((m) => m.group === groups[0])?.id ?? catalog.measures[0]?.id
  const list = { catalog, groups, similar, live, rows, onChange: (series: typeof rows) => onChange(withSeries(cfg, series)) }
  return (
    <div className="space-y-5">
      {page && fits && (
        <div className="space-y-2">
          <SegmentedControl
            ariaLabel={t('form.metric')}
            value={cfg.builtin ? 'page' : 'own'}
            onChange={(v) => onChange(v === 'page' ? toPage(cfg, page) : cfg.builtin ? toOwn(cfg, fits, page.kpi) : cfg)}
            options={[
              { value: 'page', label: t('adjust.pageValue') },
              { value: 'own', label: t('adjust.ownValues') },
            ]}
          />
          {cfg.builtin && <p className="text-xs text-foreground-muted">{t('adjust.pageNote')}</p>}
        </div>
      )}
      {!cfg.builtin ? (
        <FormField label={maxSeries(cfg.type) > 1 ? t('form.metrics') : t('form.metric')}>
          <SeriesRows {...list} max={maxSeries(cfg.type)} colorsFrom={cfg.type === 'tile' ? 1 : 0} />
        </FormField>
      ) : (
        page?.kpi && (
          <FormField label={t('adjust.further')}>
            <SeriesRows {...list} min={0} max={MAX_EXTRAS} />
          </FormField>
        )
      )}
    </div>
  )
}
