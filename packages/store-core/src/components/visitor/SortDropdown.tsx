'use client'

import { useSearchParams } from 'next/navigation'
import { useState, useRef, useEffect, useCallback, useId, useTransition } from 'react'
import { useTranslations } from 'next-intl'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import Popover from '@/components/ui/Popover'
// Deep import: the package index pulls zod into the client bundle.
import { PRODUCT_SORTS, productSortKey } from '@jeffi/api-contracts/src/product-sort'
import { useSortLabel } from './listing/sort-labels'

const SORT_OPTIONS = PRODUCT_SORTS.map(o => ({ value: o.id, label: o.label }))

export default function SortDropdown({ basePath = '/products' }: { basePath?: string }) {
  const router = useLocaleRouter()
  const searchParams = useSearchParams()
  const t = useTranslations('storefront.listing')
  const sortLabel = useSortLabel()
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const [isPending, startTransition] = useTransition()
  const containerRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const uid = useId()
  const listId = `${uid}-list`
  const labelId = `${uid}-label`

  const currentValue = productSortKey(searchParams.get('sort'), searchParams.get('dir') ?? searchParams.get('order'))
  const selectedOption = SORT_OPTIONS.find(o => o.value === currentValue) || SORT_OPTIONS[0]

  const handleSelect = useCallback(
    (value: string) => {
      const opt = PRODUCT_SORTS.find(o => o.id === value) ?? PRODUCT_SORTS[0]
      const params = new URLSearchParams(searchParams.toString())
      if (opt.sort) params.set('sort', opt.sort)
      else params.delete('sort')
      if (opt.dir) params.set('dir', opt.dir)
      else params.delete('dir')
      params.delete('order')
      params.delete('page')
      const qs = params.toString()
      startTransition(() => {
        router.replace(basePath + (qs ? `?${qs}` : ''))
      })
      setIsOpen(false)
    },
    [searchParams, router, basePath]
  )

  useEffect(() => {
    if (isOpen && highlightedIndex >= 0 && listRef.current) {
      const items = listRef.current.children
      if (items[highlightedIndex]) {
        ;(items[highlightedIndex] as HTMLElement).scrollIntoView({ block: 'nearest' })
      }
    }
  }, [highlightedIndex, isOpen])

  function handleKeyDown(e: React.KeyboardEvent) {
    switch (e.key) {
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (isOpen && highlightedIndex >= 0) {
          handleSelect(SORT_OPTIONS[highlightedIndex].value)
        } else {
          setIsOpen(true)
          const idx = SORT_OPTIONS.findIndex(o => o.value === currentValue)
          setHighlightedIndex(idx >= 0 ? idx : 0)
        }
        break
      case 'ArrowDown':
        e.preventDefault()
        if (!isOpen) {
          setIsOpen(true)
          const idx = SORT_OPTIONS.findIndex(o => o.value === currentValue)
          setHighlightedIndex(idx >= 0 ? idx : 0)
        } else {
          setHighlightedIndex(prev => Math.min(prev + 1, SORT_OPTIONS.length - 1))
        }
        break
      case 'ArrowUp':
        e.preventDefault()
        if (isOpen) {
          setHighlightedIndex(prev => Math.max(prev - 1, 0))
        }
        break
      case 'Home':
        if (isOpen) {
          e.preventDefault()
          setHighlightedIndex(0)
        }
        break
      case 'End':
        if (isOpen) {
          e.preventDefault()
          setHighlightedIndex(SORT_OPTIONS.length - 1)
        }
        break
      case 'Escape':
        if (isOpen) e.stopPropagation()
        setIsOpen(false)
        break
      case 'Tab':
        setIsOpen(false)
        break
    }
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      {/* On phones an icon stands for the words, so the field fits beside the Filters button. */}
      <span id={labelId} className="max-md:sr-only text-sm text-foreground-secondary whitespace-nowrap">{t('sort.label')}</span>
      <div ref={containerRef} className="relative min-w-0 max-md:flex-1">
        <button
          type="button"
          role="combobox"
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          aria-labelledby={labelId}
          aria-controls={isOpen ? listId : undefined}
          aria-activedescendant={isOpen && highlightedIndex >= 0 ? `${listId}-${highlightedIndex}` : undefined}
          onClick={() => {
            setIsOpen(!isOpen)
            if (!isOpen) {
              const idx = SORT_OPTIONS.findIndex(o => o.value === currentValue)
              setHighlightedIndex(idx >= 0 ? idx : 0)
            }
          }}
          onKeyDown={handleKeyDown}
          className={`ui-input px-3 py-1.5 h-9 max-md:h-control bg-surface-elevated border rounded-lg text-sm text-start transition-all cursor-pointer flex items-center gap-2 w-44 max-md:w-full
            ${isPending ? 'opacity-60' : ''}
            ${isOpen ? 'border-accent-500 ring-2 ring-accent-500/20' : 'border-border-secondary hover:border-foreground-muted'}
          `}
        >
          <svg className="w-4 h-4 shrink-0 text-foreground-muted md:hidden" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 7h13M3 12h9m-9 5h5m9-9v12m0 0l-3-3m3 3l3-3" />
          </svg>
          <span className="text-foreground flex-1 min-w-0 truncate">{sortLabel(selectedOption.value, selectedOption.label)}</span>
          <svg
            className={`w-4 h-4 text-foreground-muted shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        <Popover
          open={isOpen}
          anchor={containerRef}
          placement="bottom-end"
          sameWidth
          onDismiss={() => setIsOpen(false)}
          className="ui-raised min-w-[210px] bg-surface-elevated border border-border-default rounded-lg shadow-lg overflow-hidden"
          style={{ animation: 'sortFadeIn 0.15s ease-out' }}
        >
            <ul ref={listRef} id={listId} role="listbox" aria-labelledby={labelId} className="py-1">
              {SORT_OPTIONS.map((option, index) => (
                <li key={option.value}>
                  <button
                    type="button"
                    role="option"
                    id={`${listId}-${index}`}
                    tabIndex={-1}
                    aria-selected={option.value === currentValue}
                    onClick={() => handleSelect(option.value)}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    className={`w-full text-start px-4 py-2.5 max-md:min-h-control text-sm transition-colors flex items-center justify-between
                      ${highlightedIndex === index ? 'bg-accent-50 dark:bg-accent-900/30 text-accent-700 dark:text-accent-400' : 'text-foreground-secondary'}
                      ${option.value === currentValue ? 'font-medium text-accent-600 dark:text-accent-400' : ''}
                    `}
                  >
                    <span>{sortLabel(option.value, option.label)}</span>
                    {option.value === currentValue && (
                      <svg
                        className="w-4 h-4 text-accent-500 shrink-0"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2.5} aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </button>
                </li>
              ))}
            </ul>
        </Popover>
      </div>

      <style jsx>{`
        @keyframes sortFadeIn {
          from {
            opacity: 0;
            transform: translateY(-4px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
      `}</style>
    </div>
  )
}
