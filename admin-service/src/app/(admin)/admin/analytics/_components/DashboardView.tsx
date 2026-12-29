'use client'

import { Suspense, lazy, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { ChevronDown, Filter, SlidersHorizontal } from 'lucide-react'
import { useLocale } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { api } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useAdjustable } from '@/components/admin/widgets/Adjustable'
import type { SaveResult } from '@/components/admin/widgets/boards'
import { useCardLook } from '@/components/admin/widgets/card-look'
import { FiltersField } from '@/components/admin/widgets/FiltersField'
import { WidgetGrid } from '@/components/admin/widgets/WidgetGrid'
import { useCatalog, useWidgetText } from '@/components/admin/widgets/stores'
import { RANGE_PRESETS, resolveRange } from '@/lib/dashboards/ranges'
import type { CatalogDimMeta, Compare, DashboardDoc, DashboardSettings, FilterSpec, RangeSpec, WidgetConfig } from '@/lib/dashboards/types'
import { istToday, type Period } from '@/lib/overview/period'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

// One dashboard: its dates, comparison and filters (saved with it when you may edit it), and its widgets. A phone's top
// stays calm: one line says what the cards show, and its sheet holds the board, the dates, the comparison and the filters.

const AdjustDialog = lazy(() => import('@/components/admin/widgets/adjust/AdjustDialog').then((m) => ({ default: m.AdjustDialog })))

/** Two days as a short span in the page's language. */
export const daySpan = (locale: string, from: string, to: string) =>
  new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC', ...(from.slice(0, 4) !== to.slice(0, 4) && { year: 'numeric' }) }).formatRange(new Date(`${from}T00:00:00Z`), new Date(`${to}T00:00:00Z`))

/**
 * `opener` lets the page header open the dashboard's settings (its "…" row on phones). `boards` and `onBoard` switch
 * boards in a phone's sheet; from md up the page lists them itself.
 */
export function DashboardView({ doc, onChange, opener, boards, onBoard }: { doc: DashboardDoc; onChange: (doc: DashboardDoc) => void; opener?: MutableRefObject<(() => void) | null>; boards?: { value: string; label: string }[]; onBoard?: (id: string) => void }) {
  // i18n-keys: admin.analytics.view.*
  const { t, dim, measure } = useWidgetText()
  const locale = useLocale()
  const { catalog } = useCatalog()
  const [settings, setSettings] = useState<DashboardSettings>(doc.settings)
  /** The phone sheet's own copy while it is open: the cards change on Show results. */
  const [view, setView] = useState<DashboardSettings | null>(null)
  /** The card whose settings are open ('': the first). */
  const [editing, setEditing] = useState<string | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  const lookFor = useCardLook()
  const [filtering, setFiltering] = useState(false)
  const [draftFilters, setDraftFilters] = useState<FilterSpec[]>(settings.filters)
  const region = useStoreConfig().region
  const today = istToday(new Date(), region?.timeZone)

  const fy = region?.fyStartMonth
  const period = useMemo(() => resolveRange(settings.range, null, today, fy), [settings.range, today, fy])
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
  /** The cards. Saved by someone else since `since`: the page shows theirs and the editor goes on from it. */
  const saveCards = async (widgets: WidgetConfig[], since?: string): Promise<SaveResult> => {
    const { ok, data } = await api<{ dashboard?: DashboardDoc }>(`/api/admin/analytics/dashboards/${doc.id}`, { method: 'PATCH', json: { layout: { v: 1, widgets }, ...(since && { updatedAt: since }) } })
    if (data.dashboard) onChange(data.dashboard)
    if (ok) return null
    return since && data.dashboard ? { version: data.dashboard.updatedAt } : (data.error ?? t('api.saveFailed'))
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

  const span = (r: RangeSpec, p: Period) => (r.kind === 'preset' ? t(`presets.${r.preset}`) : daySpan(locale, p.from, p.to))
  const status = [
    boards && boards.length > 1 ? doc.name : null,
    span(settings.range, period),
    settings.compare === 'none' ? null : t(`view.${settings.compare}`),
    settings.filters.length ? t('view.filters', { count: settings.filters.length }) : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const show = () => {
    const next = { ...view!, filters: view!.filters.filter((f) => f.values.some((v) => v !== '')) }
    if (JSON.stringify(next) !== JSON.stringify(settings)) update(next)
    setView(null)
  }
  const compareField = (value: Compare, onPick: (c: Compare) => void) => (
    <FormField label={t('form.compare')}>
      <SegmentedControl<Compare> ariaLabel={t('form.compare')} value={value} onChange={onPick} options={(['none', 'previous', 'year'] as const).map((v) => ({ value: v, label: t(`compare.${v}`) }))} />
    </FormField>
  )

  return (
    <div className="space-y-4">
      <button
        type="button"
        data-part="view"
        aria-haspopup="dialog"
        aria-label={t('view.label', { status })}
        onClick={() => setView(settings)}
        className="flex min-h-control w-full items-center gap-2 rounded-lg border border-border-default bg-surface-elevated px-3 py-1.5 text-start text-sm text-foreground md:hidden"
      >
        <SlidersHorizontal className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden />
        <span className="min-w-0 flex-1 break-words">{status}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden />
      </button>
      <div className="flex flex-wrap items-end gap-3 max-md:hidden">
        <DatesFields range={settings.range} period={period} today={today} onChange={(range) => update({ ...settings, range })} row />
        {compareField(settings.compare, (compare) => update({ ...settings, compare }))}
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
        <p className="text-xs text-foreground-muted max-md:hidden">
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
            onSave={saveCards}
            version={doc.canEdit ? doc.updatedAt : undefined}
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

      {view && (
        <Dialog
          open
          onClose={() => setView(null)}
          title={t('view.title')}
          footer={
            <>
              <FormButton type="button" variant="secondary" disabled={!view.filters.length} onClick={() => setView({ ...view, filters: [] })}>
                {t('clearFilters')}
              </FormButton>
              <FormButton type="button" onClick={show}>
                {t('view.show')}
              </FormButton>
            </>
          }
        >
          <div className="space-y-4">
            {boards && boards.length > 1 && onBoard && (
              <AdminSelect
                label={t('dashboard')}
                value={doc.id}
                options={boards}
                onChange={(id) => {
                  setView(null)
                  if (id !== doc.id) onBoard(id)
                }}
              />
            )}
            <DatesFields range={view.range} period={resolveRange(view.range, null, today, fy)} today={today} onChange={(range) => setView({ ...view, range })} />
            {compareField(view.compare, (compare) => setView({ ...view, compare }))}
            {dims.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-sm font-medium text-foreground">{t('form.filters')}</h3>
                <p className="text-xs text-foreground-muted">{t('filtersHint')}</p>
                <FiltersField dims={dims} value={view.filters} onChange={(filters) => setView({ ...view, filters })} />
              </section>
            )}
          </div>
        </Dialog>
      )}
    </div>
  )
}

/** A preset or two days of its own. `row`: in the row of controls from md up; otherwise stacked, as in a sheet. */
function DatesFields({ range, period, today, onChange, row }: { range: RangeSpec; period: Period; today: string; onChange: (r: RangeSpec) => void; row?: boolean }) {
  const { t } = useWidgetText()
  const half = row ? 'w-[calc(50%-0.375rem)] sm:w-40' : 'min-w-0'
  const days = range.kind === 'custom' && (
    <>
      <div className={half}>
        <FormField label={t('form.from')}>
          <DatePicker aria-label={t('form.from')} value={range.from} max={range.to} onChange={(v) => v && onChange({ ...range, from: v })} />
        </FormField>
      </div>
      <div className={half}>
        <FormField label={t('form.to')}>
          <DatePicker aria-label={t('form.to')} value={range.to} min={range.from} max={today} onChange={(v) => v && onChange({ ...range, to: v })} />
        </FormField>
      </div>
    </>
  )
  return (
    <>
      <div className={row ? 'w-full sm:w-48' : undefined}>
        <AdminSelect
          label={t('form.dates')}
          value={range.kind === 'preset' ? range.preset : 'custom'}
          options={[...RANGE_PRESETS.map((p) => ({ value: p, label: t(`presets.${p}`) })), { value: 'custom', label: t('range.custom') }]}
          onChange={(v) => onChange(v === 'custom' ? { kind: 'custom', from: period.from, to: period.to } : { kind: 'preset', preset: v as (typeof RANGE_PRESETS)[number] })}
        />
      </div>
      {days && (row ? days : <div className="grid grid-cols-2 gap-3">{days}</div>)}
    </>
  )
}
