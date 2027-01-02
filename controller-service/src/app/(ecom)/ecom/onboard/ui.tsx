import type { ReactNode } from 'react'

// The console's button, field and badge styles, shared by the onboarding pages (server and client).
/** The one disabled look for every console button: neutral and readable, never a faded accent. */
export const disabledBtn = 'disabled:cursor-not-allowed disabled:bg-surface-secondary disabled:text-foreground-muted'
export const primaryBtn = `ecom-accent-bg inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 max-md:py-2 max-md:min-h-control text-sm font-semibold text-white transition-colors ${disabledBtn}`
export const secondaryBtn = `org-mist org-mist-hover inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 max-md:py-2 max-md:min-h-control text-sm font-semibold text-foreground transition-colors ${disabledBtn}`
export const ghostBtn = `inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 max-md:py-2 max-md:min-h-control text-sm font-medium text-foreground-secondary ecom-hover hover:text-foreground transition-colors ${disabledBtn}`

// ecom.css pins every single-line field to one height (the selects'); py-2.5 only pads textareas. phone-controls: keep (that height is the shared one on phones)
export const fieldInput =
  'w-full rounded-xl border border-border-default bg-surface px-3.5 py-2.5 text-[16px] sm:text-sm text-foreground placeholder:text-foreground-muted ecom-field'
export const fieldLabel = 'block text-sm font-medium text-foreground-secondary mb-1.5'
/** For a button or box in a row with fields: the field height, so the row lines up. */
export const fieldRow = 'ecom-control'

/** The console's in-page banner (as in the dashboard's review notice). */
export const noteCls = 'rounded-2xl max-md:rounded-xl px-5 max-md:px-4 py-3 text-sm'
/** Inline errors and error boxes fade in; callers set the text size and spacing. */
export const errorCls = 'text-red-700 motion-safe:animate-fade-in'
export const alertCls = 'bg-red-50 text-red-700 motion-safe:animate-fade-in'

const TONE = {
  mint: 'org-mint org-mint-text',
  blush: 'org-blush org-ink-soft',
  red: 'bg-red-50 text-red-700',
  muted: 'bg-surface-secondary text-foreground-muted',
}

/** A section that rises in as its step opens: CSS only, however tall, and it leaves no transform behind. */
export function Rise({ i = 0, className = '', children }: { i?: number; className?: string; children: ReactNode }) {
  return (
    <div className={`min-w-0 motion-safe:animate-fade-in-up ${className}`} style={{ animationDelay: `${i * 80}ms`, animationDuration: '450ms', animationFillMode: 'backwards' }}>
      {children}
    </div>
  )
}

export function Badge({ tone = 'muted', children }: { tone?: keyof typeof TONE; children: ReactNode }) {
  return <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${TONE[tone]}`}>{children}</span>
}
