'use client'

import { useId, type ReactNode } from 'react'
import { fieldCls } from '../_ui'

export const inputCls = `${fieldCls} w-full min-h-11 max-md:min-h-control rounded-2xl bg-surface-elevated px-4 py-2.5 max-md:py-1 text-base text-foreground placeholder:text-foreground-muted`

/** A labelled input, select or textarea: the label sits above the field, the error is announced when it appears. */
export function Field({ label, hint, error, className = '', children }: {
  label: string
  hint?: string
  error?: string | null
  className?: string
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode
}) {
  const id = useId()
  const note = `${id}-note`
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-foreground">{label}</label>
      {children({ id, 'aria-describedby': hint || error ? note : undefined, 'aria-invalid': error ? true : undefined })}
      <div id={note} aria-live="polite" className="mt-1 min-h-0 text-xs">
        {error ? <span className="text-red-700">{error}</span> : hint ? <span className="text-foreground-muted">{hint}</span> : null}
      </div>
    </div>
  )
}

export const Panel = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div data-card="" className={`min-w-0 rounded-3xl sm:rounded-[2rem] border border-border-default bg-surface-elevated p-5 sm:p-8 ${className}`}>{children}</div>
)

export const Group = ({ legend, children }: { legend: string; children: ReactNode }) => (
  <fieldset className="min-w-0 border-0 p-0">
    <legend className="mb-3 font-display text-lg font-black text-foreground">{legend}</legend>
    {children}
  </fieldset>
)

export function Row({ label, value, strong = false }: { label: ReactNode; value: ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 py-2 ${strong ? 'border-t border-border-default pt-3 font-display text-lg font-black' : 'text-sm'}`}>
      <dt className={strong ? '' : 'text-foreground-secondary'}>{label}</dt>
      <dd className="text-end tabular-nums">{value}</dd>
    </div>
  )
}

export const buttonCls = 'ecom-focus inline-flex min-h-11 max-md:min-h-control items-center justify-center gap-2 rounded-full px-5 py-2.5 max-md:py-2 text-sm font-display font-bold transition-colors disabled:opacity-40'
export const primaryBtn = `${buttonCls} ecom-accent-bg ecom-sheen text-white`
export const quietBtn = `${buttonCls} org-sand org-sand-hover text-foreground`
