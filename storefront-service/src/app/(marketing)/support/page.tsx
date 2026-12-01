import SupportChat from '@/components/visitor/SupportChat'
import { renderUtilityPage } from '@/components/visitor/site/code/parts/utility/site-page'
import { cookies } from 'next/headers'
import { verifyUserToken } from '@/lib/auth/jwt'
import { getStoreIdentity, getStorefrontContent } from '@/lib/catalog/site-controls'
import { storeAddressLine } from '@/lib/catalog/brand'
import type { Metadata } from 'next'
import QRCode from 'qrcode'

export async function generateMetadata(): Promise<Metadata> {
  const storeIdentity = await getStoreIdentity()
  return {
    title: `Support | ${storeIdentity.name}`,
    description: 'Get help with your orders, payments, and more.',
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
  const [storeIdentity, content, address, user] = await Promise.all([
    getStoreIdentity(),
    getStorefrontContent(),
    storeAddressLine(),
    getAuthUser(),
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
          <p className="text-accent-500 text-xs font-bold uppercase tracking-widest mb-1">Help &amp; Support</p>
          <h1 className="text-3xl md:text-4xl font-extrabold text-foreground">How can we help?</h1>
          <p className="text-foreground-secondary mt-1.5 text-sm">Chat with our support bot or reach us directly.</p>
        </div>
        )}

        {/* Info strip — 3 columns */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8 md:mb-10">
          {/* Contact */}
          <div className="bg-surface-elevated rounded-xl border border-border-default p-5 space-y-4">
            <h2 className="font-bold text-foreground text-sm">Contact Us</h2>

            {storeIdentity.phone && (
              <div>
                <p className="text-xs text-foreground-muted mb-1">Phone</p>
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
                  Chat on WhatsApp · +{storeIdentity.whatsapp}
                </a>
                {waQr && (
                  // Scan from a desktop to open the chat on the phone.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={waQr} alt="QR code to chat on WhatsApp" width={96} height={96} className="hidden sm:block mt-2 rounded-md border border-border-default bg-white p-1" />
                )}
              </div>
            )}

            {storeIdentity.email && (
              <div>
                <p className="text-xs text-foreground-muted mb-1">Email</p>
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
                <p className="text-xs text-foreground-muted mb-1">Address</p>
                <p className="text-sm font-medium text-foreground leading-snug whitespace-pre-line">{address}</p>
              </div>
            )}

            {hours.length > 0 && (
              <div className="pt-1 border-t border-border-default">
                <p className="text-xs text-foreground-muted mb-1.5">Business Hours</p>
                <div className="space-y-1">
                  {hours.map((h, i) => (
                    <div key={i} className="flex justify-between gap-3 text-xs">
                      <span className="text-foreground-secondary">{h.label}</span>
                      {h.value && (
                        <span
                          className={/^closed$/i.test(h.value) ? 'text-red-500 font-medium' : 'text-foreground font-medium'}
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
            <h2 className="font-bold text-foreground text-sm mb-3">Quick Links</h2>
            <div className="divide-y divide-border-default">
              {[
                { label: 'My Orders', href: '/orders' },
                { label: 'My Account', href: '/account' },
                { label: 'Wishlist', href: '/wishlist' },
                { label: 'Browse Products', href: '/products' },
                { label: 'All Categories', href: '/categories' },
                { label: 'About Us', href: '/about' },
              ].map(link => (
                <a
                  key={link.href}
                  href={link.href}
                  className="flex items-center justify-between py-2 text-sm text-foreground-secondary hover:text-accent-500 transition-colors group"
                >
                  {link.label}
                  <svg
                    className="w-3.5 h-3.5 text-foreground-muted group-hover:text-accent-500 transition-colors shrink-0"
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
          <div className="bg-surface-elevated rounded-xl border border-border-default p-5">
            <h2 className="font-bold text-foreground text-sm mb-3">Legal &amp; Policies</h2>
            <div className="divide-y divide-border-default">
              {[
                { label: 'Privacy Policy', href: '/legal/privacy-policy' },
                { label: 'Terms & Conditions', href: '/legal/terms-and-conditions' },
                { label: 'Return & Refund Policy', href: '/legal/return-refund-policy' },
                { label: 'Shipping Policy', href: '/legal/shipping-policy' },
                { label: 'Cancellation Policy', href: '/legal/cancellation-policy' },
                { label: 'Warranty Policy', href: '/legal/warranty-policy' },
                { label: 'FAQ', href: '/legal/faq' },
                { label: 'Grievance Redressal', href: '/legal/grievance-redressal' },
              ].map(link => (
                <a
                  key={link.href}
                  href={link.href}
                  className="flex items-center justify-between py-2 text-sm text-foreground-secondary hover:text-accent-500 transition-colors group"
                >
                  {link.label}
                  <svg
                    className="w-3.5 h-3.5 text-foreground-muted group-hover:text-accent-500 transition-colors shrink-0"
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
          <p className="text-accent-500 text-xs font-bold uppercase tracking-widest mb-1">Support Chat</p>
          <h2 className="text-xl md:text-2xl font-extrabold text-foreground mb-4">Chat with us</h2>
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
            <h2 className="text-lg font-bold text-foreground mb-2">Sign in to use Support Chat</h2>
            <p className="text-foreground-secondary text-sm mb-6 max-w-sm mx-auto">
              Log in to chat with our support bot and get help with your orders and account.
            </p>
            <a
              href="/login"
              className="inline-block bg-primary-500 hover:bg-primary-600 text-white px-8 py-2.5 rounded-lg font-semibold text-sm transition-colors"
            >
              Sign In
            </a>
          </div>
        )}
      </div>
    </div>
  )
}
