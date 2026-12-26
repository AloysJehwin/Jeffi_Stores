'use client'

import Link from 'next/link'
import { useState, useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { Menu, X } from 'lucide-react'
import { bp } from '@/lib/shared/business-path'
import ThemeToggle from '@/components/ThemeToggle'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

type AuthState = 'guest' | 'pending' | 'approved' | 'rejected'

export default function BusinessPublicHeader({ authState = 'guest' }: { authState?: AuthState }) {
  const t = useTranslations('business.nav')
  const tc = useTranslations('common')
  const [mobileOpen, setMobileOpen] = useState(false)
  const { identity } = useStoreConfig()

  useEffect(() => {
    if (!mobileOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMobileOpen(false)
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [mobileOpen])

  const renderDesktopCtas = () => {
    if (authState === 'approved') {
      return (
        <Link
          href={bp('/business/products')}
          className="ui-btn inline-flex items-center gap-1.5 px-4 py-2 max-md:min-h-control rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold transition-colors"
        >
          {t('continueToPortal')}
          <svg className="w-4 h-4 rtl:-scale-x-100" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
          </svg>
        </Link>
      )
    }
    if (authState === 'pending') {
      return (
        <Link
          href={bp('/business/pending')}
          className="ui-btn inline-flex items-center px-4 py-2 max-md:min-h-control rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold transition-colors"
        >
          {t('approvalPending')}
        </Link>
      )
    }
    return (
      <>
        <Link
          href={bp('/business/signin')}
          className="ui-btn inline-flex items-center px-3 py-2 max-md:min-h-control rounded-lg text-sm font-medium text-foreground-secondary hover:text-foreground transition-colors"
        >
          {t('signIn')}
        </Link>
        <Link
          href={bp('/business/signup')}
          className="ui-btn inline-flex items-center px-4 py-2 max-md:min-h-control rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold transition-colors"
        >
          {t('register')}
        </Link>
      </>
    )
  }

  const renderMobileCtas = () => {
    const close = () => setMobileOpen(false)
    if (authState === 'approved') {
      return (
        <Link
          onClick={close}
          href={bp('/business/products')}
          className="ui-btn flex items-center justify-center gap-1.5 w-full px-4 py-3 max-md:min-h-control rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-base font-semibold transition-colors"
        >
          {t('continueToPortal')}
          <svg className="w-4 h-4 rtl:-scale-x-100" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
          </svg>
        </Link>
      )
    }
    if (authState === 'pending') {
      return (
        <Link
          onClick={close}
          href={bp('/business/pending')}
          className="ui-btn flex items-center justify-center w-full px-4 py-3 max-md:min-h-control rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-base font-semibold transition-colors"
        >
          {t('approvalPending')}
        </Link>
      )
    }
    return (
      <div className="grid grid-cols-2 gap-3">
        <Link
          onClick={close}
          href={bp('/business/signin')}
          className="ui-btn flex items-center justify-center px-4 py-3 max-md:min-h-control rounded-lg border border-border-default text-foreground text-sm font-semibold hover:bg-surface-secondary transition-colors"
        >
          {t('signIn')}
        </Link>
        <Link
          onClick={close}
          href={bp('/business/signup')}
          className="ui-btn flex items-center justify-center px-4 py-3 max-md:min-h-control rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold transition-colors"
        >
          {t('register')}
        </Link>
      </div>
    )
  }

  return (
    <header className="bg-surface-elevated shadow-sm dark:shadow-none dark:border-b dark:border-border-default fixed top-0 start-0 end-0 z-40 w-full">
      <div className="container mx-auto px-3 sm:px-4">
        <div className="flex items-center justify-between h-16 sm:h-16 lg:h-20 gap-2">
          <Link
            href={bp('/business')}
            className="flex items-center shrink-0 min-w-0"
            onClick={() => setMobileOpen(false)}
          >
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              {identity.logoUrl && (
                <img
                  src={identity.logoUrl}
                  alt={t('logoAlt', { name: identity.name })}
                  className="h-8 sm:h-10 lg:h-12 w-auto shrink-0"
                />
              )}
              <div className="min-w-0">
                <div className="text-base sm:text-lg lg:text-xl font-bold text-secondary-500 dark:text-primary-400 truncate leading-tight">
                  {identity.name}
                </div>
                <div className="text-[10px] sm:text-xs text-accent-500 font-semibold leading-tight">{t('portal')}</div>
              </div>
            </div>
          </Link>

          <nav className="hidden lg:flex items-center gap-8">
            <a
              href="#advantages"
              className="text-foreground-secondary hover:text-accent-500 font-medium transition-colors"
            >
              {t('whyBusiness')}
            </a>
            <a
              href="#how-it-works"
              className="text-foreground-secondary hover:text-accent-500 font-medium transition-colors"
            >
              {t('howItWorks')}
            </a>
            <a href="#faq" className="text-foreground-secondary hover:text-accent-500 font-medium transition-colors">
              {t('faq')}
            </a>
          </nav>

          <div className="hidden lg:flex items-center gap-3 shrink-0">
            <ThemeToggle />
            {renderDesktopCtas()}
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen(o => !o)}
            className="ui-btn lg:hidden -me-1 w-11 max-md:w-control h-11 max-md:h-control shrink-0 flex items-center justify-center rounded-lg text-foreground-secondary hover:bg-surface-secondary active:scale-95 transition-all"
            aria-label={t('menu')}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="w-6 h-6" aria-hidden /> : <Menu className="w-6 h-6" aria-hidden />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <>
          <div
            className="lg:hidden fixed inset-0 z-50 bg-black/50 transition-opacity duration-300"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div role="dialog" aria-modal="true" aria-label={t('menu')} className="ui-raised lg:hidden fixed top-0 start-0 bottom-0 z-50 w-4/5 max-w-xs bg-surface-elevated shadow-xl flex flex-col overflow-y-auto transition-transform duration-300 ease-in-out translate-x-0">
            <div className="flex items-center justify-between p-4 border-b border-border-default">
              <Link href={bp('/business')} className="flex items-center gap-2 min-w-0" onClick={() => setMobileOpen(false)}>
                {identity.logoUrl && (
                  <img src={identity.logoUrl} alt={t('logoAlt', { name: identity.name })} className="h-10 w-auto shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="font-bold text-secondary-500 dark:text-primary-400 leading-tight truncate">
                    {identity.name}
                  </div>
                  <div className="text-xs text-accent-500 font-semibold leading-tight">{t('portal')}</div>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="ui-btn shrink-0 w-11 max-md:w-control h-11 max-md:h-control flex items-center justify-center text-foreground-muted hover:text-foreground rounded-lg"
                aria-label={t('closeMenu')}
              >
                <X className="w-6 h-6" aria-hidden />
              </button>
            </div>

            <nav className="flex flex-col p-4 gap-1">
              <a
                onClick={() => setMobileOpen(false)}
                href="#advantages"
                className="ui-btn px-4 py-3 rounded-lg text-sm font-medium text-foreground-secondary hover:bg-surface-secondary transition-colors"
              >
                {t('whyBusiness')}
              </a>
              <a
                onClick={() => setMobileOpen(false)}
                href="#how-it-works"
                className="ui-btn px-4 py-3 rounded-lg text-sm font-medium text-foreground-secondary hover:bg-surface-secondary transition-colors"
              >
                {t('howItWorks')}
              </a>
              <a
                onClick={() => setMobileOpen(false)}
                href="#faq"
                className="ui-btn px-4 py-3 rounded-lg text-sm font-medium text-foreground-secondary hover:bg-surface-secondary transition-colors"
              >
                {t('faq')}
              </a>
            </nav>

            <div className="border-t border-border-default mx-4" />

            <div className="p-4">{renderMobileCtas()}</div>

            <div className="mt-auto p-4 border-t border-border-default">
              <div className="flex items-center justify-between px-4">
                <span className="text-sm text-foreground-muted">{tc('theme.label')}</span>
                <ThemeToggle />
              </div>
            </div>
          </div>
        </>
      )}
    </header>
  )
}
