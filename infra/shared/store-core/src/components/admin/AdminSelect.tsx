'use client'

import { useId, useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react'
import Popover from '@/components/ui/Popover'
import { useTypeahead } from '@/hooks/useTypeahead'
import { useKitWord } from './kit/dialog'
import { Check, ChevronDown } from 'lucide-react'

export interface SelectOption {
  value: string
  label: string
  group?: string
  indent?: boolean
  /** Shown but not selectable; `hint` explains why. */
  disabled?: boolean
  /** Secondary line under the label (e.g. why an option is disabled). */
  hint?: string
}

interface AdminSelectProps {
  id?: string
  name?: string
  label?: string
  hint?: string
  error?: string
  value?: string
  defaultValue?: string
  required?: boolean
  disabled?: boolean
  placeholder?: string
  options: SelectOption[]
  onChange?: (value: string) => void
  className?: string
  compact?: boolean
  sm?: boolean
  xs?: boolean
  md?: boolean
  /** Accessible name when there is no visible `label`. */
  ariaLabel?: string
}

export default function AdminSelect({
  id,
  name,
  label,
  hint,
  error,
  value: controlledValue,
  defaultValue = '',
  required,
  disabled,
  placeholder,
  options,
  onChange,
  className = '',
  compact = false,
  sm = false,
  xs = false,
  md = false,
  ariaLabel,
}: AdminSelectProps) {
  const ownId = useId()
  // A visible label names the list even where the caller gives no id.
  const buttonId = id ?? (label ? ownId : undefined)
  const [internalValue, setInternalValue] = useState(defaultValue)
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  // i18n-keys: admin.kit.select.*
  const word = useKitWord()

  const isControlled = controlledValue !== undefined
  const currentValue = isControlled ? controlledValue : internalValue

  const selectedOption = options.find(o => o.value === currentValue)
  const displayLabel = selectedOption?.label || (placeholder ?? word('select.placeholder', 'Select...'))

  const handleSelect = useCallback(
    (optionValue: string) => {
      if (!isControlled) setInternalValue(optionValue)
      onChange?.(optionValue)
      setIsOpen(false)
    },
    [isControlled, onChange]
  )

  const openDropdown = useCallback((fromKeyboard = false) => {
    if (disabled || !buttonRef.current) return
    setIsOpen(true)
    const idx = options.findIndex(o => o.value === currentValue)
    setHighlightedIndex(fromKeyboard ? Math.max(idx, 0) : -1)
  }, [disabled, options, currentValue])

  useLayoutEffect(() => {
    if (!isOpen) return
    const sel = listRef.current?.querySelector('[aria-selected="true"]')
    if (sel instanceof HTMLElement && typeof sel.scrollIntoView === 'function') sel.scrollIntoView({ block: 'nearest' })
  }, [isOpen])

  useEffect(() => {
    if (isOpen && highlightedIndex >= 0 && listRef.current) {
      const items = listRef.current.children
      if (items[highlightedIndex]) {
        ;(items[highlightedIndex] as HTMLElement).scrollIntoView?.({ block: 'nearest' })
      }
    }
  }, [highlightedIndex, isOpen])

  const typeahead = useTypeahead(options, setHighlightedIndex)

  function handleKeyDown(e: React.KeyboardEvent) {
    if (disabled) return
    switch (e.key) {
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (isOpen && highlightedIndex >= 0) {
          if (!options[highlightedIndex].disabled) handleSelect(options[highlightedIndex].value)
        } else if (!isOpen) {
          openDropdown(true)
        }
        break
      case 'ArrowDown':
        e.preventDefault()
        if (!isOpen) {
          openDropdown(true)
        } else {
          setHighlightedIndex(prev => Math.min(prev + 1, options.length - 1))
        }
        break
      case 'ArrowUp':
        e.preventDefault()
        if (isOpen) setHighlightedIndex(prev => Math.max(prev - 1, 0))
        break
      case 'Home':
      case 'End': {
        if (!isOpen) break
        e.preventDefault()
        const usable = options.flatMap((o, i) => (o.disabled ? [] : [i]))
        setHighlightedIndex((e.key === 'Home' ? usable[0] : usable[usable.length - 1]) ?? -1)
        break
      }
      case 'Escape':
        // Closes only the list when one is open, not a dialog around it.
        if (isOpen) e.stopPropagation()
        setIsOpen(false)
        break
      case 'Tab':
        setIsOpen(false)
        break
      default:
        if (isOpen && !e.ctrlKey && !e.metaKey && !e.altKey && typeahead(e.key)) {
          // The letter is for the list, not for a page shortcut, which listens on the document as React itself does.
          e.preventDefault()
          e.stopPropagation()
          e.nativeEvent.stopImmediatePropagation()
        }
    }
  }

  let lastGroup: string | undefined

  return (
    <div className={displayLabel.length > 24 ? `min-w-0 ${className}` : className}>
      {label && (
        <label htmlFor={buttonId} className="block text-sm font-medium text-foreground-secondary mb-2">
          {label}
        </label>
      )}

      {name && <input type="hidden" name={name} value={currentValue} />}

      <div ref={containerRef} className="relative">
        <button
          ref={buttonRef}
          type="button"
          id={buttonId}
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          disabled={disabled}
          onClick={() => (isOpen ? setIsOpen(false) : openDropdown())}
          onKeyDown={handleKeyDown}
          className={`w-full bg-surface border text-start transition-all cursor-pointer flex items-center justify-between
            ${compact || xs ? 'rounded' : 'rounded-lg'}
            ${compact ? 'px-2 py-0.5 text-xs gap-1 leading-none max-md:h-control max-md:py-0 max-md:text-[16px]' : xs ? 'field-xs gap-1' : sm ? 'field-sm gap-2' : 'field-md gap-2'}
            ${isOpen ? 'border-accent-500 ring-2 ring-accent-500' : 'border-border-secondary hover:border-border-default'}
            focus:outline-none focus-visible:border-accent-500 focus-visible:ring-2 focus-visible:ring-accent-500/40
            ${error ? 'border-red-400 ring-red-500' : ''}
            ${disabled ? 'opacity-50 cursor-not-allowed bg-surface-secondary' : ''}
          `}
        >
          <span title={displayLabel} className={`truncate min-w-0 ${selectedOption ? 'text-foreground' : 'text-foreground-muted'}`}>
            {displayLabel}
          </span>
          <ChevronDown aria-hidden className={`text-foreground-muted shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''} ${compact || xs || md ? 'w-3 h-3' : 'w-4 h-4'}`} />
        </button>

        <Popover
          open={isOpen}
          anchor={buttonRef}
          placement="bottom-start"
          sameWidth
          fit
          onDismiss={() => setIsOpen(false)}
          data-adminselect-dropdown=""
          className="bg-surface-elevated border border-border-default rounded-lg shadow-xl overflow-hidden"
          style={{ animation: 'adminSelectFadeIn 0.12s ease-out' }}
        >
              <ul ref={listRef} role="listbox" onMouseLeave={() => setHighlightedIndex(-1)} className="max-h-[280px] overflow-y-auto py-1">
                {!options.length && <li role="presentation" className="px-4 py-2 text-sm text-foreground-muted">{word('select.empty', 'Nothing to choose yet')}</li>}
                {options.map((option, index) => {
                  const showGroupHeader = option.group && option.group !== lastGroup
                  if (option.group) lastGroup = option.group

                  return (
                    <li key={`${option.value}-${index}`}>
                      {showGroupHeader && (
                        <div
                          className={`font-semibold text-foreground-muted uppercase tracking-wider bg-surface-secondary border-t border-border-default first:border-t-0 ${compact || xs ? 'px-2.5 py-1 text-[9px]' : sm ? 'px-3 py-1 text-[10px]' : 'px-4 py-1.5 text-xs'}`}
                        >
                          {option.group}
                        </div>
                      )}
                      <button
                        type="button"
                        role="option"
                        aria-selected={option.value === currentValue}
                        data-highlighted={highlightedIndex === index || undefined}
                        disabled={option.disabled}
                        onClick={() => !option.disabled && handleSelect(option.value)}
                        // Not mouseenter: rows scrolling under a resting mouse would take the highlight from the keyboard.
                        onMouseMove={() => setHighlightedIndex(index)}
                        className={`w-full text-start transition-colors flex items-center justify-between max-md:min-h-control
                        ${compact || xs ? 'px-2.5 py-1 text-xs' : sm ? 'px-3 py-1.5 max-md:py-2.5 text-sm' : 'px-4 py-2 max-md:py-2.5 text-sm'}
                        ${option.indent ? (compact || xs ? 'ps-5' : sm ? 'ps-6' : 'ps-8') : ''}
                        ${highlightedIndex === index ? 'bg-accent-50 dark:bg-accent-900/20 text-accent-700 dark:text-accent-300' : 'text-foreground-secondary'}
                        ${option.value === currentValue ? 'font-semibold text-accent-600 dark:text-accent-400' : ''}
                        ${option.disabled ? 'opacity-50 cursor-not-allowed' : ''}
                      `}
                      >
                        <span className="min-w-0">
                          <span className="block truncate">{option.label}</span>
                          {option.hint && <span className="block text-[10px] text-foreground-muted truncate">{option.hint}</span>}
                        </span>
                        {option.value === currentValue && (
                          <Check aria-hidden className={`text-accent-500 shrink-0 ${compact || xs ? 'w-3 h-3' : 'w-4 h-4'}`} />
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
        </Popover>
      </div>

      {hint && !error && <p className="text-xs text-foreground-muted mt-1.5 break-words">{hint}</p>}
      {error && <p className="text-xs text-red-600 dark:text-red-400 mt-1.5 break-words">{error}</p>}
    </div>
  )
}
