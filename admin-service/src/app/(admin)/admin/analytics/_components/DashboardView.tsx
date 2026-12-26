'use client'

import { Suspense, lazy, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { Filter, SlidersHorizontal } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { api } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useAdjustable } from '@/components/admin/widgets/Adjustable'
import { useCardLook } from '@/components/admin/widgets/card-look'
import { FiltersField } from '@/components/admin/widgets/FiltersField'
import { WidgetGrid } from '@/components/admin/widgets/WidgetGrid'
import { useCatalog, useWidgetText } from '@/components/admin/widgets/stores'
import { RANGE_PRESETS, resolveRange } from '@/lib/dashboards/ranges'
import type { CatalogDimMeta, Compare, DashboardDoc, DashboardSettings, FilterSpec, RangeSpec, WidgetConfig } from '@/lib/dashboards/types'
import { istToday } from '@/lib/overview/period'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

// One dashboard: its dates, comparison and filters (saved with it when you may edit it), and its widgets.

const AdjustDialog = lazy(() => import('@/components/admin/widgets/adjust/AdjustDialog').then((m) => ({ default: m.AdjustDialog })))

/** `opener` lets the page header open the dashboard's settings (its "…" row on phones). */
export function DashboardView({ doc, onChange, opener }: { doc: DashboardDoc; onChange: (doc: DashboardDoc) => void; opener?: MutableRefObject<(() => void) | null> }) {
  const { t, dim, measure } = useWidgetText()
  const { catalog } = useCatalog()
  const [settings, setSettings] = useState<DashboardSettings>(doc.settings)
  /** The card whose settings are open ('': the first). */
  const [editing, setEditing] = useState<string | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  const lookFor = useCardLook()
  const [filtering, setFiltering] = useState(false)
  const [draftFilters, setDraftFilters] = useState<FilterSpec[]>(settings.filters)
  const region = useStoreConfig().region
  const today = istToday(new Date(), region?.timeZone)

  const period = useMemo(() => resolveRange(settings.range, null, today, region?.fyStartMonth), [settings.range, today, region?.fyStartMonth])
  const ctx = useMemo(() => ({ period, compare: settings.compare, filters: settings.filters }), [period, settings.compare, settings.filters])

  // Filters can use any dimension of the cubes the widgets read; each widget keeps the ones its cube has.
  const dims = useMemo(() => {
    if (!catalog) return [] as CatalogDimMeta[]
    const cubes = new Set(doc.layout.widgets.flatMap((w) => (w.series ?? []).map((s) => catalog.measures.find((m) => m.id === s.measure)?.cube)))
    const seen = new Map<string, CatalogDimMeta>()
    for (const c of catalog.cubes) if (cubes.has(c.id)) for (const d of c.dims) if (!seen.has(d.id)) seen.set(d.id, d)
    return [...seen.values()]
  }, [catalog, doc.layout.widgets])

  const patch = async (body: Record<string, unknown>) => {
    const { ok, data } = await api<{ dashboard: DashboardDoc }>(`/api/admin/analytics/dashboards/${doc.id}`, { method: 'PATCH', json: body })
    if (ok) onChange(data.dashboard)
    return ok ? null : (data.error ?? t('api.saveFailed'))
  }
  const update = (next: DashboardSettings) => {
    setSettings(next)
    if (doc.canEdit) patch({ settings: next })
  }

  const nameOf = (id: string) => {
    const w = doc.layout.widgets.find((x) => x.id === id)
    return w?.title ?? w?.series?.[0]?.label ?? (w?.series?.[0] ? measure(w.series[0].measure) : '')
  }
  const adjust = useAdjustable({ root: grid, nameOf, onOpen: setEditing })
  useEffect(() => {
    if (!opener) return
    opener.current = () => setEditing('')
    return () => {
      opener.current = null
    }
  }, [opener])

  const range = settings.range
  const rangeValue = range.kind === 'preset' ? range.preset : 'custom'
  const setRange = (r: RangeSpec) => update({ ...settings, range: r })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-48">
          <AdminSelect
            label={t('form.dates')}
            value={rangeValue}
            options={[...RANGE_PRESETS.map((p) => ({ value: p, label: t(`presets.${p}`) })), { value: 'custom', label: t('range.custom') }]}
            onChange={(v) => setRange(v === 'custom' ? { kind: 'custom', from: period.from, to: period.to } : { kind: 'preset', preset: v as (typeof RANGE_PRESETS)[number] })}
          />
        </div>
        {range.kind === 'custom' && (
          <>
            <div className="w-[calc(50%-0.375rem)] sm:w-40">
              <FormField label={t('form.from')}>
                <DatePicker aria-label={t('form.from')} value={range.from} max={range.to} onChange={(v) => v && setRange({ ...range, from: v })} />
              </FormField>
            </div>
            <div className="w-[calc(50%-0.375rem)] sm:w-40">
              <FormField label={t('form.to')}>
                <DatePicker aria-label={t('form.to')} value={range.to} min={range.from} max={today} onChange={(v) => v && setRange({ ...range, to: v })} />
              </FormField>
            </div>
          </>
        )}
        <FormField label={t('form.compare')}>
          <SegmentedControl<Compare>
            ariaLabel={t('form.compare')}
            value={settings.compare}
            onChange={(compare) => update({ ...settings, compare })}
            options={(['none', 'previous', 'year'] as const).map((v) => ({ value: v, label: t(`compare.${v}`) }))}
          />
        </FormField>
        <span className="flex-1" />
        <div className="flex items-center gap-1.5">
          {dims.length > 0 && (
            <button
              type="button"
              aria-label={t('form.filters')}
              title={t('form.filters')}
              onClick={() => {
                setDraftFilters(settings.filters)
                setFiltering(true)
              }}
              className={`relative h-control w-8 max-md:w-control inline-flex items-center justify-center rounded-lg border border-border-default bg-surface-elevated hover:bg-surface-secondary ${settings.filters.length ? 'text-accent-500' : 'text-foreground-secondary'}`}
            >
              <Filter className="w-4 h-4" />
              {settings.filters.length > 0 && <span className="absolute -top-1 -end-1 h-4 min-w-4 px-1 rounded-full bg-accent-500 text-[10px] leading-4 text-white">{settings.filters.length}</span>}
            </button>
          )}
          {doc.canEdit && (
            <button type="button" onClick={() => setEditing('')} className="control-md max-md:hidden border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary">
              <SlidersHorizontal className="w-4 h-4" />
              {t('customizeDashboard')}
            </button>
          )}
        </div>
      </div>

      {settings.filters.length > 0 && (
        <p className="text-xs text-foreground-muted">
          {settings.filters.map((f) => `${dims.find((d) => d.id === f.dim) ? dim(dims.find((d) => d.id === f.dim)!.label) : f.dim} ${t(`ops.${f.op}`)} ${f.values.join(', ')}`).join(' · ')}
        </p>
      )}

      {doc.layout.widgets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border-default bg-surface-elevated p-8 text-center text-sm text-foreground-muted">{doc.canEdit ? t('emptyDashboard') : t('emptyShared')}</div>
      ) : (
        <WidgetGrid kind="blocks" widgets={doc.layout.widgets} builtin={() => null} ctx={ctx} rootRef={grid} root={doc.canEdit ? { 'data-widget-area': 'analytics', ...adjust.handlers } : undefined} lead={doc.canEdit && adjust.hint}>
          {doc.canEdit && adjust.ui}
        </WidgetGrid>
      )}

      {editing !== null && (
        <Suspense fallback={null}>
          <AdjustDialog
            onClose={() => setEditing(null)}
            area="analytics"
            kind="blocks"
            follow="dashboard"
            widgets={doc.layout.widgets}
            start={editing || undefined}
            lookFor={lookFor}
            ctx={ctx}
            onPage={(id) => (id ? (grid.current?.querySelector<HTMLElement>(`[data-widget="${id}"]`) ?? null) : grid.current)}
            onSave={(widgets: WidgetConfig[]) => patch({ layout: { v: 1, widgets } })}
          />
        </Suspense>
      )}

      <Dialog
        open={filtering}
        onClose={() => setFiltering(false)}
        title={t('form.filters')}
        description={t('filtersHint')}
        size="lg"
        footer={
          <div className="flex w-full justify-end gap-2">
            <FormButton type="button" variant="secondary" onClick={() => setDraftFilters([])}>
              {t('clearFilters')}
            </FormButton>
            <FormButton
              type="button"
              onClick={() => {
                update({ ...settings, filters: draftFilters.filter((f) => f.values.some((v) => v !== '')) })
                setFiltering(false)
              }}
            >
              {t('apply')}
            </FormButton>
          </div>
        }
      >
        <FiltersField dims={dims} value={draftFilters} onChange={setDraftFilters} />
      </Dialog>
    </div>
  )
}
