export const dynamic = 'force-dynamic'

import SupportChat from '@/components/visitor/SupportChat'
import { renderSitePage } from '@/components/visitor/site/SitePage'
import { cookies, headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { verifyBusinessToken } from '@/lib/auth/jwt'
import { bp } from '@/lib/shared/business-path'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { storeAddressLine, storeBaseUrlAsync } from '@/lib/catalog/brand'
import Ltr from '@/components/ui/Ltr'

export async function generateMetadata() {
  const storeName = (await getStoreIdentity()).name
  const t = await getTranslations('business.support')
  return {
    title: t('metaTitle', { store: storeName }),
    description: t('metaDescription'),
  }
}

async function getAuthUser() {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get('business_sid')?.value
    if (!token) return null
    return await verifyBusinessToken(token)
  } catch {
    return null
  }
}

export default async function BusinessSupportPage({ searchParams }: { searchParams: Promise<{ preview?: string; layout?: string }> }) {
  // The business portal's Site Builder support page when it has one (or its preview); else the built-in one below.
  const site = await renderSitePage({ audience: 'business', page: 'support' }, await searchParams)
  if (site) return site
  const storeIdentity = await getStoreIdentity()
  // The store's own address; none set → no address row, never another store's.
  const storeAddress = await storeAddressLine()
  // Policy pages live on the store's storefront, not the business host.
  const legal = `${await storeBaseUrlAsync().catch(() => '')}/legal`
  const user = await getAuthUser()
  const hdrs = await headers()
  const host = hdrs.get('x-forwarded-host') ?? hdrs.get('host') ?? ''
  const t = await getTranslations('business.support')
  const tn = await getTranslations('business.nav')

  return (
    <div className="bg-surface min-h-screen">
      <div className="container mx-auto px-4 py-8 md:py-12">
        {/* Header */}
        <div className="mb-6 md:mb-8">
          <p className="text-accent-500 text-xs font-bold uppercase tracking-widest mb-1">{t('eyebrow')}</p>
          <h1 className="text-3xl md:text-4xl font-extrabold text-foreground">{t('title')}</h1>
          <p className="text-foreground-secondary mt-1.5 text-sm">{t('subtitle')}</p>
        </div>

        {/* Info strip — 3 columns */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8 md:mb-10">
          {/* Contact */}
          <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5 space-y-4">
            <h2 className="font-bold text-foreground text-sm">{t('contactUs')}</h2>

            <div>
              <p className="text-xs text-foreground-muted mb-1">{t('email')}</p>
              <a
                href={`mailto:${storeIdentity.email}`}
                className="text-sm font-medium text-foreground hover:text-accent-500 transition-colors break-all"
              >
                <Ltr>{storeIdentity.email}</Ltr>
              </a>
            </div>

            {storeAddress && (
              <div>
                <p className="text-xs text-foreground-muted mb-1">{t('address')}</p>
                <p className="text-sm font-medium text-foreground leading-snug [overflow-wrap:anywhere]">{storeAddress}</p>
              </div>
            )}

            <div className="pt-1 border-t border-border-default">
              <p className="text-xs text-foreground-muted mb-1.5">{t('hours')}</p>
              <div className="space-y-1">
                <div className="flex justify-between gap-3 text-xs">
                  <span className="text-foreground-secondary">{t('weekdays')}</span>
                  <span className="text-foreground font-medium">{t('weekdayHours')}</span>
                </div>
                <div className="flex justify-between gap-3 text-xs">
                  <span className="text-foreground-secondary">{t('saturday')}</span>
                  <span className="text-foreground font-medium">{t('saturdayHours')}</span>
                </div>
                <div className="flex justify-between gap-3 text-xs">
                  <span className="text-foreground-secondary">{t('sunday')}</span>
                  <span className="text-red-500 font-medium">{t('closed')}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Links */}
          <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
            <h2 className="font-bold text-foreground text-sm mb-3">{t('quickLinks')}</h2>
            <div className="divide-y divide-border-default">
              {[
                { label: tn('orders'), href: bp('/business/orders', host) },
                { label: tn('quotes'), href: bp('/business/quotes', host) },
                { label: t('links.account'), href: bp('/business/account', host) },
                { label: t('links.products'), href: bp('/business/products', host) },
                { label: t('links.categories'), href: bp('/business/categories', host) },
                { label: tn('about'), href: bp('/business/about', host) },
              ].map(link => (
                <a
                  key={link.href}
                  href={link.href}
                  className="flex items-center justify-between gap-3 min-h-11 py-2 text-sm text-foreground-secondary hover:text-accent-500 transition-colors group"
                >
                  {link.label}
                  <svg
                    className="w-3.5 h-3.5 text-foreground-muted group-hover:text-accent-500 transition-colors shrink-0 rtl:-scale-x-100"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </a>
              ))}
            </div>
          </div>

          {/* Legal */}
          <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
            <h2 className="font-bold text-foreground text-sm mb-3">{t('legalTitle')}</h2>
            <div className="divide-y divide-border-default">
              {[
                { label: t('policies.privacy'), href: `${legal}/privacy-policy` },
                { label: t('policies.terms'), href: `${legal}/terms-and-conditions` },
                { label: t('policies.returns'), href: `${legal}/return-refund-policy` },
                { label: t('policies.shipping'), href: `${legal}/shipping-policy` },
                { label: t('policies.cancellation'), href: `${legal}/cancellation-policy` },
                { label: t('policies.warranty'), href: `${legal}/warranty-policy` },
                { label: tn('faq'), href: `${legal}/faq` },
                { label: t('policies.grievance'), href: `${legal}/grievance-redressal` },
              ].map(link => (
                <a
                  key={link.href}
                  href={link.href}
                  className="flex items-center justify-between gap-3 min-h-11 py-2 text-sm text-foreground-secondary hover:text-accent-500 transition-colors group"
                >
                  {link.label}
                  <svg
                    className="w-3.5 h-3.5 text-foreground-muted group-hover:text-accent-500 transition-colors shrink-0 rtl:-scale-x-100"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </a>
              ))}
            </div>
          </div>
        </div>

        {/* Chat — below info strip */}
        <div className="mb-2">
          <p className="text-accent-500 text-xs font-bold uppercase tracking-widest mb-1">{t('chatEyebrow')}</p>
          <h2 className="text-xl md:text-2xl font-extrabold text-foreground mb-4">{t('chatTitle')}</h2>
        </div>
        {user ? (
          <div
            className="rounded-2xl border border-border-default overflow-hidden shadow-sm"
            style={{ height: '65vh', minHeight: '480px', maxHeight: '680px' }}
          >
            <SupportChat portalHeader="business" />
          </div>
        ) : (
          <div className="bg-surface-elevated rounded-2xl border border-border-default px-4 py-10 sm:py-16 text-center shadow-sm">
            <div className="w-16 h-16 bg-primary-100 dark:bg-primary-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
              <svg className="w-8 h-8 text-primary-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
                />
              </svg>
            </div>
            <h2 className="text-lg font-bold text-foreground mb-2">{t('signInTitle')}</h2>
            <p className="text-foreground-secondary text-sm mb-6 max-w-sm mx-auto">
              {t('signInBody')}
            </p>
            <a
              href={bp('/business/signin', host)}
              className="inline-flex items-center justify-center min-h-11 max-md:min-h-control bg-primary-500 hover:bg-primary-600 text-white px-8 py-2.5 max-md:py-2 rounded-lg font-semibold text-sm transition-colors"
            >
              {tn('signIn')}
            </a>
          </div>
        )}
      </div>
    </div>
  )
}
