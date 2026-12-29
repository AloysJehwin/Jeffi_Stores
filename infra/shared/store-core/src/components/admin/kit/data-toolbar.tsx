'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Search, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import AdminMultiSelect from '@/components/admin/AdminMultiSelect'
import AdminTypeahead from '@/components/admin/AdminTypeahead'
import { joinFilterValues, splitFilterValues } from '@jeffi/list-filters/client'
import { useListNav } from './list-busy'
import { ActionCorner } from './core'

// A list's toolbar: search, filter drop-downs (one value or several), Clear and the list's tools at the right end.

export interface FilterDef {
  name: string
  label: string
  options: { value: string; label: string }[]
  allLabel?: string
  /** Several values at once, pipe-joined in the URL (one value, an old link's, reads the same). */
  multi?: boolean
}

/** Search box writing ?param. A picked suggestion opens its own page, or with `stay` this list searches for it. */
export interface ToolbarSearch {
  placeholder: string
  param?: string
  suggestType?: string
  stay?: boolean
}

function useQuery() {
  const sp = useSearchParams()
  const router = useListNav()
  const pathname = usePathname()
  const set = useCallback(
    (patch: Record<string, string | null>, opts: { keepPage?: boolean } = {}) => {
      const q = new URLSearchParams(sp.toString())
      for (const [k, v] of Object.entries(patch)) {
        if (v) q.set(k, v)
        else q.delete(k)
      }
      if (!opts.keepPage) q.delete('page')
      const qs = q.toString()
      router.push(`${pathname}${qs ? `?${qs}` : ''}`)
    },
    [sp, router, pathname]
  )
  return { sp, set, pathname, router }
}

export interface DataToolbarProps {
  search?: ToolbarSearch
  filters?: FilterDef[]
  /** Active filters the toolbar doesn't render (an advanced panel), so Clear still shows. */
  activeExtra?: number
  /** More params Clear removes; `tab`, `view` and `edit` always survive. */
  clear?: string[]
  /** Hide the filter selects on small screens (a filter sheet covers them). */
  hideFiltersBelow?: 'sm' | 'md' | 'lg'
  /** The phone filter button: it stays beside the search field while `children` fold behind "…" (infra/docs/MOBILE_UI.md). */
  filterButton?: ReactNode
  children?: ReactNode
}

const HIDE_BELOW = { sm: 'hidden sm:block', md: 'hidden md:block', lg: 'hidden lg:block' }

/** Search + filter selects + clear, bound to the URL with the same semantics as AdminFilters. On phones the search line:
 * the field fills it, then the filter button and "…" with the other tools. */
export function DataToolbar({ search, filters = [], activeExtra = 0, clear = [], hideFiltersBelow, filterButton, children }: DataToolbarProps) {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const { sp, set, router } = useQuery()
  const param = search?.param ?? 'search'
  const [q, setQ] = useState(sp.get(param) || '')
  useEffect(() => setQ(sp.get(param) || ''), [sp, param])
  const active = filters.some(f => sp.get(f.name)) || !!sp.get(param) || activeExtra > 0
  const clearAll = () => set(Object.fromEntries([param, ...filters.map(f => f.name), ...clear].map(k => [k, null])))
  // Selects that stay on phones without a filter button: the field takes the search line, the selects two to a line.
  const phoneSelects = filters.length > 0 && !hideFiltersBelow && !filterButton
  const searchBox = `min-w-[200px] flex-1 shrink-0 max-md:min-w-[8rem] ${phoneSelects ? 'max-md:basis-full' : 'max-md:basis-0'}`
  return (
    // Wraps at every width: a tablet row of search + quick filters + actions otherwise ran past the edge. Phones don't
    // scroll it, so the "…" menu isn't clipped.
    <div className="flex flex-wrap items-center gap-2 overflow-x-auto -mx-4 px-4 pb-1 max-md:overflow-visible max-md:gap-1.5">
      {search &&
        (search.suggestType ? (
          <div className={searchBox}>
            <AdminTypeahead
              type={search.suggestType}
              value={q}
              onChange={setQ}
              onSelect={item => (item.href && !search.stay ? router.push(item.href) : set({ [param]: (search.stay ? item.label : q).trim() || null }))}
              onEnter={val => set({ [param]: val.trim() || null })}
              placeholder={search.placeholder}
            />
          </div>
        ) : (
          <form
            className={`relative ${searchBox}`}
            onSubmit={e => {
              e.preventDefault()
              set({ [param]: q.trim() || null })
            }}
          >
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
            <input
              name={param}
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder={search.placeholder}
              aria-label={tc('actions.search')}
              className="field-md w-full border border-border-default bg-surface-elevated ps-9 text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500/40"
            />
          </form>
        ))}
      {filters.map(f => (
        <div key={f.name} className={`w-[160px] shrink-0 ${phoneSelects ? 'max-md:w-[calc(50%-0.1875rem)]' : ''} ${hideFiltersBelow ? HIDE_BELOW[hideFiltersBelow] : ''}`}>
          {f.multi ? (
            <AdminMultiSelect
              className="w-full"
              label={f.label}
              emptyLabel={f.allLabel ?? t('table.all')}
              values={splitFilterValues(sp.get(f.name), { commas: true })}
              options={f.options}
              onChange={v => set({ [f.name]: joinFilterValues(v) || null })}
            />
          ) : (
            <AdminSelect md
              className="w-full"
              value={sp.get(f.name) || ''}
              placeholder={f.label}
              options={[{ value: '', label: `${f.label}: ${f.allLabel ?? t('table.all')}` }, ...f.options.map(o => ({ value: o.value, label: `${f.label}: ${o.label}` }))]}
              onChange={v => set({ [f.name]: v || null })}
            />
          )}
        </div>
      ))}
      {/* Phones with a filter button: its sheet and the chips clear, so the search line stays field, filter and "…". */}
      {active && (
        <button type="button" onClick={clearAll} className={`control-md shrink-0 border border-border-default text-foreground-secondary hover:bg-surface-secondary max-md:w-control max-md:px-0 ${filterButton ? 'max-md:hidden' : ''}`}>
          <X className="h-4 w-4" />
          <span className="max-md:sr-only">{tc('actions.clear')}</span>
        </button>
      )}
      {filterButton}
      {children && <ActionCorner className="ms-auto flex items-center gap-2 shrink-0 max-md:gap-1.5">{children}</ActionCorner>}
    </div>
  )
}
