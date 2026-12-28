'use client'

import AdminSelect from '@/components/admin/AdminSelect'
import { FormField, NumberInput } from '@/components/admin/kit/form'
import { DEFAULT_LIMIT, MAX_LIMIT, isDimChart, isTimeChart, type CatalogDimMeta, type WidgetConfig } from '@/lib/dashboards/types'
import { NotFollowed, useNotFollowed } from '../CardParts'
import { FiltersField } from '../FiltersField'
import type { WidgetContext } from '../query'
import { useWidgetText } from '../stores'

/** Which records count, how they are grouped, and how many groups show. */
export function FiltersTab({ cfg, onChange, dims, ctx = {} }: { cfg: WidgetConfig; onChange: (cfg: WidgetConfig) => void; dims: CatalogDimMeta[]; ctx?: WidgetContext }) {
  const { t, dim } = useWidgetText()
  const notFollowed = useNotFollowed(cfg, ctx)
  const skipped = <NotFollowed text={notFollowed} className="text-sm" />
  const set = (patch: Partial<WidgetConfig>) => onChange({ ...cfg, ...patch })
  const time = isTimeChart(cfg.type)
  const groups = !cfg.builtin && dims.length > 0 && (isDimChart(cfg.type) || cfg.type === 'table' || (time && cfg.series?.length === 1))
  const name = time ? t('form.splitBy') : t('form.groupBy')
  if (!dims.length)
    return (
      <div className="space-y-3">
        {skipped}
        <p className="text-sm text-foreground-muted">{t('adjust.noFields')}</p>
      </div>
    )
  return (
    <div className="space-y-5">
      {skipped}
      <FormField label={t('form.filters')} hint={cfg.filters?.length ? undefined : t('adjust.filtersHint')}>
        <FiltersField dims={dims} value={cfg.filters ?? []} onChange={(filters) => set({ filters: filters.length ? filters : undefined })} />
      </FormField>
      {groups && (
        <FormField label={name}>
          <AdminSelect
            ariaLabel={name}
            value={(time && !cfg.split ? '' : cfg.dim) ?? ''}
            options={[...(isDimChart(cfg.type) ? [] : [{ value: '', label: t('form.none') }]), ...dims.map((d) => ({ value: d.id, label: dim(d.label) }))]}
            onChange={(v) => set(time ? { dim: v || undefined, split: v ? true : undefined, compare: v ? undefined : cfg.compare } : { dim: v || undefined })}
          />
        </FormField>
      )}
      {groups && cfg.dim && !time && cfg.type !== 'map' && (
        <FormField label={t('form.limit')}>
          <NumberInput aria-label={t('form.limit')} inputMode="numeric" enterKeyHint="done" value={cfg.limit ?? DEFAULT_LIMIT} min={1} max={MAX_LIMIT} onChange={(e) => set({ limit: Math.min(MAX_LIMIT, Math.max(1, Math.round(Number(e.target.value) || DEFAULT_LIMIT))) })} />
        </FormField>
      )}
    </div>
  )
}
