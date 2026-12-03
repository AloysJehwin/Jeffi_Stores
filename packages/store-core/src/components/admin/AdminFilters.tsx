'use client'

import { useRouter, useSearchParams, usePathname } from 'next/navigation'
import { useCallback, useState } from 'react'
import AdminSelect from './AdminSelect'
import AdminTypeahead from './AdminTypeahead'

interface FilterOption {
  value: string
  label: string
  group?: string
  indent?: boolean
}

interface FilterConfig {
  name: string
  label: string
  options: FilterOption[]
  allLabel?: string
}

interface AdminFiltersProps {
  filters: FilterConfig[]
  searchPlaceholder?: string
  searchParam?: string
  suggestType?: string
  advancedContent?: React.ReactNode // advanced filters — revealed below card via chevron toggle
  bare?: boolean
}

export default function AdminFilters({
  filters,
  searchPlaceholder,
  searchParam = 'search',
  suggestType,
  advancedContent,
  bare = false,
}: AdminFiltersProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchValue, setSearchValue] = useState(searchParams.get(searchParam) || '')
  const [advOpen, setAdvOpen] = useState(false)

  const createQueryString = useCallback(
    (name: string, value: string) => {
      const params = new URLSearchParams(searchParams.toString())
      if (value) {
        params.set(name, value)
      } else {
        params.delete(name)
      }
      params.delete('page')
      return params.toString()
    },
    [searchParams]
  )

  const handleFilterChange = (name: string, value: string) => {
    const qs = createQueryString(name, value)
    router.push(`${pathname}${qs ? `?${qs}` : ''}`)
  }

  const handleSearchSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    const value = formData.get(searchParam) as string
    const qs = createQueryString(searchParam, value.trim())
    router.push(`${pathname}${qs ? `?${qs}` : ''}`)
  }

  const hasActiveFilters = filters.some(f => searchParams.get(f.name)) || searchParams.get(searchParam)
  const activeCount = filters.filter(f => searchParams.get(f.name)).length + (searchParams.get(searchParam) ? 1 : 0)

  const handleClearAll = () => {
    router.push(pathname)
  }

  return (
    <div
      className={
        bare
          ? ''
          : 'bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 mb-6 sticky top-0 z-[200]'
      }
    >
      {/* Mobile toggle */}
      <button
        type="button"
        onClick={() => setMobileOpen(o => !o)}
        className="sm:hidden w-full flex items-center justify-between text-sm font-medium text-foreground max-sm:-my-3 max-sm:py-3"
      >
        <span className="flex items-center gap-2">
          <svg className="w-4 h-4 text-foreground-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M3 4a1 1 0 011-1h16a1 1 0 010 2H4a1 1 0 01-1-1zm3 6a1 1 0 011-1h10a1 1 0 010 2H7a1 1 0 01-1-1zm4 6a1 1 0 011-1h4a1 1 0 010 2h-4a1 1 0 01-1-1z"
            />
          </svg>
          Filters
          {activeCount > 0 && (
            <span className="inline-flex items-center justify-center h-5 whitespace-nowrap min-w-[1.25rem] px-1.5 rounded-full bg-accent-500 text-white text-xs font-semibold">
              {activeCount}
            </span>
          )}
        </span>
        <svg
          className={`w-4 h-4 text-foreground-muted transition-transform ${mobileOpen ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      <div className={`${mobileOpen ? 'mt-4 max-sm:mt-7' : 'hidden'} sm:block`}>
        {/* Filter row — flex-wrap so advanced panel's w-full child wraps to own row */}
        <div className="flex flex-wrap sm:items-end gap-3 sm:gap-4">
          {filters.map(filter => (
            <div key={filter.name} className="w-full sm:flex-none sm:w-[180px]">
              <label
                htmlFor={`filter-${filter.name}`}
                className="block text-xs font-medium text-foreground-muted mb-1.5 uppercase tracking-wider"
              >
                {filter.label}
              </label>
              <AdminSelect
                sm
                id={`filter-${filter.name}`}
                value={searchParams.get(filter.name) || ''}
                placeholder={filter.allLabel ?? 'All'}
                options={[{ value: '', label: filter.allLabel ?? 'All' }, ...filter.options]}
                onChange={val => handleFilterChange(filter.name, val)}
              />
            </div>
          ))}

          {searchPlaceholder && (
            <div key="search" className="w-full sm:flex-1 sm:min-w-[200px] flex items-end gap-1.5">
              <div className="flex-1">
                <label
                  htmlFor={`filter-${searchParam}`}
                  className="block text-xs font-medium text-foreground-muted mb-1.5 uppercase tracking-wider"
                >
                  Search
                </label>
                {suggestType ? (
                  <AdminTypeahead
                    type={suggestType}
                    value={searchValue}
                    onChange={setSearchValue}
                    onSelect={item => {
                      if (item.href) {
                        router.push(item.href)
                      } else {
                        const qs = createQueryString(searchParam, searchValue.trim())
                        router.push(`${pathname}${qs ? `?${qs}` : ''}`)
                      }
                    }}
                    onEnter={val => {
                      const qs = createQueryString(searchParam, val.trim())
                      router.push(`${pathname}${qs ? `?${qs}` : ''}`)
                    }}
                    placeholder={searchPlaceholder}
                  />
                ) : (
                  <form onSubmit={handleSearchSubmit}>
                    <div className="relative">
                      <input
                        id={`filter-${searchParam}`}
                        type="text"
                        name={searchParam}
                        defaultValue={searchParams.get(searchParam) || ''}
                        placeholder={searchPlaceholder}
                        className="w-full field-sm pr-9 bg-surface border border-border-secondary text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent transition-colors hover:border-border-default placeholder:text-foreground-muted"
                      />
                      <button
                        type="submit"
                        className="hit-44 absolute right-2 top-1/2 -translate-y-1/2 text-foreground-muted hover:text-accent-500 transition-colors"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                          />
                        </svg>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}

          {hasActiveFilters && (
            <button
              key="clear"
              type="button"
              onClick={handleClearAll}
              className="control-sm border border-transparent font-medium text-foreground-secondary hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg border border-border-secondary transition-colors whitespace-nowrap sm:self-end"
            >
              Clear Filters
            </button>
          )}
        </div>

        {advancedContent && (
          <div key="advanced-panel">
            {advOpen && advancedContent}
            <div className="flex justify-center mt-1 -mb-1">
              <button
                type="button"
                onClick={() => setAdvOpen(o => !o)}
                className="flex items-center gap-1 px-3 py-1 max-md:py-3 text-xs text-foreground-muted hover:text-foreground transition-colors rounded-full hover:bg-surface-secondary"
              >
                <svg
                  className={`w-4 h-4 transition-transform ${advOpen ? 'rotate-180' : ''}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
