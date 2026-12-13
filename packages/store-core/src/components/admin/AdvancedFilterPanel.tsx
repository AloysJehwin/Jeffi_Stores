'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import DatePicker from '@/components/ui/DatePicker'
import { Sheet } from './kit/dialog'
import FilterValueHelp from './FilterValueHelp'
import AdminSelect from './AdminSelect'
import AdminTypeahead from './AdminTypeahead'
import { RESERVED_PARAMS, joinFilterValues, splitFilterValues } from '@jeffi/list-filters/client'
import type { AdvancedFilterField } from '@/lib/catalog/product-attribute-filters-shared'

interface Props {
  fields: AdvancedFilterField[]
  paramNames?: string[]
  /** 'sheet': the sections in a bottom sheet with a sticky Reset / Apply footer (phones). */
  mode?: 'trigger' | 'content' | 'both' | 'sheet'
  forceExpanded?: boolean
  valuesEndpoint?: string
  /** Show the active-filter chips row (ListFilters renders its own). */
  chips?: boolean
  /** What the value help counts ("Orders"); a field's own noun wins. */
  noun?: string
  open?: boolean
  onClose?: () => void
  title?: string
  /** Controlled mode: values come from this query string and changes go to onQueryChange, not the URL. */
  query?: string
  onQueryChange?: (query: string) => void
  /** One field per row, for a narrow column. */
  compact?: boolean
}

function fieldParamNames(f: AdvancedFilterField): string[] {
  return Array.isArray(f.name) ? f.name : [f.name]
}

const optionLabels = (f: AdvancedFilterField, raw: string) =>
  splitFilterValues(raw, { commas: true })
    .map(v => f.options?.find(o => o.value === v)?.label || v)
    .join(', ')

/** A chip's built-in words; English unless the caller passes translated ones. */
export interface ChipWords {
  from: (value: string) => string
  to: (value: string) => string
  yes: string
}

const CHIP_ENGLISH: ChipWords = { from: v => `from ${v}`, to: v => `to ${v}`, yes: 'Yes' }

export function chipLabel(f: AdvancedFilterField, params: URLSearchParams, words: ChipWords = CHIP_ENGLISH): string {
  const name = Array.isArray(f.name) ? f.name[0] : f.name
  if (f.type === 'range') {
    const [min, max] = Array.isArray(f.name) ? f.name : [`${f.name}_min`, `${f.name}_max`]
    const mn = params.get(min)
    const mx = params.get(max)
    const u = f.unit || ''
    if (mn && mx) return `${f.label}: ${u}${mn}–${u}${mx}`
    if (mn) return `${f.label}: ≥${u}${mn}`
    if (mx) return `${f.label}: ≤${u}${mx}`
  }
  if (f.type === 'date-range') {
    const [from, to] = Array.isArray(f.name) ? f.name : [`${f.name}_from`, `${f.name}_to`]
    const df = params.get(from)
    const dt = params.get(to)
    if (df && dt) return `${f.label}: ${df}–${dt}`
    if (df) return `${f.label}: ${words.from(df)}`
    if (dt) return `${f.label}: ${words.to(dt)}`
  }
  if (f.type === 'boolean') return `${f.label}: ${words.yes}`
  if (f.type === 'toggle' || f.type === 'select' || f.type === 'multi-select') {
    return `${f.label}: ${optionLabels(f, params.get(name) || '')}`
  }
  if (f.type === 'value-help') {
    const vals = splitFilterValues(params.get(name))
    return `${f.label}: ${vals.join(', ')}`
  }
  return `${f.label}: ${params.get(name)}`
}

export function fieldIsActive(f: AdvancedFilterField, params: URLSearchParams): boolean {
  return fieldParamNames(f).some(n => !!params.get(n))
}

function FilterSection({
  title,
  activeCount,
  children,
  compact,
}: {
  title: string
  activeCount: number
  children: React.ReactNode
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const isOpen = open || activeCount > 0
  return (
    <div className="border border-border-default rounded-lg">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className={`w-full flex items-center justify-between px-3 py-2 max-md:py-3.5 bg-surface-secondary hover:bg-surface-secondary/80 transition-colors rounded-t-lg ${!isOpen ? 'rounded-b-lg' : ''}`}
      >
        <div className="flex min-w-0 items-center gap-2 text-left">
          <span className="min-w-0 break-words text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{title}</span>
          {activeCount > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-bold bg-accent-500 text-white rounded-full leading-none">
              {activeCount}
            </span>
          )}
        </div>
        {isOpen ? (
          <ChevronUp className="w-3.5 h-3.5 text-foreground-muted" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 text-foreground-muted" />
        )}
      </button>
      {isOpen && (
        <div className={`px-3 py-2.5 grid ${compact ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'} gap-x-4 gap-y-3`}>{children}</div>
      )}
    </div>
  )
}

function MultiSelectField({
  name,
  options,
  value,
  onChange,
}: {
  name: string
  options: { value: string; label: string }[]
  value: string
  onChange: (v: string) => void
}) {
  const selected = splitFilterValues(value, { commas: true })
  const t = useTranslations('admin.kit')
  const [isOpen, setIsOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null)

  useEffect(() => {
    if (!isOpen) return
    function onDown(e: MouseEvent) {
      if (
        !(e.target as Element).closest('[data-msf-dropdown]') &&
        !(e.target as Element).closest(`[data-msf-btn="${name}"]`)
      )
        setIsOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [isOpen, name])

  function open() {
    if (!btnRef.current) return
    const r = btnRef.current.getBoundingClientRect()
    let top = r.bottom + 4
    let left = r.left
    // Phones: keep the list inside the screen.
    if (window.innerWidth < 768) {
      top = Math.min(top, window.innerHeight - 128)
      left = Math.max(8, Math.min(left, window.innerWidth - Math.max(r.width, 160) - 8))
    }
    setRect({ top, left, width: r.width })
    setIsOpen(o => !o)
  }

  // Escape closes only this list, not a dialog around the panel.
  function onKey(e: React.KeyboardEvent) {
    if (e.key !== 'Escape' || !isOpen) return
    e.stopPropagation()
    setIsOpen(false)
    btnRef.current?.focus()
  }

  function toggle(val: string) {
    const next = selected.includes(val) ? selected.filter(s => s !== val) : [...selected, val]
    onChange(joinFilterValues(next))
  }

  const label = selected.length > 0 ? selected.map(v => options.find(o => o.value === v)?.label || v).join(', ') : t('filters.any')

  return (
    <div className="relative">
      <button
        ref={btnRef}
        type="button"
        data-msf-btn={name}
        onClick={open}
        onKeyDown={onKey}
        className={`w-full bg-surface border text-left transition-all cursor-pointer flex items-center justify-between rounded-lg px-2 h-control max-md:h-11 text-sm gap-2
          ${isOpen ? 'border-accent-500 ring-2 ring-accent-500' : 'border-border-secondary hover:border-border-default'}
          ${selected.length > 0 ? 'text-foreground' : 'text-foreground-muted'}`}
      >
        <span className="truncate min-w-0" title={selected.length > 0 ? label : undefined}>{label}</span>
        <svg
          className={`text-foreground-muted shrink-0 w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {isOpen &&
        rect &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-msf-dropdown
            onKeyDown={onKey}
            className="fixed z-[9999] bg-surface-elevated border border-border-default rounded-lg shadow-xl overflow-y-auto py-1"
            style={{ top: rect.top, left: rect.left, width: Math.max(rect.width, 160), maxHeight: `max(120px, min(280px, calc(100dvh - ${rect.top + 8}px)))` }}
          >
            {options.map(o => {
              const isSel = selected.includes(o.value)
              return (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => toggle(o.value)}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 max-md:py-3 text-sm text-left hover:bg-surface-secondary transition-colors ${isSel ? 'text-accent-600 dark:text-accent-400 font-medium' : 'text-foreground-secondary'}`}
                >
                  <span
                    className={`w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center ${isSel ? 'bg-accent-500 border-accent-500' : 'border-border-secondary'}`}
                  >
                    {isSel && (
                      <svg
                        className="w-2.5 h-2.5 text-white"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={3}
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{o.label}</span>
                </button>
              )
            })}
          </div>,
          document.body
        )}
    </div>
  )
}

// Exported trigger-only button for inline placement in filter bar
export function AdvancedFilterTrigger({
  activeCount,
  expanded,
  onToggle,
}: {
  activeCount: number
  expanded: boolean
  onToggle: () => void
}) {
  const t = useTranslations('admin.kit')
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs rounded-full border transition-colors
        ${
          activeCount > 0
            ? 'bg-accent-50 dark:bg-accent-900/20 border-accent-400 text-accent-700 dark:text-accent-300'
            : 'border-border-secondary bg-surface text-foreground-secondary hover:bg-surface-secondary hover:border-border-default'
        }`}
    >
      {activeCount > 0 ? (
        <>
          <span className="font-semibold">
            {t('filters.count', { count: activeCount })}
          </span>
          {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </>
      ) : (
        <>
          {expanded ? (
            <>
              <ChevronUp className="w-3 h-3" /> {t('filters.hide')}
            </>
          ) : (
            <>
              <ChevronDown className="w-3 h-3" /> {t('filters.more')}
            </>
          )}
        </>
      )}
    </button>
  )
}

export default function AdvancedFilterPanel({
  fields,
  paramNames,
  mode = 'both',
  forceExpanded,
  valuesEndpoint,
  chips = true,
  noun,
  open,
  onClose,
  title,
  query,
  onQueryChange,
  compact,
}: Props) {
  const router = useRouter()
  const urlParams = useSearchParams()
  // Keyed by the query string, so the sync effect below runs only when the filters change.
  const paramsKey = onQueryChange ? (query ?? '') : urlParams.toString()
  const searchParams = useMemo(() => new URLSearchParams(paramsKey), [paramsKey])
  const go = (params: URLSearchParams) => {
    if (onQueryChange) onQueryChange(params.toString())
    else router.push(`?${params.toString()}`)
  }
  const t = useTranslations('admin.kit')
  const chipWords: ChipWords = {
    from: value => t('filters.chipFrom', { value }),
    to: value => t('filters.chipTo', { value }),
    yes: t('filters.yes'),
  }
  const [expandedLocal, setExpandedLocal] = useState(false)
  const expanded = forceExpanded ?? expandedLocal
  const [local, setLocal] = useState<Record<string, string>>({})
  const allParams = paramNames || fields.flatMap(fieldParamNames)
  const fieldNames = fields.flatMap(fieldParamNames).join(',')

  function toggleExpanded() {
    setExpandedLocal(e => !e)
  }

  useEffect(() => {
    const state: Record<string, string> = {}
    for (const n of fieldNames.split(',')) {
      const v = n && searchParams.get(n)
      if (v) state[n] = v
    }
    setLocal(state)
  }, [searchParams, fieldNames])

  const activeFields = fields.filter(f => fieldIsActive(f, searchParams))
  const activeCount = activeFields.length
  const sections = Array.from(new Set(fields.map(f => f.section || 'General')))

  // The value help counts rows matching everything else picked so far (applied or not).
  function contextFor(f: AdvancedFilterField): string {
    const p = new URLSearchParams(searchParams.toString())
    allParams.forEach(n => p.delete(n))
    Object.entries(local).forEach(([k, v]) => v && p.set(k, v))
    fieldParamNames(f).forEach(n => p.delete(n))
    RESERVED_PARAMS.forEach(n => p.delete(n))
    return p.toString()
  }

  function setLocalVal(name: string, value: string) {
    setLocal(prev =>
      value ? { ...prev, [name]: value } : Object.fromEntries(Object.entries(prev).filter(([k]) => k !== name))
    )
  }

  function apply() {
    const params = new URLSearchParams(searchParams.toString())
    allParams.forEach(n => params.delete(n))
    Object.entries(local).forEach(([k, v]) => {
      if (v) params.set(k, v)
    })
    params.delete('page')
    go(params)
    onClose?.()
  }

  function reset() {
    const params = new URLSearchParams(searchParams.toString())
    allParams.forEach(n => params.delete(n))
    params.delete('page')
    setLocal({})
    go(params)
    onClose?.()
  }

  function removeChip(f: AdvancedFilterField) {
    const params = new URLSearchParams(searchParams.toString())
    fieldParamNames(f).forEach(n => params.delete(n))
    params.delete('page')
    go(params)
  }

  const inputCls =
    'w-full px-3 py-1.5 text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500 transition-colors placeholder:text-foreground-muted'

  // Scrolls on its own: the filter card is sticky, and the spec sections can outgrow the screen.
  const sectionList = (inSheet = false) => (
    <div className={inSheet ? 'space-y-1.5' : 'max-h-[50vh] overflow-y-auto overscroll-contain space-y-1.5 pr-1'}>
      {sections.map(section => {
        const sectionFields = fields.filter(f => (f.section || 'General') === section)
        const sectionActive = sectionFields.filter(f => fieldIsActive(f, searchParams)).length
        return (
          <FilterSection key={section} title={section === 'General' ? t('filters.general') : section} activeCount={sectionActive} compact={compact}>
            {sectionFields.map((f, i) => {
              const isWide = f.type === 'range' || f.type === 'date-range'
              return (
                <div key={i} className={`flex min-w-0 flex-col justify-end ${isWide && !compact ? 'col-span-2' : ''}`}>
                  <label className="block break-words text-[11px] font-medium text-foreground-muted mb-1">{f.label}</label>
                  {renderField(f)}
                </div>
              )
            })}
          </FilterSection>
        )
      })}
    </div>
  )

  function renderField(f: AdvancedFilterField) {
    const name = Array.isArray(f.name) ? f.name[0] : f.name
    if (f.type === 'boolean') {
      const isOn = local[name] === 'true'
      return (
        <button
          type="button"
          onClick={() => setLocalVal(name, isOn ? '' : 'true')}
          className="flex items-center gap-2 h-control max-md:h-11"
        >
          <span
            className={`relative inline-flex h-5 w-9 flex-shrink-0 rounded-full border-2 transition-colors ${isOn ? 'bg-accent-500 border-accent-500' : 'bg-border-secondary border-border-secondary'}`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${isOn ? 'translate-x-4' : 'translate-x-0'}`}
            />
          </span>
          <span
            className={`text-xs ${isOn ? 'text-accent-600 dark:text-accent-400 font-medium' : 'text-foreground-muted'}`}
          >
            {isOn ? t('filters.yesOnly') : t('filters.any')}
          </span>
        </button>
      )
    }
    if (f.type === 'toggle') {
      const opts = f.options || [
        { value: 'true', label: t('filters.yes') },
        { value: 'false', label: t('filters.no') },
      ]
      return (
        <div className="flex gap-1 flex-wrap">
          <button
            type="button"
            onClick={() => setLocalVal(name, '')}
            className={`h-control max-md:h-11 max-md:min-w-11 max-w-full truncate px-2.5 text-[11px] rounded-md border transition-colors ${!local[name] ? 'bg-accent-500 text-white border-accent-500' : 'border-border-secondary text-foreground hover:bg-surface-secondary'}`}
          >
            {t('filters.any')}
          </button>
          {opts.map(o => (
            <button
              key={o.value}
              type="button"
              onClick={() => setLocalVal(name, o.value)}
              className={`h-control max-md:h-11 max-md:min-w-11 max-w-full truncate px-2.5 text-[11px] rounded-md border transition-colors ${local[name] === o.value ? 'bg-accent-500 text-white border-accent-500' : 'border-border-secondary text-foreground hover:bg-surface-secondary'}`}
            >
              {o.label}
            </button>
          ))}
        </div>
      )
    }
    if (f.type === 'select') {
      return (
        <AdminSelect
          sm
          value={local[name] || ''}
          placeholder={t('filters.any')}
          options={[{ value: '', label: t('filters.any') }, ...(f.options || [])]}
          onChange={v => setLocalVal(name, v)}
        />
      )
    }
    if (f.type === 'multi-select') {
      return (
        <MultiSelectField
          name={name}
          options={f.options || []}
          value={local[name] || ''}
          onChange={v => setLocalVal(name, v)}
        />
      )
    }
    if (f.type === 'range') {
      const [minName, maxName] = Array.isArray(f.name) ? f.name : [`${f.name}_min`, `${f.name}_max`]
      const u = f.unit || ''
      return (
        <div className="col-span-2 flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            {u && <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-foreground-muted">{u}</span>}
            <input
              type="number"
              min={0}
              placeholder={t('filters.min')}
              className={`${inputCls} ${u ? 'pl-6' : ''}`}
              value={local[minName] || ''}
              onChange={e => setLocalVal(minName, e.target.value)}
            />
          </div>
          <span className="text-foreground-muted flex-shrink-0">–</span>
          <div className="relative min-w-0 flex-1">
            {u && <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-foreground-muted">{u}</span>}
            <input
              type="number"
              min={0}
              placeholder={t('filters.max')}
              className={`${inputCls} ${u ? 'pl-6' : ''}`}
              value={local[maxName] || ''}
              onChange={e => setLocalVal(maxName, e.target.value)}
            />
          </div>
        </div>
      )
    }
    if (f.type === 'date-range') {
      const [fromName, toName] = Array.isArray(f.name) ? f.name : [`${f.name}_from`, `${f.name}_to`]
      return (
        <div className="col-span-2 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <DatePicker size="sm" className="w-full" value={local[fromName] || ''} onChange={v => setLocalVal(fromName, v)} placeholder={t('filters.from')} />
          </div>
          <span className="text-foreground-muted flex-shrink-0">–</span>
          <div className="min-w-0 flex-1">
            <DatePicker size="sm" className="w-full" value={local[toName] || ''} onChange={v => setLocalVal(toName, v)} placeholder={t('filters.to')} />
          </div>
        </div>
      )
    }
    if (f.type === 'text' && f.suggest)
      return (
        <AdminTypeahead
          type={f.suggest}
          value={local[name] || ''}
          onChange={v => setLocalVal(name, v)}
          onSelect={item => setLocalVal(name, item.id)}
          placeholder={f.placeholder || t('filters.filterBy', { label: f.label })}
          inputClassName={inputCls}
        />
      )
    if (f.type === 'text')
      return (
        <input
          type="text"
          className={inputCls}
          placeholder={f.placeholder || t('filters.filterBy', { label: f.label })}
          value={local[name] || ''}
          onChange={e => setLocalVal(name, e.target.value)}
        />
      )
    if (f.type === 'value-help')
      return (
        <FilterValueHelp
          field={name}
          label={f.label}
          value={local[name] || ''}
          onChange={v => setLocalVal(name, v)}
          placeholder={f.placeholder}
          multi
          endpoint={valuesEndpoint}
          noun={f.noun ?? noun}
          context={contextFor(f)}
        />
      )
    return null
  }

  // mode='trigger' → inline button only (placed next to search in AdminFilters)
  // mode='content' → sections only (placed full-width below filter row)
  // mode='both' (default) → trigger + sections together (legacy)

  if (mode === 'trigger') {
    return <AdvancedFilterTrigger activeCount={activeCount} expanded={expanded} onToggle={toggleExpanded} />
  }

  if (mode === 'sheet') {
    return (
      <Sheet
        open={!!open}
        onClose={() => onClose?.()}
        title={title ?? t('filters.title')}
        footer={
          <>
            <button
              type="button"
              onClick={reset}
              className="px-3 h-control whitespace-nowrap text-sm font-medium text-foreground-secondary border border-border-secondary rounded-lg hover:bg-surface transition-colors"
            >
              {t('filters.reset')}
            </button>
            <button
              type="button"
              onClick={apply}
              className="px-5 h-control whitespace-nowrap text-sm font-semibold bg-accent-500 hover:bg-accent-600 text-white rounded-lg transition-colors"
            >
              {t('filters.apply')}
            </button>
          </>
        }
      >
        {sectionList(true)}
      </Sheet>
    )
  }

  if (mode === 'content') {
    if (!expanded && (activeCount === 0 || !chips)) return null
    return (
      <div className={`space-y-1.5 ${chips ? 'mt-2 pt-2 border-t border-border-default' : ''}`}>
        {chips && activeCount > 0 && (
          <div className="flex flex-wrap gap-1.5 pb-2 border-b border-border-default">
            {activeFields.map((f, i) => (
              <span
                key={i}
                className="inline-flex min-w-0 max-w-full items-center gap-1 px-2 py-1 text-xs [overflow-wrap:anywhere] bg-accent-50 dark:bg-accent-900/20 text-accent-700 dark:text-accent-300 border border-accent-200 dark:border-accent-700 rounded-full"
              >
                {chipLabel(f, searchParams, chipWords)}
                <button type="button" onClick={() => removeChip(f)} className="shrink-0 max-md:-m-1.5 max-md:p-1.5">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={reset}
              className="text-xs text-foreground-muted hover:text-foreground underline"
            >
              {t('filters.clearAll')}
            </button>
          </div>
        )}
        {expanded && (
          <>
            {sectionList()}
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={reset}
                className="px-3 h-control-sm whitespace-nowrap text-xs font-medium text-foreground-secondary border border-border-secondary rounded-lg hover:bg-surface transition-colors"
              >
                {t('filters.resetAll')}
              </button>
              <button
                type="button"
                onClick={apply}
                className="px-5 h-control-sm whitespace-nowrap text-xs font-semibold bg-accent-500 hover:bg-accent-600 text-white rounded-lg transition-colors"
              >
                {t('filters.applyFilters')}
              </button>
            </div>
          </>
        )}
      </div>
    )
  }

  // mode='both': trigger right-aligned + content below (default)
  return (
    <div className="w-full">
      <div className="flex justify-end">
        <AdvancedFilterTrigger activeCount={activeCount} expanded={expanded} onToggle={toggleExpanded} />
      </div>
      {(expanded || activeCount > 0) && (
        <div className="mt-2 pt-2 border-t border-border-default space-y-1.5">
          {activeCount > 0 && (
            <div className="flex flex-wrap gap-1.5 pb-2 border-b border-border-default">
              {activeFields.map((f, i) => (
                <span
                  key={i}
                  className="inline-flex min-w-0 max-w-full items-center gap-1 px-2 py-1 text-xs [overflow-wrap:anywhere] bg-accent-50 dark:bg-accent-900/20 text-accent-700 dark:text-accent-300 border border-accent-200 dark:border-accent-700 rounded-full"
                >
                  {chipLabel(f, searchParams, chipWords)}
                  <button type="button" onClick={() => removeChip(f)} className="shrink-0 max-md:-m-1.5 max-md:p-1.5">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={reset}
                className="text-xs text-foreground-muted hover:text-foreground underline"
              >
                {t('filters.clearAll')}
              </button>
            </div>
          )}
          {expanded && (
            <>
              {sectionList()}
              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={reset}
                  className="px-3 h-control-sm whitespace-nowrap text-xs font-medium text-foreground-secondary border border-border-secondary rounded-lg hover:bg-surface transition-colors"
                >
                  {t('filters.resetAll')}
                </button>
                <button
                  type="button"
                  onClick={apply}
                  className="px-5 h-control-sm whitespace-nowrap text-xs font-semibold bg-accent-500 hover:bg-accent-600 text-white rounded-lg transition-colors"
                >
                  {t('filters.applyFilters')}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
