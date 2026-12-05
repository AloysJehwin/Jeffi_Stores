import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import { formatDate } from '@jeffi/i18n'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import ConsoleShell from './ConsoleShell'
import OwnerHelpChat from '@controller/components/ecom/OwnerHelpChat'
import { hasService, listServiceApprovals } from '@/lib/tenant-registry'
import { computeSpecEnabled } from '@controller/lib/compute/catalog'
import { complianceAttention } from '@controller/lib/catalog/compliance-docs'
import { kybUnready } from '@controller/lib/ecom/service-states'
import { listLines } from '@controller/lib/billing/lines'

export const dynamic = 'force-dynamic'

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { owner, tenants, tenant } = await loadOwnerContext()
  const t = await getTranslations('controller.ecom')
  const locale = await getLocale()
  const billingLines = listLines(tenant.id).catch(() => [])
  const review = (await listServiceApprovals(tenant.id).catch(() => [])).filter(a => a.status !== 'approved')
  // Jeffi can't approve a service until its business verification is complete.
  const unverified = await kybUnready(tenant, owner.id, review.map(r => r.service))
  const verify = (s: (typeof unverified)[number]) =>
    unverified.includes(s) && (
      <>
        {' '}
        <Link href={`/dashboard/business?for=${s}`} className="font-semibold underline underline-offset-2">
          {t('console.banners.verifyBusiness')}
        </Link>
      </>
    )
  // A rejected or expired licence puts the store's compliance in need of action (dashboard/licences).
  const licences = hasService(tenant, 'store') ? await complianceAttention(tenant.id).catch(() => null) : null
  // Wallet-paid items still to move onto the subscription (/dashboard/billing/subscribe), and the earliest deadline.
  const legacy = (await billingLines).filter(l => l.status === 'legacy_wallet')
  const deadline = legacy.map(l => l.graceUntil).filter((d): d is string => !!d).sort()[0]
  // i18n-keys: controller.ecom.shared.serviceName.*
  const label = (s: string) => t(`shared.serviceName.${s === 'messaging' ? 'messaging' : 'documents'}`)
  const lite = (w: typeof tenant) => ({ slug: w.slug, display_name: w.display_name, status: w.status, service_types: w.service_types ?? ['store'] })
  return (
    <div>
      <ConsoleShell owner={{ email: owner.email, name: owner.name }} tenants={tenants.map(lite)} current={lite(tenant)} flags={computeSpecEnabled() ? ['compute'] : []}>
        {review.length > 0 && (
          <div className={`mb-6 rounded-2xl px-5 py-3 text-sm ${review.some(r => r.status === 'rejected') ? 'bg-[#f6d5cc]/60 text-[#8a2e1f]' : 'org-peach'}`}>
            {review.map(r => r.status === 'pending'
              ? <p key={r.service}><strong>{t('console.banners.underReview', { service: label(r.service) })}</strong> {verify(r.service) ? t('console.banners.approveAfterVerify') : t('console.banners.exploreMeanwhile', { time: t('shared.reviewTime') })}{verify(r.service)}</p>
              : <p key={r.service}><strong>{t('console.banners.notApproved', { service: label(r.service) })}</strong> {r.note ? `${r.note} — ` : ''}{verify(r.service) ? t('console.banners.completeThenRequest') : t('console.banners.replyOrWrite')}{verify(r.service)}</p>)}
          </div>
        )}
        {licences === 'action' && (
          <div className="mb-6 rounded-2xl px-5 py-3 text-sm bg-[#f6d5cc]/60 text-[#8a2e1f]">
            <strong>{t('console.banners.licenceTitle')}</strong> {t('console.banners.licenceBody')}{' '}
            <Link href="/dashboard/licences" className="font-semibold underline underline-offset-2">
              {t('console.banners.licenceCta')}
            </Link>
          </div>
        )}
        {legacy.length > 0 && (
          <div className="mb-6 rounded-2xl px-5 py-3 text-sm org-peach">
            <strong>{t('console.banners.chargesMoving')}</strong> —{' '}
            <Link href={`/dashboard/billing/subscribe?tenant=${encodeURIComponent(tenant.slug)}`} className="font-semibold underline underline-offset-2">
              {deadline
                ? t('console.banners.setItUpBy', { date: formatDate(deadline, locale, { day: 'numeric', month: 'short', year: 'numeric' }) })
                : t('console.banners.setItUp')}
            </Link>
          </div>
        )}
        {children}
      </ConsoleShell>
      <OwnerHelpChat storeName={tenant.display_name} />
    </div>
  )
}
