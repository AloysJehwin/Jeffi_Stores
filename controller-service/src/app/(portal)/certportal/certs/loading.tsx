import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'
import PortalTopNav from '@/components/portal/PortalTopNav'
import { CERT_PORTAL } from '@/lib/tenancy/portal-config'
import CertsLoading from './CertsLoading'
import { certPortal } from '../portal-text'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <div className="min-h-screen flex flex-col bg-surface text-foreground">
      <PortalTopNav title={certPortal(t).navTitle} homeHref={CERT_PORTAL.successHref} right={<Sk className="h-7 w-20 rounded-lg bg-white/20" />} />
      <main className="flex-1 w-full px-4 pt-5 pb-28 sm:px-0 sm:py-10">
        <div className="mx-auto w-full max-w-6xl sm:px-4">
          <h1 className="text-2xl font-bold text-foreground">{t('certportal.certs.title')}</h1>
          <p className="mt-2 max-w-3xl text-sm text-foreground-secondary">
            {t('certportal.certs.intro')}
          </p>
          <CertsLoading />
        </div>
      </main>
    </div>
  )
}
