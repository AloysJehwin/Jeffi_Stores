'use client'

import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import Popover from '@/components/ui/Popover'

export interface MenuItem {
  id: string
  label: string
  icon?: ReactNode
  danger?: boolean
  disabled?: boolean
  onSelect: () => void
}

/** A right-click menu at the pointer: arrow keys move, Enter picks, Escape or a click outside closes it. */
export default function ContextMenu({ x, y, items, label, onClose }: { x: number; y: number; items: MenuItem[]; label: string; onClose: () => void }) {
  const ref = useRef<HTMLElement>(null)
  const anchor = useMemo(() => ({ getBoundingClientRect: () => new DOMRect(x, y, 0, 0) }), [x, y])
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus()
    document.addEventListener('scroll', onClose, true)
    return () => document.removeEventListener('scroll', onClose, true)
  }, [onClose])
  if (!items.length) return null
  const buttons = () => Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])
  return (
    <Popover
      open
      ref={ref}
      anchor={anchor}
      placement="bottom-start"
      onDismiss={onClose}
      role="menu"
      aria-label={label}
      data-testid="wf-context-menu"
      className="w-52 rounded-lg border border-border-default bg-surface-elevated p-1 shadow-lg"
      onKeyDown={e => {
        const list = buttons()
        const at = list.indexOf(document.activeElement as HTMLElement)
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          list[(at + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus()
        }
      }}
    >
      {items.map(i => (
        <button
          key={i.id}
          type="button"
          role="menuitem"
          disabled={i.disabled}
          onClick={() => {
            onClose()
            i.onSelect()
          }}
          className={`flex h-8 w-full items-center gap-2 rounded px-2 text-start text-sm hover:bg-surface-secondary focus-visible:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:opacity-50 ${i.danger ? 'text-red-600 dark:text-red-400' : 'text-foreground'}`}
        >
          <span className="flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden>{i.icon}</span>
          <span className="min-w-0 flex-1 truncate" title={i.label}>{i.label}</span>
        </button>
      ))}
    </Popover>
  )
}
