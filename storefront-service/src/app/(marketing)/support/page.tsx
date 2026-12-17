import { getTranslations } from 'next-intl/server'
import Link from '@/components/i18n/LocaleLink'
import SupportChat from '@/components/visitor/SupportChat'
import { renderUtilityPage } from '@/components/visitor/site/code/parts/utility/site-page'
import { cookies } from 'next/headers'
import { verifyUserToken } from '@/lib/auth/jwt'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { shopperStorefrontContent } from '@/lib/i18n/content/site-content'
import { storeAddressLine } from '@/lib/catalog/brand'
import type { Metadata } from 'next'
import QRCode from 'qrcode'

export async function generateMetadata(): Promise<Metadata> {
  const [storeIdentity, t] = await Promise.all([getStoreIdentity(), getTranslations('marketing.support')])
  return {
    title: t('metaTitle', { store: storeIdentity.name }),
    description: t('metaDescription'),
  }
}

async function getAuthUser() {
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get('user_sid')?.value
    if (!token) return null
    return await verifyUserToken(token)
  } catch {
    return null
  }
}

// "Label: value" per line (or comma-separated); an entry without a colon spans both columns.
function parseHours(text: string): Array<{ label: string; value: string }> {
  return text
    .split(/\r?\n|,\s*(?=[A-Za-z][^,:]*:)/)
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => {
      const i = l.indexOf(':')
      return i > 0 ? { label: l.slice(0, i).trim(), value: l.slice(i + 1).trim() } : { label: l, value: '' }
    })
}

// Help and support. An AI-designed support page places the help itself (<SupportContent />, under its own heading); a
// Site Builder support page is made of the store's own blocks; otherwise it is the page.
export default async function SupportPage({ searchParams }: { searchParams: Promise<{ preview?: string; layout?: string }> }) {
  const site = await renderUtilityPage({ audience: 'store', page: 'support' }, await searchParams, { part: 'SupportContent', core: <SupportBody bare /> })
  if (site) return site
  return <SupportBody />
}

/** The contact details, quick links, policies and support chat; `bare` (an AI design writes the heading) without it. */
async function SupportBody({ bare = false }: { bare?: boolean }) {
  const [storeIdentity, content, address, user, t] = await Promise.all([
    getStoreIdentity(),
    shopperStorefrontContent(),
    storeAddressLine(),
    getAuthUser(),
    getTranslations('marketing.support'),
  ])
  const hours = parseHours(content.businessHours || '')
  const waQr = storeIdentity.whatsapp
    ? await QRCode.toDataURL(`https://wa.me/${storeIdentity.whatsapp}`, { margin: 1, width: 192 }).catch(() => null)
    : null

  return (
    <div className={bare ? 'bg-surface' : 'bg-surface min-h-screen'}>
      <div className="container mx-auto px-4 py-8 md:py-12">
        {/* Header */}
        {!bare && (
        <div className="mb-6 md:mb-8">
          <p className="text-accent-500 text-xs font-bold uppercase tracking-widest mb-1">{t('eyebrow')}</p>
          <h1 className="text-3xl md:text-4xl font-extrabold text-foreground">{t('title')}</h1>
          <p className="text-foreground-secondary mt-1.5 text-sm">{t('subtitle')}</p>
        </div>
        )}

        {/* Info strip — 3 columns */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8 md:mb-10">
          {/* Contact */}
          <div className="bg-surface-elevated rounded-xl border border-border-default p-5 space-y-4">
            <h2 className="font-bold text-foreground text-sm">{t('contactUs')}</h2>

            {storeIdentity.phone && (
              <div>
                <p className="text-xs text-foreground-muted mb-1">{t('phone')}</p>
                <a
                  href={`tel:${storeIdentity.phone}`}
                  className="text-sm font-medium text-foreground hover:text-accent-500 block transition-colors"
                >
                  {storeIdentity.phone}
                </a>
              </div>
            )}

            {storeIdentity.whatsapp && (
              <div>
                <p className="text-xs text-foreground-muted mb-1">WhatsApp</p>
                <a
                  href={`https://wa.me/${storeIdentity.whatsapp}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-medium text-foreground hover:text-accent-500 block transition-colors"
                >
                  {t('whatsappChat', { number: storeIdentity.whatsapp })}
                </a>
                {waQr && (
                  // Scan from a desktop to open the chat on the phone.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={waQr} alt={t('whatsappQr')} width={96} height={96} className="hidden sm:block mt-2 rounded-md border border-border-default bg-white p-1" />
                )}
              </div>
            )}

            {storeIdentity.email && (
              <div>
                <p className="text-xs text-foreground-muted mb-1">{t('email')}</p>
                <a
                  href={`mailto:${storeIdentity.email}`}
                  className="text-sm font-medium text-foreground hover:text-accent-500 transition-colors break-all"
                >
                  {storeIdentity.email}
                </a>
              </div>
            )}

            {address && (
              <div>
                <p className="text-xs text-foreground-muted mb-1">{t('address')}</p>
                <p className="text-sm font-medium text-foreground leading-snug whitespace-pre-line">{address}</p>
              </div>
            )}

            {hours.length > 0 && (
              <div className="pt-1 border-t border-border-default">
                <p className="text-xs text-foreground-muted mb-1.5">{t('hours')}</p>
                <div className="space-y-1">
                  {hours.map((h, i) => (
                    <div key={i} className="flex justify-between gap-3 text-xs">
                      <span className="text-foreground-secondary">{h.label}</span>
                      {h.value && (
                        <span
                          className={/^closed$/i.test(h.value) ? 'text-red-600 dark:text-red-400 font-medium' : 'text-foreground font-medium'}
                        >
                          {h.value}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Quick Links */}
          <div className="bg-surface-elevated rounded-xl border border-border-default p-5">
            <h2 className="font-bold text-foreground text-sm mb-3">{t('quickLinks')}</h2>
            <div className="divide-y divide-border-default">
              {/* i18n-keys: marketing.support.links.* */}
              {[
                { key: 'orders', href: '/orders' },
                { key: 'account', href: '/account' },
                { key: 'wishlist', href: '/wishlist' },
                { key: 'products', href: '/products' },
                { key: 'categories', href: '/categories' },
                { key: 'about', href: '/about' },
              ].map(link => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="flex items-center justify-between py-2 text-sm text-foreground-secondary hover:text-accent-500 transition-colors group"
                >
                  {t(`links.${link.key}`)}
                  <svg
                    className="w-3.5 h-3.5 text-foreground-muted group-hover:text-accent-500 transition-colors shrink-0"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </Link>
              ))}
            </div>
          </div>

          {/* Legal */}
          <div className="bg-surface-elevated rounded-xl border border-border-default p-5">
            <h2 className="font-bold text-foreground text-sm mb-3">{t('legalTitle')}</h2>
            <div className="divide-y divide-border-default">
              {/* i18n-keys: marketing.support.policies.* */}
              {[
                { key: 'privacy', href: '/legal/privacy-policy' },
                { key: 'terms', href: '/legal/terms-and-conditions' },
                { key: 'returns', href: '/legal/return-refund-policy' },
                { key: 'shipping', href: '/legal/shipping-policy' },
                { key: 'cancellation', href: '/legal/cancellation-policy' },
                { key: 'warranty', href: '/legal/warranty-policy' },
                { key: 'faq', href: '/legal/faq' },
                { key: 'grievance', href: '/legal/grievance-redressal' },
              ].map(link => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="flex items-center justify-between py-2 text-sm text-foreground-secondary hover:text-accent-500 transition-colors group"
                >
                  {t(`policies.${link.key}`)}
                  <svg
                    className="w-3.5 h-3.5 text-foreground-muted group-hover:text-accent-500 transition-colors shrink-0"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </Link>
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
            <SupportChat />
          </div>
        ) : (
          <div className="bg-surface-elevated rounded-2xl border border-border-default py-16 text-center shadow-sm">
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
            <Link
              href="/login"
              className="inline-block bg-primary-500 hover:bg-primary-600 text-white px-8 py-2.5 rounded-lg font-semibold text-sm transition-colors"
            >
              {t('signIn')}
            </Link>
          </div>
        )}
      </div>
    </div>
  )
}
