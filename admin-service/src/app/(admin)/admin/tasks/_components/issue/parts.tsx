'use client'

import type { ReactNode } from 'react'
import { Plus, X } from 'lucide-react'

// Small layout pieces shared by the issue view's sections and details.

export const iconBtn = 'control-xs control-icon relative hit-44 text-foreground-muted hover:bg-surface-secondary hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:opacity-50'

/** A main-column block: heading with an optional count and an add icon top-right. */
export function Section({ title, count, addLabel, onAdd, children }: { title: string; count?: number; addLabel?: string; onAdd?: () => void; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">
          {title}
          {count ? <span className="ms-1.5 text-xs font-normal text-foreground-muted">{count}</span> : null}
        </h3>
        {onAdd && addLabel && (
          <button type="button" onClick={onAdd} aria-label={addLabel} title={addLabel} className={iconBtn}>
            <Plus className="h-4 w-4" />
          </button>
        )}
      </div>
      {children}
    </section>
  )
}

/** A details row: the label on its own line above the value. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{label}</dt>
      <dd className="min-w-0 text-sm text-foreground">{children}</dd>
    </div>
  )
}

/** A label or component chip; the x shows only when it can be removed. */
export function Chip({ children, removeLabel, onRemove }: { children: ReactNode; removeLabel?: string; onRemove?: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-border-default bg-surface-secondary px-1.5 py-0.5 text-xs text-foreground">
      <span className="truncate">{children}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={removeLabel} title={removeLabel} className="rounded text-foreground-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
          <X className="h-3 w-3" />
        </button>
      )}
    </span>
  )
}

/** A remove icon at the end of a list row. */
export function RemoveButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} className={`${iconBtn} hover:text-red-600`}>
      <X className="h-4 w-4" />
    </button>
  )
}

export const Muted = ({ children }: { children: ReactNode }) => <p className="text-sm text-foreground-muted">{children}</p>
