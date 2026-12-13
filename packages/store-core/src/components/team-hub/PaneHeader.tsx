'use client'

import type { ReactNode } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { iconBtn } from './shared'

/** The top of a side or detail pane: back/close, title, actions. Same height as the list header. */
export default function PaneHeader({ title, subtitle, onClose, closeLabel = 'Close', onBack, actions }: { title: string; subtitle?: ReactNode; onClose?: () => void; closeLabel?: string; onBack?: () => void; actions?: ReactNode }) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-1.5 border-b border-border-default bg-surface-elevated px-2">
      {onBack ? (
        <button type="button" onClick={onBack} aria-label="Back" className={iconBtn}>
          <ArrowLeft className="h-5 w-5" />
        </button>
      ) : (
        onClose && (
          <button type="button" onClick={onClose} aria-label={closeLabel} className={iconBtn}>
            <ArrowLeft className="h-5 w-5 lg:hidden" />
            <X className="hidden h-5 w-5 lg:block" />
          </button>
        )
      )}
      <div className="min-w-0 flex-1 px-1">
        <h2 className="truncate text-sm font-semibold text-foreground">{title}</h2>
        {subtitle && <p className="truncate text-[11px] text-foreground-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
      {onBack && onClose && (
        <button type="button" onClick={onClose} aria-label={closeLabel} className={`${iconBtn} hidden lg:flex`}>
          <X className="h-5 w-5" />
        </button>
      )}
    </div>
  )
}
