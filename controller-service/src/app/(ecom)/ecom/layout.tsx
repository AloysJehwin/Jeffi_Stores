import type { Metadata } from 'next'
import { appIcons } from '@/lib/shared/app-icons'
import { cookies, headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import IntlProvider from '@/components/i18n/IntlProvider'
import { OWNER_COOKIE, resolveOwnerSession } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { COUPON_COOKIE, linkCode } from '@controller/lib/platform-coupons/link'
import AttributionCapture from './AttributionCapture'
import CouponLink from './CouponLink'
import EcomVisitTracker from './EcomVisitTracker'
import EcomNav from './EcomNav'
import EcomMain from './EcomMain'
import EcomFooter from './EcomFooter'
import { EcomConsent, VisitorMark } from './_visitor/Visitor'
import { Fraunces, Instrument_Sans } from 'next/font/google'
import './ecom.css'

const display = Fraunces({ subsets: ['latin'], weight: 'variable', axes: ['SOFT', 'opsz'], variable: '--font-display', display: 'swap' })
// The one italic line on the first page: fetched only there.
const displayItalic = Fraunces({ subsets: ['latin'], weight: '500', style: 'italic', variable: '--font-display-italic', display: 'swap', preload: false })
const text = Instrument_Sans({ subsets: ['latin'], weight: 'variable', variable: '--font-ecom-sans', display: 'swap' })

export const dynamic = 'force-dynamic'

// Overrides the root layout's store title and description (the flagship's on this host); pages set their own title.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('controller.ecom')
  return {
    title: { default: 'Jeffi Commerce', template: '%s · Jeffi Commerce' },
    description: t('meta.description'),
    appleWebApp: { capable: true, title: 'Jeffi Commerce', statusBarStyle: 'default' },
    icons: appIcons('commerce'),
  }
}

// Layout for the ecom control-plane surface. Reads the owner session server-side
// and renders the custom ecom nav; the storefront Header/Footer are suppressed
// for /ecom by ConditionalLayout.
export default async function EcomLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies()
  const sid = jar.get(OWNER_COOKIE)?.value
  // Minimal signals from headers (server component can't use the request object directly).
  const h = await headers()
  const signals = {
    userAgent: h.get('user-agent'),
    acceptLanguage: h.get('accept-language'),
    uaPlatform: h.get('sec-ch-ua-platform'),
  }
  const owner = await resolveOwnerSession(sid, signals as any).catch(() => null)
  const tc = await getTranslations('storefront.chrome')
  const coupon = linkCode(jar.get(COUPON_COOKIE)?.value)

  return (
    <IntlProvider namespaces={['controller.ecom', 'storefront.consent']}>
      <div className={`ecom-scope ${display.variable} ${displayItalic.variable} ${text.variable} min-h-screen bg-surface flex flex-col`}>
        <a href="#main-content" className="skip-link">{tc('skipToContent')}</a>
        <AttributionCapture />
        <CouponLink code={coupon} signedIn={!!owner} />
        <EcomVisitTracker />
        <VisitorMark />
        <EcomNav owner={owner ? { email: owner.email, name: owner.name } : null} />
        <EcomMain footer={<EcomFooter />} coupon={owner ? null : coupon}>{children}</EcomMain>
        <EcomConsent />
      </div>
    </IntlProvider>
  )
}
