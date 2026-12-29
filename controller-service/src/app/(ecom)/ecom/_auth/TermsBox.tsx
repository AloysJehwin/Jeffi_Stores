'use client'

import type { ReactNode, Ref } from 'react'
import { useTranslations } from 'next-intl'
import { FieldError } from './parts'

// The policy pages open in a new tab: nothing typed is lost.
const link = (href: string) =>
  function PolicyLink(chunks: ReactNode) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className="org-burgundy-text font-medium underline">
        {chunks}
      </a>
    )
  }
const LINKS = { privacy: link('/legal/privacy-policy'), terms: link('/legal/terms-and-conditions') }

type BoxProps = { checked: boolean; onChange: (v: boolean) => void; error?: string; inputRef?: Ref<HTMLInputElement> }

/** The one box a new account needs. */
export default function TermsBox({ checked, onChange, error, inputRef }: BoxProps) {
  const t = useTranslations('controller.ecom')
  return (
    <div>
      <label className="flex cursor-pointer items-start gap-2.5 py-1 text-sm text-foreground-secondary">
        <input
          ref={inputRef}
          type="checkbox"
          className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer"
          checked={checked}
          onChange={e => onChange(e.target.checked)}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? 'owner-terms-error' : undefined}
        />
        <span className="min-w-0">{t.rich('auth.agree', LINKS)}</span>
      </label>
      <FieldError id="owner-terms-error" message={error} />
    </div>
  )
}

/** On the sign-in page: a proven email that no account has yet, and the box before one is made. */
export function NewAccount({ email, ...box }: BoxProps & { email: string }) {
  const t = useTranslations('controller.ecom')
  return (
    <div className="space-y-3">
      <p role="status" className="break-words rounded-xl org-sand px-4 py-3 text-sm text-foreground">
        {t.rich('auth.noAccountYet', { email, b: chunks => <span className="font-medium">{chunks}</span> })}
      </p>
      <TermsBox {...box} />
    </div>
  )
}
