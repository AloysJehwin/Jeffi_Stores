'use client'

import { useState, useRef, useEffect, useCallback, useId } from 'react'
import { useTranslations } from 'next-intl'
import Popover from '@/components/ui/Popover'

interface SelectOption {
  value: string
  label: string
}

interface CustomSelectProps {
  id?: string
  label?: string
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  required?: boolean
  disabled?: boolean
}

export default function CustomSelect({
  id,
  label,
  value,
  options,
  onChange,
  placeholder,
  required,
  disabled,
}: CustomSelectProps) {
  const t = useTranslations('storefront.select')
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const containerRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const uid = useId()
  const listId = `${uid}-list`

  const selectedOption = options.find(o => o.value === value)
  const displayLabel = selectedOption?.label || (placeholder ?? t('placeholder'))

  const handleSelect = useCallback(
    (optionValue: string) => {
      onChange(optionValue)
      setIsOpen(false)
    },
    [onChange]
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
    if (disabled) return
    switch (e.key) {
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (isOpen && highlightedIndex >= 0) {
          handleSelect(options[highlightedIndex].value)
        } else {
          setIsOpen(true)
          const idx = options.findIndex(o => o.value === value)
          setHighlightedIndex(idx >= 0 ? idx : 0)
        }
        break
      case 'ArrowDown':
        e.preventDefault()
        if (!isOpen) {
          setIsOpen(true)
          const idx = options.findIndex(o => o.value === value)
          setHighlightedIndex(idx >= 0 ? idx : 0)
        } else {
          setHighlightedIndex(prev => Math.min(prev + 1, options.length - 1))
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
          setHighlightedIndex(options.length - 1)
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
    <div>
      {label && (
        <label htmlFor={id} className="block text-sm font-medium text-foreground-secondary mb-2">
          {label}
        </label>
      )}
      <div ref={containerRef} className="relative">
        <button
          type="button"
          id={id}
          role="combobox"
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          aria-controls={isOpen ? listId : undefined}
          aria-activedescendant={isOpen && highlightedIndex >= 0 ? `${listId}-${highlightedIndex}` : undefined}
          aria-required={required}
          disabled={disabled}
          onClick={() => {
            if (!disabled) {
              setIsOpen(!isOpen)
              if (!isOpen) {
                const idx = options.findIndex(o => o.value === value)
                setHighlightedIndex(idx >= 0 ? idx : 0)
              }
            }
          }}
          onKeyDown={handleKeyDown}
          className={`ui-input w-full px-4 py-2.5 max-md:min-h-control bg-surface-elevated border rounded-lg text-sm text-start transition-all cursor-pointer flex items-center justify-between gap-2
            ${isOpen ? 'border-accent-500 ring-2 ring-accent-500/20' : 'border-border-secondary hover:border-foreground-muted'}
            ${disabled ? 'opacity-50 cursor-not-allowed bg-surface-secondary' : ''}
          `}
        >
          <span className={selectedOption ? 'text-foreground' : 'text-foreground-muted'}>{displayLabel}</span>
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
          placement="bottom-start"
          sameWidth
          onDismiss={() => setIsOpen(false)}
          className="ui-raised bg-surface-elevated border border-border-default rounded-lg shadow-lg overflow-hidden"
          style={{ animation: 'customSelectFadeIn 0.15s ease-out' }}
        >
            <ul ref={listRef} id={listId} role="listbox" aria-label={label} className="max-h-[264px] overflow-y-auto py-1">
              {options.map((option, index) => (
                <li key={option.value}>
                  <button
                    type="button"
                    role="option"
                    id={`${listId}-${index}`}
                    tabIndex={-1}
                    aria-selected={option.value === value}
                    onClick={() => handleSelect(option.value)}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    className={`w-full text-start px-4 py-2.5 max-md:min-h-control text-sm transition-colors flex items-center justify-between
                      ${highlightedIndex === index ? 'bg-accent-50 dark:bg-accent-900/30 text-accent-700 dark:text-accent-400' : 'text-foreground-secondary'}
                      ${option.value === value ? 'font-medium text-accent-600 dark:text-accent-400' : ''}
                    `}
                  >
                    <span>{option.label}</span>
                    {option.value === value && (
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
        @keyframes customSelectFadeIn {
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
