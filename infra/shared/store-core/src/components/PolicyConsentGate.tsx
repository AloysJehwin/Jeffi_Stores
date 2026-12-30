'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useBarePathname } from '@/components/i18n/LocaleRouting'
import { useAuth } from '@/contexts/AuthContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

/** Asks a signed-in customer to accept the policies. `children` (the cookie question) wait until that is answered. */
export default function PolicyConsentGate({ children }: { children?: ReactNode }) {
  const t = useTranslations('account')
  const { user, refreshUser } = useAuth()
  const pathname = useBarePathname()
  // Set on the business app only, whose host has no /legal pages.
  const storefront = useStoreConfig().storefrontOrigin
  // Outside India there is no GST to file.
  const abroad = useStoreConfig().region?.isIndia === false
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [accepted, setAccepted] = useState(false)

  const onLegalPage = pathname?.startsWith('/legal') ?? false
  const open = !!user && user.requiresPolicyAcceptance === true && !onLegalPage

  useEffect(() => {
    if (open) {
      setAccepted(false)
      setError('')
    }
  }, [open])

  if (!open || !user) return <>{children}</>

  const isLegacy = user.policiesAcceptedVersion != null
  const portal = user.isBusiness ? 'business' : 'customer'

  async function submit() {
    if (!accepted || !user) return
    setSubmitting(true)
    setError('')
    try {
      const headers: HeadersInit = { 'Content-Type': 'application/json' }
      if (user.isBusiness) {
        ;(headers as Record<string, string>)['X-Auth-Portal'] = 'business'
      }
      const res = await fetch('/api/user/accept-policies', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ version: user.policyVersion }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error || t('consent.recordFailed'))
        return
      }
      await refreshUser()
    } catch {
      setError(t('consent.networkError'))
    } finally {
      setSubmitting(false)
    }
  }

  const b = (chunks: ReactNode) => <span className="font-semibold text-foreground">{chunks}</span>
  const policyLink = (href: string) => function PolicyLink(chunks: ReactNode) {
    const className = 'text-accent-500 hover:underline font-medium'
    if (storefront) return <a href={`${storefront}${href}`} target="_blank" rel="noopener" className={className}>{chunks}</a>
    return (
      <LocaleLink href={href} target="_blank" className={className}>
        {chunks}
      </LocaleLink>
    )
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div className="ui-raised bg-surface-elevated rounded-2xl shadow-2xl w-full max-w-md max-md:max-h-full max-md:overflow-y-auto p-6 max-md:p-4 border border-border-default">
        <h2 className="ui-heading text-lg font-bold text-foreground mb-1">
          {isLegacy ? t('consent.updatedTitle') : t('consent.firstTitle')}
        </h2>
        <p className="text-sm text-foreground-secondary mb-4">
          {isLegacy ? t('consent.updatedBody') : t('consent.firstBody')}
        </p>

        <div className="ui-card bg-surface rounded-lg border border-border-default p-3 mb-4 text-xs text-foreground-secondary space-y-2">
          <p>{t.rich('consent.collect', { b })}</p>
          <p>{t.rich(abroad ? 'consent.whyAbroad' : 'consent.why', { b })}</p>
          <p>{t.rich('consent.sharing', { b })}</p>
        </div>

        <label className="flex items-start gap-2 mb-4 cursor-pointer">
          <input
            type="checkbox"
            checked={accepted}
            onChange={e => setAccepted(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-accent-500 cursor-pointer"
          />
          <span className="text-sm text-foreground select-none">
            {t.rich('consent.agree', {
              privacy: policyLink('/legal/privacy-policy'),
              terms: policyLink('/legal/terms-and-conditions'),
            })}
          </span>
        </label>

        {error && <p className="text-xs text-red-500 mb-3">{error}</p>}

        <button
          onClick={submit}
          disabled={!accepted || submitting}
          className="ui-btn w-full px-4 py-2.5 max-md:py-2 max-md:min-h-control bg-accent-500 hover:bg-accent-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
        >
          {submitting && (
            <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
          )}
          {submitting ? t('consent.recording') : t('consent.accept')}
        </button>

        <p className="text-[10px] text-foreground-muted mt-3 text-center">
          {portal === 'business' ? t('consent.footerBusiness') : t('consent.footerCustomer')}
        </p>
      </div>
    </div>
  )
}
