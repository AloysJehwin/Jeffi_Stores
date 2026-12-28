'use client'

import { useRef, useState, type ReactNode } from 'react'
import Popover from '@/components/ui/Popover'

export interface MenuItem {
  label: string
  onClick: () => void
}

export function Menu({ label, icon, items, named, disabled, down }: { label: string; icon: ReactNode; items: MenuItem[]; /** Shows its label beside the icon. */ named?: boolean; disabled?: boolean; /** Opens under the button (in a header). */ down?: boolean }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={named ? undefined : label}
        title={named ? undefined : label}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={`control-md shrink-0 border border-border-default text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50 ${named ? 'me-auto' : 'control-icon'}`}
      >
        {icon}
        {named && label}
      </button>
      <Popover open={open} anchor={btn} placement={down ? 'bottom-end' : named ? 'top-start' : 'top-end'} onDismiss={() => setOpen(false)} role="menu" className="min-w-48 rounded-xl border border-border-default bg-surface-elevated py-1 shadow-lg">
        {items.map((it) => (
          <button
            key={it.label}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              it.onClick()
            }}
            className="flex min-h-8 w-full items-center px-3 py-1.5 text-start text-sm text-foreground hover:bg-surface-secondary max-md:min-h-11"
          >
            {it.label}
          </button>
        ))}
      </Popover>
    </>
  )
}
