import { useTranslations } from 'next-intl'
import PortalShell from '@/components/portal/PortalShell'
import PortalSignOutButton from '@/components/portal/PortalSignOutButton'
import { CERT_PORTAL } from '@/lib/tenancy/portal-config'
import CertList from './CertList'
import { certPortal } from '../portal-text'

export const dynamic = 'force-dynamic'

// Signed-in cert list + one-time download + install help. Middleware gates this path on the portal
// cookie, so an unauthenticated visitor is redirected to / before reaching here.
export default function CertsPage() {
  const t = useTranslations('controller.console')
  return (
    <PortalShell
      navTitle={certPortal(t).navTitle}
      homeHref={CERT_PORTAL.successHref}
      navRight={<PortalSignOutButton endpoint={CERT_PORTAL.auth.logout} homeHref={CERT_PORTAL.homeHref} label={t('certportal.signOut')} />}
      contentWidth="max-w-6xl"
    >
      <h1 className="text-2xl font-bold text-foreground">{t('certportal.certs.title')}</h1>
      <p className="mt-2 max-w-3xl text-sm text-foreground-secondary">
        {t('certportal.certs.intro')}
      </p>
      <CertList />
    </PortalShell>
  )
}
