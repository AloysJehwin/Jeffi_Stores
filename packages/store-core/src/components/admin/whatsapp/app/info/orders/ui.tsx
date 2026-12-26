'use client'

import type { ReactNode } from 'react'
import { Loader2 } from 'lucide-react'

export const inputCls = 'h-control w-full min-w-0 rounded-lg border border-border-default bg-surface px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400'

/** A small button: chip (outline), primary (filled) or danger. */
export function ActBtn({ children, onClick, disabled, busy, tone = 'chip', label }: { children: ReactNode; onClick?: () => void; disabled?: boolean; busy?: boolean; tone?: 'chip' | 'primary' | 'danger'; label?: string }) {
  const cls = {
    chip: 'border border-border-default text-foreground-secondary hover:bg-surface-secondary',
    primary: 'bg-primary-500 text-white hover:bg-primary-600',
    danger: 'bg-red-600 text-white hover:bg-red-700',
  }[tone]
  return (
    <button type="button" onClick={onClick} disabled={disabled || busy} aria-label={label} className={`inline-flex h-7 max-md:h-control items-center gap-1 whitespace-nowrap rounded-full px-3 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50 ${cls}`}>
      {busy && <Loader2 className="h-3 w-3 animate-spin" />}
      {children}
    </button>
  )
}

/** An inline panel (never a modal) that holds an action's fields and its confirm button. */
export function Panel({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-2 rounded-lg bg-surface-secondary p-2.5">
      {title && <p className="text-xs font-semibold text-foreground [overflow-wrap:anywhere]">{title}</p>}
      {children}
    </div>
  )
}

export const Note = ({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'warn' | 'ok' }) => (
  <p role={tone === 'warn' ? 'alert' : undefined} className={`text-xs [overflow-wrap:anywhere] ${tone === 'warn' ? 'rounded-lg bg-amber-50 px-2.5 py-2 text-amber-800 dark:bg-amber-900/20 dark:text-amber-300' : tone === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground-muted'}`}>{children}</p>
)
