'use client'

import { useAuth } from '@/contexts/AuthContext'
import { useEffect } from 'react'
import { useBarePathname, useLocaleRouter } from '@/components/i18n/LocaleRouting'
import { AccountNavBar } from '@/components/visitor/AccountSidebar'
import { AccountSearchProvider, useAccountSearch } from '@/contexts/AccountSearchContext'
import { bp } from '@/lib/shared/business-path'
import { businessHostForHost } from '@/lib/tenancy/forms-host'

// Account pages the business portal also has, at the same path.
const BUSINESS_ACCOUNT_PATHS = ['/account/orders', '/account/addresses', '/account/transactions', '/account/subscriptions']

function PathnameClearer() {
  const pathname = useBarePathname()
  const { clear } = useAccountSearch()
  useEffect(() => {
    clear()
  }, [pathname])
  return null
}

export default function AccountShell({ children }: { children: React.ReactNode }) {
  const { user, isLoading, unsure } = useAuth()
  const router = useLocaleRouter()
  const pathname = useBarePathname()

  useEffect(() => {
    if (!isLoading && user?.isBusiness) {
      // On prod the business portal lives at business.jeffistores.in (no /business prefix);
      // locally it's served from /business on the same origin. Cross-origin redirects
      // need a full URL via window.location, not router.replace.
      const host = typeof window !== 'undefined' ? window.location.hostname : ''
      const isLocal = /^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/.test(host) || host.endsWith('.local')
      // Keep the page when the portal has the same one (an order link from an email still opens
      // that order); anything retail-only lands on the portal's account page.
      const portalPath = BUSINESS_ACCOUNT_PATHS.some(p => pathname === p || pathname.startsWith(`${p}/`))
        ? pathname
        : '/account'
      if (isLocal) {
        // bp() auto-detects the host — on business.* it returns '/', otherwise '/business'.
        router.replace(bp(`/business${portalPath}`))
      } else {
        // The current store's own portal: business. on the platform, {slug}.business. on a tenant.
        window.location.href = `https://${businessHostForHost(host)}${portalPath}`
      }
    }
  }, [user, isLoading, router, pathname])

  // Unsure who it is: each page shows its skeleton meanwhile.
  if ((isLoading && !unsure) || user?.isBusiness) return null

  return (
    <AccountSearchProvider>
      <PathnameClearer />
      <div className="flex flex-col min-h-screen bg-surface">
        {/* contents keeps the bar sticky in this column; an AI-designed page draws its own (globals.css hides this one) */}
        <div className="account-nav-top contents">
          <AccountNavBar />
        </div>
        <div className="flex-1">{children}</div>
      </div>
    </AccountSearchProvider>
  )
}
