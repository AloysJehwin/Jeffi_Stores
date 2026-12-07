'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface MenuItem {
  id: string
  label: string
  icon?: ReactNode
  danger?: boolean
  disabled?: boolean
  onSelect: () => void
}

const MENU_W = 208

/** A right-click menu at the pointer: arrow keys move, Enter picks, Escape or a click outside closes it. */
export default function ContextMenu({ x, y, items, label, onClose }: { x: number; y: number; items: MenuItem[]; label: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus()
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('scroll', onClose, true)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('scroll', onClose, true)
    }
  }, [onClose])
  if (!items.length || typeof document === 'undefined') return null
  const buttons = () => Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])
  const left = Math.max(8, Math.min(x, window.innerWidth - MENU_W - 8))
  const top = Math.max(8, Math.min(y, window.innerHeight - items.length * 36 - 16))
  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      data-testid="wf-context-menu"
      style={{ left, top, width: MENU_W }}
      className="fixed z-[1000] rounded-lg border border-border-default bg-surface-elevated p-1 shadow-lg"
      onKeyDown={e => {
        const list = buttons()
        const at = list.indexOf(document.activeElement as HTMLElement)
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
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
          className={`flex h-8 w-full items-center gap-2 rounded px-2 text-left text-sm hover:bg-surface-secondary focus-visible:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:opacity-50 ${i.danger ? 'text-red-600 dark:text-red-400' : 'text-foreground'}`}
        >
          <span className="flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden>{i.icon}</span>
          <span className="min-w-0 flex-1 truncate" title={i.label}>{i.label}</span>
        </button>
      ))}
    </div>,
    document.body
  )
}
