'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { MAX_EXTRAS, type CatalogMeta, type WidgetConfig } from '@/lib/dashboards/types'
import type { WidgetContext } from '../query'
import { useWidgetText } from '../stores'
import type { NumberDef } from '@/lib/dashboards/defs'
import { fromDef, maxSeries, seriesOf, toOwn, toPage, withSeries, type BuiltinInfo } from './edit'
import { useLiveValues } from './live-values'
import { SeriesRows } from './SeriesRows'
import { ShowsField } from './ShowsField'

/** What a card shows: the page's own value, with more under it, or values chosen from the catalog. */
export function ValuesTab({
  cfg,
  onChange,
  page,
  def,
  catalog,
  groups,
  similar,
  ctx,
}: {
  cfg: WidgetConfig
  onChange: (cfg: WidgetConfig) => void
  /** The page's card this one is, or was. */
  page?: BuiltinInfo
  /** The page's number as a value of the catalog, when it is one. */
  def?: NumberDef
  catalog: CatalogMeta
  groups: string[]
  similar: string[]
  ctx: WidgetContext
}) {
  const { t } = useWidgetText()
  const kit = useTranslations('admin.adjust.cardKit')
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
            onChange={(v) => onChange(v === 'page' ? toPage(cfg, page) : cfg.builtin ? (def ? fromDef(cfg, def, page.kpi) : toOwn(cfg, fits, page.kpi)) : cfg)}
            options={[
              { value: 'page', label: t('adjust.pageValue') },
              { value: 'own', label: t('adjust.ownValues') },
            ]}
          />
          {cfg.builtin && <p className="text-xs text-foreground-muted">{def ? kit('defNote') : t('adjust.pageNote')}</p>}
        </div>
      )}
      {!cfg.builtin ? (
        <>
          <FormField label={maxSeries(cfg.type) > 1 ? t('form.metrics') : t('form.metric')}>
            <SeriesRows {...list} max={maxSeries(cfg.type)} colorsFrom={cfg.type === 'tile' ? 1 : 0} />
          </FormField>
          <ShowsField cfg={cfg} onChange={onChange} catalog={catalog} />
        </>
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
