// Shared pieces of the owner sign-in (OwnerAuthForm and its steps).

// The server's check (lib/auth/social/account.ts).
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** The card a sign-in form stands on. */
export const authCard = 'mx-auto w-full max-w-md rounded-2xl bg-surface-elevated p-5 sm:p-9'

const FIELD = 'w-full rounded-xl bg-surface px-4 py-3 max-md:h-control text-foreground ecom-field border-border-default'
// 16 px on phones: a smaller field makes iOS zoom in.
export const INPUT = `${FIELD} text-[16px] sm:text-sm`
export const CODE_INPUT = `${FIELD} tracking-[0.4em] text-center text-lg`
export const PRIMARY =
  'ecom-accent-bg w-full inline-flex items-center justify-center gap-2 rounded-full disabled:opacity-50 text-white font-display font-bold py-3 transition-colors max-md:min-h-control max-md:py-1.5'
export const QUIET = 'w-full max-md:min-h-control text-sm text-foreground-muted hover:text-foreground'

/** What was typed in the one field: an email (has @), a phone (digits, +, spaces) or neither. */
export function identify(v: string): 'email' | 'phone' | null {
  if (v.includes('@')) return 'email'
  return /^\+?[\d\s().-]+$/.test(v) && /\d/.test(v) ? 'phone' : null
}

/** An Indian mobile as typed (with or without +91, 0091 or a leading 0), the only numbers codes reach for now. */
export function indianMobile(v: string): boolean {
  const d = v.replace(/\D/g, '')
  const local = d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 14 && d.startsWith('0091') ? d.slice(4) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d
  return /^[6-9]\d{9}$/.test(local)
}

/** Written with India's code: +91 or 0091 in front, or 91 and ten digits. Abroad, ten digits alone are a number there. */
export function indiaCoded(v: string): boolean {
  const c = v.replace(/[\s().-]/g, '')
  return /^(\+|00)91/.test(c) || /^91\d{10}$/.test(c)
}

export function Label({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-foreground-secondary">
      {children}
    </label>
  )
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} role="alert" className="mt-1 text-xs text-[var(--org-accent-deep)]">
      {message}
    </p>
  )
}

export function Spinner() {
  return <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
}

export function afterAuth(mode: 'signup' | 'signin', onboardQuery: string | null, returnTo: string | null): string {
  if (returnTo) return returnTo
  if (onboardQuery) return `/onboard?${onboardQuery}`
  return mode === 'signup' ? '/onboard' : '/dashboard'
}

export function authHref(path: string, onboardQuery: string | null, returnTo: string | null): string {
  const q = [onboardQuery, returnTo ? `next=${encodeURIComponent(returnTo)}` : null].filter(Boolean).join('&')
  return q ? `${path}?${q}` : path
}
