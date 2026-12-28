'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect, { type SelectOption } from '@/components/admin/AdminSelect'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { Badge, EmptyState, Sk, fieldInputCls, useActionToast } from '@/components/admin/kit'
import { ProductRowsSkeleton } from './ControlsLoadingParts'
import { taxonomyColumns, taxonomyOp, taxonomyOpsFor, type TaxonomyOpDef, type TaxonomyTarget } from './taxonomy-operations'
import { taxonomyOptionLabel } from './taxonomy-words'

// Controls for categories or brands: filter, choose, then one change for all of them, run as a job (History).

interface Row {
  id: string
  name: string
  is_active: boolean
  is_featured: boolean
  parent_name: string | null
  product_count: number
}

const labelCls = 'block text-xs font-medium text-foreground-secondary mb-1.5'

function Step({ n, title, aside, children, dim, tour }: { n: number; title: ReactNode; aside?: ReactNode; children: ReactNode; dim?: boolean; tour: string }) {
  return (
    <section data-tour={tour} className={`bg-surface-elevated rounded-xl border border-border-default overflow-hidden transition-opacity ${dim ? 'opacity-60' : ''}`}>
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border-default bg-surface-secondary/50 flex-wrap">
        <span className="flex items-center justify-center w-6 h-6 rounded-full bg-accent-500 text-white text-xs font-bold shrink-0">{n}</span>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground flex-1">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

export default function TaxonomyControls({
  target,
  busy,
  refreshKey,
  onStarted,
}: {
  target: TaxonomyTarget
  /** A Controls job is waiting or running: the next one starts after it. */
  busy: boolean
  /** Changes when a job ended: the list loads again, quietly. */
  refreshKey: number
  onStarted: () => void
}) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('controls:write')
  const india = useStoreIsIndia()
  const confirm = useConfirm()
  const toast = useActionToast()
  const cats = target === 'categories'

  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('any')
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [opKey, setOpKey] = useState('')
  const [value, setValue] = useState('')
  const [allowed, setAllowed] = useState('')
  const [days, setDays] = useState('7')
  const [applying, setApplying] = useState(false)

  useEffect(() => {
    const h = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(h)
  }, [search])

  // Quiet: no skeleton, rows still listed stay chosen, an error keeps the rows shown. Otherwise nothing starts chosen.
  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) {
        setLoading(true)
        setError(null)
      }
      try {
        const params = new URLSearchParams({ target })
        if (query) params.set('search', query)
        if (status !== 'any') params.set('is_active', status)
        const res = await fetch(`/api/admin/controls?${params}`)
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || t('controls.errors.load'))
        const list: Row[] = data.rows || []
        setRows(list)
        setSelected(prev => (quiet ? new Set(list.filter(r => prev.has(r.id)).map(r => r.id)) : new Set()))
      } catch (e) {
        if (quiet) return
        setError(e instanceof Error && e.message ? e.message : t('controls.errors.load'))
        setRows([])
      } finally {
        if (!quiet) setLoading(false)
      }
    },
    [target, query, status, t]
  )
  useEffect(() => {
    void load()
  }, [load])
  const loadRef = useRef(load)
  loadRef.current = load
  const firstKey = useRef(refreshKey)
  useEffect(() => {
    if (refreshKey !== firstKey.current) void loadRef.current(true)
  }, [refreshKey])
  useLiveRefresh(() => void loadRef.current(true))

  const ops = useMemo(() => taxonomyOpsFor(target, india), [target, india])
  // i18n-keys: admin.core.controls.taxonomy.ops.*
  const opOptions: SelectOption[] = ops.map(o => ({ value: o.key, label: t(`controls.taxonomy.ops.${o.key}`) }))
  const def = opKey ? taxonomyOp(target, opKey) : undefined
  // Selects use 'none' for clearing, so an empty value is "nothing chosen yet"; typed fields clear when blank.
  const sent: unknown = def?.input === 'policy' ? { allowed, days } : value === 'none' ? '' : value
  const chosen = !!def && (def.input === 'policy' ? !!allowed : ['switch', 'tristate', 'select'].includes(def.input) ? value !== '' : true)
  const valid = chosen && !!def && taxonomyColumns(def, target, sent) !== null
  const clearing = !!def?.clearable && sent === ''
  const canApply = canWrite && valid && selected.size > 0 && !busy && !applying

  function choose(op: string) {
    setOpKey(op)
    setValue('')
    setAllowed('')
    setDays('7')
  }

  function toggle(id: string) {
    setSelected(prev => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }
  const all = rows.length > 0 && rows.every(r => selected.has(r.id))

  async function apply() {
    if (!def || !canApply) return
    const label = t(`controls.taxonomy.ops.${def.key}`)
    const ok = await confirm({
      title: t('controls.confirm.applyTitle', { label }),
      message: clearing
        ? t(cats ? 'controls.taxonomy.confirm.clearCategories' : 'controls.taxonomy.confirm.clearBrands', { count: selected.size })
        : t(cats ? 'controls.taxonomy.confirm.categories' : 'controls.taxonomy.confirm.brands', { count: selected.size }),
      confirmLabel: t('controls.confirm.yesApply'),
      cancelLabel: tc('actions.cancel'),
      variant: def.key === 'set_active' && sent === 'false' ? 'danger' : 'default',
    })
    if (!ok) return
    setApplying(true)
    try {
      const res = await fetch('/api/admin/controls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target, operation: def.key, value: sent, ids: [...selected] }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || tc('status.failed'))
      toast.success(t('controls.jobs.started', { label }))
      choose(def.key)
      onStarted()
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : tc('status.failed'))
    } finally {
      setApplying(false)
    }
  }

  return (
    <>
      <Step n={1} tour="controls.filter" title={t(cats ? 'controls.taxonomy.filter.categories' : 'controls.taxonomy.filter.brands')}>
        <div className="p-4 grid grid-cols-1 sm:grid-cols-[2fr_1fr] gap-3">
          <div>
            <label htmlFor="controls-taxonomy-search" className={labelCls}>
              {tc('actions.search')}
            </label>
            <input
              id="controls-taxonomy-search"
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t(cats ? 'controls.taxonomy.search.categories' : 'controls.taxonomy.search.brands')}
              className={fieldInputCls}
            />
          </div>
          <div>
            <label className={labelCls}>{t('controls.filter.status')}</label>
            <AdminSelect
              ariaLabel={t('controls.filter.status')}
              value={status}
              onChange={setStatus}
              options={[
                { value: 'any', label: t('controls.filter.activeAndInactive') },
                { value: 'true', label: tc('status.active') },
                { value: 'false', label: tc('status.inactive') },
              ]}
            />
          </div>
        </div>
      </Step>

      <Step
        n={2}
        tour="controls.select"
        title={
          <>
            {t(cats ? 'controls.taxonomy.select.categories' : 'controls.taxonomy.select.brands')}
            {!loading && rows.length > 0 && (
              <span className="ms-2 font-normal normal-case text-foreground-muted">
                {t('controls.select.selected', { selected: selected.size, total: rows.length })}
              </span>
            )}
          </>
        }
        aside={
          loading ? (
            <Sk className="h-3.5 w-20" />
          ) : rows.length > 0 ? (
            <button
              type="button"
              onClick={() => setSelected(all ? new Set() : new Set(rows.map(r => r.id)))}
              className="text-xs font-medium text-accent-500 hover:text-accent-600 transition-colors max-md:relative max-md:hit-44"
            >
              {all ? t('controls.select.deselectAll') : t('controls.select.selectAll')}
            </button>
          ) : null
        }
      >
        {loading ? (
          <ProductRowsSkeleton />
        ) : error ? (
          <p className="[overflow-wrap:anywhere] px-4 py-3 text-sm text-red-600 dark:text-red-400">{error}</p>
        ) : rows.length === 0 ? (
          <div className="p-4">
            <EmptyState title={t(cats ? 'controls.taxonomy.none.categories' : 'controls.taxonomy.none.brands')} />
          </div>
        ) : (
          <div className="max-h-[28rem] overflow-y-auto grid grid-cols-1 lg:grid-cols-2 gap-x-4 [&>label]:border-b [&>label]:border-border-default">
            {rows.map(r => (
              <label key={r.id} className="flex items-start gap-3 px-4 py-2.5 cursor-pointer hover:bg-surface transition-colors">
                <input
                  type="checkbox"
                  checked={selected.has(r.id)}
                  onChange={() => toggle(r.id)}
                  className="mt-0.5 w-4 h-4 accent-accent-500 rounded shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <span className="text-sm text-foreground [overflow-wrap:anywhere]">{r.name}</span>
                  {r.parent_name && (
                    <span className="block text-xs text-foreground-muted [overflow-wrap:anywhere]">{t('controls.taxonomy.parent', { parent: r.parent_name })}</span>
                  )}
                </div>
                <div className="shrink-0 flex flex-col items-end gap-1 text-end">
                  <span className="text-xs text-foreground-muted">{t('controls.history.products', { count: r.product_count })}</span>
                  {!r.is_active && <Badge>{tc('status.inactive')}</Badge>}
                </div>
              </label>
            ))}
          </div>
        )}
      </Step>

      {rows.length > 0 && (
        <Step
          n={3}
          tour="controls.operation"
          dim={selected.size === 0}
          title={t('controls.operation.title')}
          aside={selected.size === 0 ? <span className="text-xs text-foreground-muted">{t(cats ? 'controls.taxonomy.selectFirst.categories' : 'controls.taxonomy.selectFirst.brands')}</span> : null}
        >
          <div className="p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
              <div>
                <label className={labelCls}>{t('controls.operation.label')}</label>
                <AdminSelect ariaLabel={t('controls.operation.label')} value={opKey} placeholder={t('controls.operation.choose')} options={opOptions} onChange={choose} />
              </div>
              {def && <ValueField def={def} target={target} value={value} onValue={setValue} allowed={allowed} onAllowed={setAllowed} />}
              {canWrite && (
                <button
                  type="button"
                  onClick={apply}
                  disabled={!canApply}
                  data-tour="controls.apply"
                  className={`control-md w-full font-semibold whitespace-nowrap text-white disabled:opacity-50 disabled:cursor-not-allowed ${
                    def?.key === 'set_active' && sent === 'false' ? 'bg-red-600 hover:bg-red-700' : 'bg-accent-500 hover:bg-accent-600'
                  } ${def ? '' : 'sm:col-start-3'}`}
                >
                  {applying
                    ? t('controls.operation.applying')
                    : t(cats ? 'controls.taxonomy.applyTo.categories' : 'controls.taxonomy.applyTo.brands', { count: selected.size })}
                </button>
              )}
            </div>
            {def?.input === 'policy' && allowed === 'true' && (
              <div className="max-w-xs">
                <label htmlFor="controls-taxonomy-days" className={labelCls}>
                  {t('controls.taxonomy.windowDays')}
                </label>
                <input
                  id="controls-taxonomy-days"
                  type="number"
                  min={1}
                  max={365}
                  step={1}
                  value={days}
                  onChange={e => setDays(e.target.value)}
                  className={fieldInputCls}
                />
              </div>
            )}
            {def?.key === 'set_active' && (
              <p className="text-xs text-foreground-muted bg-surface rounded p-2.5 border border-border-default">
                {t(cats ? 'controls.taxonomy.hints.activeCategories' : 'controls.taxonomy.hints.activeBrands')}
              </p>
            )}
            {def && def.clearable && ['whole', 'code', 'country'].includes(def.input) && (
              <p className="text-xs text-foreground-muted">{t('controls.operation.blankClears')}</p>
            )}
            {busy && <p className="text-xs text-amber-700 dark:text-amber-400">{t('controls.jobs.waitForIt')}</p>}
          </div>
        </Step>
      )}
    </>
  )
}

function ValueField({
  def,
  target,
  value,
  onValue,
  allowed,
  onAllowed,
}: {
  def: TaxonomyOpDef
  target: TaxonomyTarget
  value: string
  onValue: (v: string) => void
  allowed: string
  onAllowed: (v: string) => void
}) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const label = t('controls.operation.value')
  if (def.input === 'policy') {
    const options: SelectOption[] = [
      { value: 'true', label: t('controls.taxonomy.allowed') },
      { value: 'false', label: t('controls.taxonomy.notAllowed') },
      ...(target === 'categories' ? [{ value: 'inherit', label: t('controls.taxonomy.storeDefault') }] : []),
    ]
    return (
      <div>
        <label className={labelCls}>{label}</label>
        <AdminSelect ariaLabel={label} value={allowed} placeholder={t('controls.operation.select')} options={options} onChange={onAllowed} />
      </div>
    )
  }
  if (['switch', 'tristate', 'select'].includes(def.input)) {
    const options: SelectOption[] =
      def.input === 'switch'
        ? def.key === 'set_active'
          ? [
              { value: 'true', label: tc('status.active') },
              { value: 'false', label: tc('status.inactive') },
            ]
          : [
              { value: 'true', label: t('controls.taxonomy.yes') },
              { value: 'false', label: t('controls.taxonomy.no') },
            ]
        : def.input === 'tristate'
          ? [
              { value: 'true', label: t('controls.options.set_cod_allowed.true') },
              { value: 'false', label: t('controls.options.set_cod_allowed.false') },
              { value: 'inherit', label: t('controls.taxonomy.storeDefault') },
            ]
          : [
              ...(def.options ?? []).map(o => ({ value: o, label: taxonomyOptionLabel(t, def, o) })),
              ...(def.clearable ? [{ value: 'none', label: t('controls.taxonomy.clear') }] : []),
            ]
    return (
      <div>
        <label className={labelCls}>{label}</label>
        <AdminSelect ariaLabel={label} value={value} placeholder={t('controls.operation.select')} options={options} onChange={onValue} />
      </div>
    )
  }
  const numeric = def.input === 'whole'
  return (
    <div>
      <label htmlFor="controls-taxonomy-value" className={labelCls}>
        {label}
      </label>
      <input
        id="controls-taxonomy-value"
        type={numeric ? 'number' : 'text'}
        inputMode={numeric || def.input === 'code' ? 'numeric' : undefined}
        min={numeric ? def.min : undefined}
        max={numeric ? def.max : undefined}
        step={numeric ? 1 : undefined}
        maxLength={def.input === 'code' ? 8 : def.input === 'country' ? 2 : undefined}
        value={value}
        onChange={e => onValue(def.input === 'country' ? e.target.value.toUpperCase() : e.target.value)}
        placeholder={def.input === 'country' ? t('controls.taxonomy.countryHint') : def.input === 'code' ? t('controls.taxonomy.hsnHint') : undefined}
        className={fieldInputCls}
      />
    </div>
  )
}
