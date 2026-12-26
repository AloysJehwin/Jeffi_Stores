'use client'

import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Header from './visitor/Header'
import { CartProvider } from '@/contexts/CartContext'
import { FlyToCartProvider } from '@/contexts/FlyToCartContext'
import { WishlistProvider } from '@/contexts/WishlistContext'
import { AuthProvider } from '@/contexts/AuthContext'
import PreferredLocaleSync from '@/components/i18n/PreferredLocaleSync'
import { ToastProvider } from '@/contexts/ToastContext'
import { ThemeProvider } from '@/contexts/ThemeContext'
import { ConfirmProvider } from '@/contexts/ConfirmContext'
import { CompareProvider } from '@/contexts/CompareContext'
import { StoreConfigProvider, type StoreConfig } from '@/contexts/StoreConfigContext'
import CompareBar from '@/components/visitor/CompareBar'
import PageTracker from './visitor/PageTracker'
import PolicyConsentGate from './PolicyConsentGate'
import NumberInputWheelGuard from './NumberInputWheelGuard'
import CookieConsentBanner, { CookieSettingsLink } from './visitor/CookieConsentBanner'
import AnnouncementBar from '@/components/visitor/AnnouncementBar'
import Footer from './visitor/Footer'
import PoweredByLine from './visitor/PoweredByLine'
import LocaleLink from '@/components/i18n/LocaleLink'
import LanguageSwitcher from '@/components/i18n/LanguageSwitcher'
import PhotoCredits from './visitor/site/PhotoCredits'
import WithdrawalLinks from './visitor/WithdrawalLinks'
import type { StockCredit } from '@/lib/ai/stock-credits'

// Moves focus to the page's main region, so the next Tab starts after the header (the hash alone leaves it behind).
function skipToContent(e: React.MouseEvent<HTMLAnchorElement>) {
  const main = document.getElementById('main-content')
  if (!main) return
  e.preventDefault()
  main.focus()
  main.scrollIntoView()
}

export default function ConditionalLayout({
  children,
  initialStoreConfig,
  isFormsSubdomain,
  isDocumentSubdomain,
  isBusinessSubdomain,
  isAdminSubdomain,
  isEcomSubdomain,
  isCertPortalSubdomain,
  isVaultSubdomain,
  isControllerSubdomain,
  cookieConsent,
  codeChrome,
  photoCredits,
}: {
  children: React.ReactNode
  /** The store's AI-written header, footer and announcement bar (AI Site Studio), in place of the built-in ones. */
  codeChrome?: { header: React.ReactNode | null; footer: React.ReactNode | null; announcement: React.ReactNode | null } | null
  /** Credits for the stock photos the store shows (lib/site/photo-credits.ts). */
  photoCredits?: StockCredit[]
  initialStoreConfig?: StoreConfig
  isFormsSubdomain?: boolean
  isDocumentSubdomain?: boolean
  isBusinessSubdomain?: boolean
  isAdminSubdomain?: boolean
  isEcomSubdomain?: boolean
  isCertPortalSubdomain?: boolean
  isVaultSubdomain?: boolean
  /** controller.<root>: staff chrome only (the controller brings its own shell). */
  isControllerSubdomain?: boolean
  cookieConsent?: boolean
}) {
  const pathname = usePathname()
  const tChrome = useTranslations('storefront.chrome')
  // The vault brings its own chrome; host paths there are /library, not /vault/*.
  if (isVaultSubdomain) return <div data-app-root style={{ display: 'contents' }}>{children}</div>
  const isAdminPage = isAdminSubdomain || pathname?.startsWith('/admin')
  const isBusinessPage = !isAdminPage && (isBusinessSubdomain || pathname?.startsWith('/business'))
  const isFormsPage = isFormsSubdomain || pathname?.startsWith('/forms')
  const isDocumentPage =
    isDocumentSubdomain ||
    pathname?.startsWith('/invoice/') ||
    pathname?.startsWith('/quotation/') ||
    pathname?.startsWith('/purchaseorder/')
  const isEcomPage = isEcomSubdomain || pathname?.startsWith('/ecom')
  const isCertPortalPage = isCertPortalSubdomain || pathname?.startsWith('/certportal')
  const isStaffPage = pathname?.startsWith('/staff')

  if (isAdminPage || isFormsPage || isDocumentPage || isBusinessPage || isEcomPage || isCertPortalPage || isStaffPage || isControllerSubdomain) {
    return (
      <StoreConfigProvider initialConfig={initialStoreConfig}>
        <ThemeProvider>
          <AuthProvider meEndpoint={isBusinessPage ? '/api/business/me' : '/api/auth/me'}>
            <ToastProvider>
              <ConfirmProvider>
                <NumberInputWheelGuard />
                <div data-app-root style={{ display: 'contents' }}>{children}</div>
                {isBusinessPage && <PolicyConsentGate />}
              </ConfirmProvider>
            </ToastProvider>
          </AuthProvider>
        </ThemeProvider>
      </StoreConfigProvider>
    )
  }

  return (
    <StoreConfigProvider initialConfig={initialStoreConfig}>
      <ThemeProvider>
        <AuthProvider>
          <CartProvider>
            <FlyToCartProvider>
              <WishlistProvider>
              <ToastProvider>
                <ConfirmProvider>
                  <CompareProvider>
                    <NumberInputWheelGuard />
                    <div data-storefront data-app-root className="flex flex-col min-h-[100dvh] bg-surface">
                      <a href="#main-content" className="skip-link" onClick={skipToContent}>{tChrome('skipToContent')}</a>
                      <PageTracker />
                      <PreferredLocaleSync />
                      {codeChrome?.header ?? <Header />}
                      <main id="main-content" tabIndex={-1} className={`flex-1 bg-surface ${codeChrome?.header ? '' : 'pt-[calc(4rem+env(safe-area-inset-top,0px))] lg:pt-[calc(5rem+env(safe-area-inset-top,0px))]'}`}>
                        {codeChrome?.announcement ?? <AnnouncementBar />}
                        {children}
                      </main>
                      {codeChrome?.footer ? (
                        <>
                          {codeChrome.footer}
                          <div className="bg-surface px-4 pt-3 text-center text-xs text-foreground-muted">
                            <LocaleLink href="/accessibility" className="inline-flex min-h-[24px] items-center underline max-md:relative max-md:hit-44">{tChrome('footer.accessibility')}</LocaleLink>
                            <WithdrawalLinks linkClassName="ms-3 inline-flex min-h-[24px] items-center underline max-md:relative max-md:hit-44" />
                            {/* A designed footer brings no language choice of its own; this hides itself with one language. */}
                            <LanguageSwitcher className="ms-3 inline-flex align-middle" />
                          </div>
                          <PhotoCredits credits={photoCredits} className="bg-surface px-4 py-3 text-center text-xs text-foreground-muted" />
                          {cookieConsent && (
                            <div className="bg-surface px-4 py-3 text-center text-xs text-foreground-muted">
                              <CookieSettingsLink className="underline max-md:relative max-md:hit-44" />
                            </div>
                          )}
                          <PoweredByLine />
                        </>
                      ) : (
                        // The built-in footer draws PoweredByLine inside its own strip.
                        <Footer cookieConsent={cookieConsent} photoCredits={photoCredits} />
                      )}
                    </div>
                    <CompareBar />
                    <PolicyConsentGate />
                    {cookieConsent && <CookieConsentBanner />}
                  </CompareProvider>
                </ConfirmProvider>
              </ToastProvider>
            </WishlistProvider>
            </FlyToCartProvider>
          </CartProvider>
        </AuthProvider>
      </ThemeProvider>
    </StoreConfigProvider>
  )
}
