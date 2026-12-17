'use client'

import { usePathname } from 'next/navigation'
import { splitLocalePrefix } from '@jeffi/i18n'

// Wraps the ecom page content. The nav is `fixed`, so content needs top offset —
// but only where the nav actually renders. Mirrors EcomNav's hide logic so auth
// pages (no nav) don't get a blank strip at the top.
const NO_NAV = ['/signin', '/signup']
// The public pages carry the footer; the console, onboarding and sign-in don't.
const FOOTER_ON = ['/', '/pricing', '/partners', '/apps', '/tools']

export default function EcomMain({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) {
  const pathname = usePathname()
  // The page's own path: no /ecom, no language prefix.
  const bare = splitLocalePrefix(pathname.replace(/^\/ecom(?=\/|$)/, '') || '/').pathname
  const hideNav = NO_NAV.includes(bare) || bare.startsWith('/dashboard')
  // The console and onboarding frames draw their own <main>; this one is then a plain wrapper (one <main> a page).
  const Region = bare.startsWith('/dashboard') || bare.startsWith('/onboard') ? 'div' : 'main'
  return (
    <>
      <Region id="main-content" tabIndex={-1} className={`flex-1 ${hideNav ? '' : 'pt-14'}`}>{children}</Region>
      {(FOOTER_ON.includes(bare) || bare.startsWith('/apps/') || bare.startsWith('/tools/')) && footer}
    </>
  )
}
