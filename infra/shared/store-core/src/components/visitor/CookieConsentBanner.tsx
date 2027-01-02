'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import Link from '@/components/i18n/LocaleLink'
import Toggle from '@/components/ui/Toggle'
import { OPEN_COOKIE_SETTINGS_EVENT, readConsent, saveConsent, type ConsentChoice } from '@/lib/client/consent'

/** plainPrivacyLink: a full page load to the policy, for hosts where /legal is another app (ecom). */
export default function CookieConsentBanner({ plainPrivacyLink = false }: { plainPrivacyLink?: boolean } = {}) {
  const t = useTranslations('storefront.consent')
  const [open, setOpen] = useState(false)
  const [customise, setCustomise] = useState(false)
  const [choice, setChoice] = useState<ConsentChoice>({ analytics: false, ads: false })
  const panel = useRef<HTMLDivElement>(null)
  const reopened = useRef(false)

  // Reopened from the footer: keyboard users land on the banner; Esc dismisses it without changing the choice.
  useEffect(() => {
    if (!open || !reopened.current) return
    reopened.current = false
    panel.current?.querySelector<HTMLElement>('button, input, [role="switch"]')?.focus()
  }, [open, customise])

  useEffect(() => {
    const stored = readConsent()
    if (stored) setChoice(stored)
    else setOpen(true)
    const reopen = () => {
      setChoice(readConsent() ?? { analytics: false, ads: false })
      setCustomise(true)
      reopened.current = true
      setOpen(true)
    }
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, reopen)
    return () => window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, reopen)
  }, [])

  if (!open) return null

  const decide = (c: ConsentChoice) => {
    saveConsent(c)
    setChoice(c)
    setOpen(false)
    setCustomise(false)
  }

  const btn = 'ui-btn px-4 h-control text-sm font-medium rounded-lg transition-colors'
  const secondary = `${btn} border border-border-secondary text-foreground hover:bg-surface-secondary`

  return (
    <div
      ref={panel}
      role="dialog"
      aria-modal="false"
      aria-labelledby="cookie-consent-title"
      onKeyDown={e => {
        if (e.key === 'Escape' && readConsent()) setOpen(false)
      }}
      data-foot-bar=""
      className="fixed inset-x-0 bottom-0 z-[90] p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pointer-events-none"
    >
      <div className="ui-raised pointer-events-auto mx-auto max-w-3xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain bg-surface-elevated border border-border-default rounded-2xl shadow-2xl p-4 sm:p-5">
        <h2 id="cookie-consent-title" className="ui-heading text-base font-semibold text-foreground">
          {t('title')}
        </h2>
        <p className="mt-1 text-sm text-foreground-secondary">
          {t.rich('body', {
            link: chunks =>
              plainPrivacyLink ? (
                <a href="/legal/privacy-policy" className="text-accent-600 hover:underline">
                  {chunks}
                </a>
              ) : (
                <Link href="/legal/privacy-policy" className="text-accent-600 hover:underline">
                  {chunks}
                </Link>
              ),
          })}
        </p>

        {customise && (
          <div className="mt-4 space-y-3 border-t border-border-default pt-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-foreground">{t('essential')}</p>
                <p className="text-xs text-foreground-muted">{t('essentialHint')}</p>
              </div>
              <Toggle checked onChange={() => {}} disabled size="sm" />
            </div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-foreground">{t('analytics')}</p>
                <p className="text-xs text-foreground-muted">{t('analyticsHint')}</p>
              </div>
              <Toggle
                checked={choice.analytics}
                onChange={v => setChoice(c => ({ ...c, analytics: v }))}
                size="sm"
                id="consent-analytics"
                ariaLabel={t('analytics')}
              />
            </div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-foreground">{t('advertising')}</p>
                <p className="text-xs text-foreground-muted">{t('advertisingHint')}</p>
              </div>
              <Toggle
                checked={choice.ads}
                onChange={v => setChoice(c => ({ ...c, ads: v }))}
                size="sm"
                id="consent-ads"
                ariaLabel={t('advertising')}
              />
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          {customise ? (
            <button type="button" className={secondary} onClick={() => decide(choice)}>
              {t('save')}
            </button>
          ) : (
            <button type="button" className={secondary} onClick={() => setCustomise(true)}>
              {t('customise')}
            </button>
          )}
          <button type="button" className={secondary} onClick={() => decide({ analytics: false, ads: false })}>
            {t('reject')}
          </button>
          <button
            type="button"
            className={`${btn} bg-accent-600 text-white hover:bg-accent-700`}
            onClick={() => decide({ analytics: true, ads: true })}
          >
            {t('accept')}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Reopens the consent banner. Renders nothing on stores without a Google tag. */
export function CookieSettingsLink({ className }: { className?: string }) {
  const t = useTranslations('storefront.chrome')
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    setEnabled(!!(window as unknown as { jeffiConsent?: boolean }).jeffiConsent)
  }, [])
  if (!enabled) return null
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT))}
      className={className}
    >
      {t('footer.cookieSettings')}
    </button>
  )
}
