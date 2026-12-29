'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { SlidersHorizontal, X } from 'lucide-react'
import {
  activeCount,
  canonicalQuery,
  listParamNames,
  normalizeParams,
  paramNamesOf,
  splitFilterValues,
  type FilterAlias,
  type FilterField,
} from '@jeffi/list-filters/client'
import AdvancedFilterPanel, { chipLabel, fieldIsActive } from '@/components/admin/AdvancedFilterPanel'
import { DataToolbar, type FilterDef } from './data-table'
import { SavedViewsMenu, ShareFilterLink, filterLink } from './saved-views'
import { useShareConfig } from '../share/ShareProvider'
import { autoSharePath, useHasHeaderShare, useShareLink } from '../share/page-link'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { fitLabel } from './fit-label'
import { ListPeriodBar, useStoreDay } from './period'
import { useListNav } from './list-busy'
import { addDays, isDate, type Period } from '@/lib/overview/period'
import { regionFields, regionPlaceholder } from '@/lib/filters/region'
import { listCardProps } from '@/lib/filters/card-filters'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { AddListCards, ListCards, type ListCardsOpener } from '../widgets/ListCards'
import { ColumnsMenu } from './columns-menu'
import { usePhoneChips } from './phone-chips'

// One filter bar for every registered admin list: search, quick selects, a Filters toggle over the
// full panel (a sheet on phones) and a chip per active filter, all kept in the URL.

const PERIOD = ['from', 'to']

export interface ListFiltersProps {
  /** Registry key: value help comes from /api/admin/filters/<entity>/values. */
  entity: string
  fields: FilterField[]
  aliases?: FilterAlias[]
  search?: { placeholder: string; param?: string; suggestType?: string; stay?: boolean }
  /** On an Overview tab: the PeriodBar owns from / to, so the date field is hidden. */
  period?: boolean
  noun?: string
  /** Pins ?tab, so filtering (or clearing) on a URL without one never flips the page's tab. */
  tab?: string
  /** Saved views menu and share link (on unless turned off). */
  views?: boolean
  share?: boolean
  /** The standard Export (right end of the toolbar); set when the entity has export columns. */
  exportable?: boolean
  /** Area key of the list's own KPI cards ('customers.list.kpis'): drawn above it once the shop adds some. */
  cards?: string
  /** A list that reads only its last N days while no date is picked (its entity's defaultWindowDays): the bar shows
   *  those days, and offers no All time it could not show. */
  windowDays?: number
  /** Extra controls at the toolbar's right end. */
  children?: ReactNode
}

const chipCls =
  'inline-flex items-center gap-1 px-2 py-1 text-xs bg-accent-50 dark:bg-accent-900/20 text-accent-700 dark:text-accent-300 border border-accent-200 dark:border-accent-700 rounded-full'

export function ListFilters({
  entity,
  fields: listFields,
  aliases,
  search,
  period,
  noun,
  tab,
  views = true,
  share = true,
  exportable = false,
  cards,
  windowDays,
  children,
}: ListFiltersProps) {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const nav = useListNav()
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  // A store abroad sees its own currency sign and words, and no Indian tax filters.
  const region = useStoreConfig().region
  const allFields = useMemo(() => regionFields(listFields, region), [listFields, region])
  const searchBox = useMemo(() => search && { ...search, placeholder: regionPlaceholder(search.placeholder, region) }, [search, region])
  const [open, setOpen] = useState(false)
  const [sheet, setSheet] = useState(false)
  const opener: ListCardsOpener = useRef<(() => void) | null>(null)
  // One Share per page: the header's takes this list's link; the toolbar shows its own only without one.
  const shareCfg = useShareConfig()
  const headerShare = useHasHeaderShare(!!shareCfg && autoSharePath(pathname ?? ''))

  // Old links: rewrite their param names to the canonical ones.
  useEffect(() => {
    const { params, changed } = normalizeParams(sp, aliases)
    // Behind a closing editor (?view=edit) the address is already on its way to where the editor sends it.
    const pin = !!tab && !params.get('tab') && !/^(create|edit|editor)$/.test(params.get('view') ?? '')
    if (pin) params.set('tab', tab)
    if (changed || pin) router.replace(`${pathname}?${params}`, { scroll: false })
  }, [sp, aliases, tab, router, pathname])

  // A list with a date field gets the period bar on the tab line (All time when unset). It runs on one of the list's
  // dates at a time: the one the URL sets, else the one picked in the bar, else from / to (shared with the tabs), else the first.
  const [picked, setPicked] = useState<string | null>(null)
  const dates = period ? [] : allFields.filter(f => f.type === 'date-range')
  const idOf = (f: FilterField) => paramNamesOf(f)[0]
  const basis =
    dates.find(f => paramNamesOf(f).some(n => sp.get(n))) ??
    dates.find(f => idOf(f) === picked) ??
    dates.find(f => paramNamesOf(f).join() === PERIOD.join()) ??
    dates[0]
  const fields = period ? allFields.filter(f => !paramNamesOf(f).some(n => PERIOD.includes(n))) : allFields.filter(f => f !== basis)
  const [fromKey, toKey] = basis ? paramNamesOf(basis) : PERIOD
  const from = sp.get(fromKey)
  const to = sp.get(toKey)
  const listPeriod = isDate(from) && isDate(to) && from <= to ? { from, to } : null
  const { today } = useStoreDay()
  const shownPeriod = listPeriod ?? (windowDays && !from && !to ? { from: addDays(today, 1 - windowDays), to: today } : null)
  const setPeriod = (p: Period | null, next = basis) => {
    if (!basis || !next) return
    const q = new URLSearchParams(sp.toString())
    for (const k of paramNamesOf(basis)) q.delete(k)
    const [a, b] = paramNamesOf(next)
    if (p) {
      q.set(a, p.from)
      q.set(b, p.to)
    }
    q.delete('page')
    if (tab && !q.get('tab')) q.set('tab', tab)
    nav.push(`${pathname}?${q}`, { scroll: false })
  }
  const pickBasis = (id: string) => {
    const next = dates.find(f => idOf(f) === id)
    if (!next || next === basis) return
    setPicked(id)
    if (listPeriod) setPeriod(listPeriod, next)
  }
  const advanced = fields.filter(f => !f.quick)
  const searchParam = search?.param ?? 'search'
  useShareLink(() => filterLink(sp, allFields, searchParam, tab), share)
  const nAdvanced = activeCount(sp, advanced)
  const params = new URLSearchParams(sp.toString())
  const active = fields.filter(f => fieldIsActive(f, params))
  // The cards take the bar's period; the rest of the filters in use as the catalogue's, or by name.
  const cardProps = listCardProps(entity, basis ? [basis, ...active] : active, params, { date: basis, search: search && { param: searchParam, label: tc('actions.search') } })
  const endpoint = `/api/admin/filters/${entity}/values`
  const chipWords = {
    from: (value: string) => t('filters.chipFrom', { value }),
    to: (value: string) => t('filters.chipTo', { value }),
    yes: t('filters.yes'),
  }

  // A field that takes several values gets the multi drop-down; a single one shows an old link's several as "2 selected".
  const quick: FilterDef[] = fields
    .filter(f => f.quick && f.options?.length)
    .map(f => {
      const name = paramNamesOf(f)[0]
      const options = f.options ?? []
      if (f.type === 'multi-select') return { name, label: f.label, options, multi: true }
      const raw = sp.get(name) || ''
      const picked = splitFilterValues(raw, { commas: true })
      return {
        name,
        label: f.label,
        options: picked.length > 1 ? [{ value: raw, label: t('filters.selected', { count: picked.length }) }, ...options] : options,
      }
    })

  const remove = (f: FilterField) => {
    const q = new URLSearchParams(sp.toString())
    paramNamesOf(f).forEach(n => q.delete(n))
    q.delete('page')
    const qs = q.toString()
    nav.push(`${pathname}${qs ? `?${qs}` : ''}`)
  }
  const chip = (f: FilterField, phone = false) => {
    const text = chipLabel(f, params, chipWords)
    const { label, full } = fitLabel(text)
    return (
      <span key={paramNamesOf(f)[0]} className={phone ? `${chipCls} max-w-[14rem] shrink-0` : full ? `${chipCls} min-w-0 max-w-full` : chipCls} title={phone ? text : full}>
        {phone ? <span className="truncate">{text}</span> : label}
        <button type="button" onClick={() => remove(f)} aria-label={t('filters.removeNamed', { label: f.label })} className="relative hit-44 shrink-0">
          <X className="h-3 w-3" />
        </button>
      </span>
    )
  }
  // Phones: the chips go to the line of the list's count and sort (phone-chips), so two rows stay above the cards.
  const query = sp.toString()
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the query and the fields stand for `active` and `chip`
  const phoneChips = useMemo(() => (active.length ? <>{active.map(f => chip(f, true))}</> : null), [query, pathname, allFields, basis, period, t])
  const taken = usePhoneChips(entity, phoneChips)

  return (
    <div className="space-y-2 max-md:[&>[data-tab-tools-inline]]:!mb-2">
      {basis && (
        <ListPeriodBar
          value={shownPeriod}
          onChange={p => setPeriod(p)}
          allowAll={!windowDays}
          bases={dates.map(f => ({ id: idOf(f), label: f.label }))}
          basis={idOf(basis)}
          onBasis={pickBasis}
        />
      )}
      {cards && <ListCards area={cards} opener={opener} {...cardProps} period={shownPeriod} />}
      <DataToolbar
        search={searchBox}
        filters={quick}
        activeExtra={nAdvanced}
        clear={listParamNames(fields, { search: searchParam, aliases })}
        hideFiltersBelow="md"
        filterButton={
          <button
            type="button"
            onClick={() => setSheet(true)}
            aria-label={active.length ? t('filters.titleCount', { count: active.length }) : t('filters.title')}
            title={t('filters.title')}
            className={`control-md shrink-0 border md:hidden ${active.length ? 'gap-1 px-2 border-accent-500/50 bg-accent-500/5 text-accent-600' : 'control-icon border-border-default text-foreground-secondary'}`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            {active.length > 0 && <span className="text-xs font-semibold tabular-nums">{active.length}</span>}
          </button>
        }
      >
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          className={`control-md hidden border md:inline-flex ${open || nAdvanced ? 'border-accent-500/50 bg-accent-500/5 text-accent-600' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
        >
          <SlidersHorizontal className="h-4 w-4" />
          {nAdvanced ? t('filters.titleDot', { count: nAdvanced }) : t('filters.title')}
        </button>
        {views && <SavedViewsMenu entity={entity} fields={allFields} search={searchParam} tab={tab} />}
        {share && !headerShare && <ShareFilterLink fields={allFields} search={searchParam} tab={tab} />}
        {children}
        {cards && <AddListCards opener={opener} />}
        {exportable && <ExportButton exportKey={entity} />}
        <ColumnsMenu list={entity} />
      </DataToolbar>

      {active.length > 0 && <div className={`flex flex-wrap items-center gap-1.5 ${taken ? 'max-md:hidden' : ''}`}>{active.map(f => chip(f))}</div>}

      {open && (
        <div className="hidden rounded-xl border border-border-default bg-surface-elevated p-4 md:block">
          <AdvancedFilterPanel
            fields={advanced}
            mode="content"
            forceExpanded
            chips={false}
            valuesEndpoint={endpoint}
            noun={noun}
          />
        </div>
      )}
      <AdvancedFilterPanel
        fields={fields}
        mode="sheet"
        open={sheet}
        onClose={() => setSheet(false)}
        valuesEndpoint={endpoint}
        noun={noun}
        title={t('filters.title')}
      />
    </div>
  )
}

/** The list's canonical filter query from the URL (for an overview fetch), old names rewritten. */
export function useFilterQuery(
  fields: FilterField[],
  opts: { aliases?: FilterAlias[]; omit?: string[]; search?: string | false } = {}
): string {
  const sp = useSearchParams()
  return canonicalQuery(normalizeParams(sp, opts.aliases).params, fields, opts)
}
