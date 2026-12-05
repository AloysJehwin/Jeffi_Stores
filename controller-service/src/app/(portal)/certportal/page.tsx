import { useTranslations } from 'next-intl'
import PortalShell from '@/components/portal/PortalShell'
import PortalSignIn from '@/components/portal/PortalSignIn'
import { certPortal } from './portal-text'

export const dynamic = 'force-dynamic'

// certificate.jeffistores.in sign-in: Google or one-time email code. Desktop is the split screen
// (brand panel + form); mobile is a single full-width column. /certs is gated by middleware.
export default function CertPortalPage() {
  const t = useTranslations('controller.console')
  const config = certPortal(t)
  return (
    <PortalShell
      navTitle={config.navTitle}
      homeHref={config.homeHref}
      brand={config.brand}
      contentWidth="max-w-sm"
      hideNav
    >
      <PortalSignIn config={config} />
    </PortalShell>
  )
}
