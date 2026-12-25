'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent, type SyntheticEvent } from 'react'
import { useTranslations } from 'next-intl'
import { Check, MoreHorizontal } from 'lucide-react'
import Popover from '@/components/ui/Popover'

// "Move to..." for a card or row: the keyboard and touch way to do what dragging does.

export interface MoveOption {
  key: string
  label: string
  disabled?: boolean
  /** Marks where the issue is now. */
  current?: boolean
  onSelect: () => void
}

export interface MoveGroup {
  label?: string
  options: MoveOption[]
}

// Clicks and keys inside the menu must not reach the card around it (React bubbles through the portal).
const stop = (e: SyntheticEvent) => e.stopPropagation()
const ITEM = '[role="menuitem"]:not([disabled])'

export default function MoveMenu({ label, groups }: { label: string; groups: () => MoveGroup[] }) {
  const t = useTranslations('admin.tasks')
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const shown = open ? groups() : []

  const items = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>(ITEM) ?? [])]
  useEffect(() => {
    if (!open) return
    const id = requestAnimationFrame(() => menu.current?.querySelector<HTMLButtonElement>(ITEM)?.focus())
    return () => cancelAnimationFrame(id)
  }, [open])

  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) trigger.current?.focus()
  }

  const onMenuKey = (e: KeyboardEvent) => {
    const list = items()
    const at = list.indexOf(document.activeElement as HTMLButtonElement)
    const next = e.key === 'ArrowDown' ? (at + 1) % list.length : e.key === 'ArrowUp' ? (at - 1 + list.length) % list.length : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : -1
    if (e.key === 'Tab') setOpen(false)
    if (next < 0 || !list.length) return
    e.preventDefault()
    list[next]?.focus()
  }

  return (
    <span className="relative inline-flex" onClick={stop} onKeyDown={stop}>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        title={t('board.move.title')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(o => !o)}
        className="control-xs control-icon relative hit-44 text-foreground-muted hover:bg-surface-secondary hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      <Popover
        open={open}
        anchor={trigger}
        placement="bottom-end"
        fit
        onDismiss={reason => close(reason === 'escape')}
        onKeyDown={onMenuKey}
        className="min-w-[12rem] max-w-[min(18rem,calc(100vw-2rem))] rounded-xl border border-border-default bg-surface-elevated p-1 shadow-lg"
      >
        <div ref={menu} id={menuId} role="menu" aria-label={t('board.move.title')}>
          {shown.map((g, gi) => (
            <div key={gi} role="group" aria-label={g.label} className={gi ? 'mt-1 border-t border-border-default pt-1' : ''}>
              {g.label && <p className="px-2 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-foreground-muted">{g.label}</p>}
              {g.options.map(o => (
                <button
                  key={o.key}
                  type="button"
                  role="menuitem"
                  disabled={o.disabled}
                  aria-current={o.current || undefined}
                  onClick={() => {
                    close()
                    o.onSelect()
                  }}
                  className="flex min-h-[36px] w-full items-center gap-2 rounded-lg px-2 text-start text-sm text-foreground hover:bg-surface-secondary focus:bg-surface-secondary focus:outline-none disabled:cursor-default disabled:text-foreground-muted disabled:hover:bg-transparent"
                >
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {o.current && <Check className="h-3.5 w-3.5 shrink-0 text-accent-600" aria-hidden />}
                </button>
              ))}
            </div>
          ))}
        </div>
      </Popover>
    </span>
  )
}
