import Link from 'next/link'
import { AlertTriangle, Clock, CreditCard, type LucideIcon } from 'lucide-react'
import { getLocale, getTranslations } from 'next-intl/server'
import { TIME_ZONE, formatDate } from '@jeffi/i18n'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import ConsoleShell from './ConsoleShell'
import OwnerHelpChat from '@controller/components/ecom/OwnerHelpChat'
import CardHost from '@controller/components/controller/CardHost'
import { StoreRegionProvider } from '@controller/components/ecom/StoreRegion'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { hasService, listServiceApprovals } from '@/lib/tenant-registry'
import { computeSpecEnabled } from '@controller/lib/compute/catalog'
import { complianceAttention } from '@controller/lib/catalog/compliance-docs'
import { kybUnready } from '@controller/lib/ecom/service-states'
import { listLines } from '@controller/lib/billing/lines'
import { RISE, rise } from './_components/rise'
import { partnerForOwner } from '@controller/lib/partners/queries'

export const dynamic = 'force-dynamic'

const URGENT = 'org-rose text-[var(--org-burgundy-deep)]'

function Banner({ icon: Icon, tone, children }: { icon: LucideIcon; tone: string; children: React.ReactNode }) {
  return (
    <div className={`mb-6 max-md:mb-4 flex items-start gap-3 rounded-2xl px-5 max-md:px-4 py-3 text-sm ${tone} ${RISE}`} style={rise()}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  )
}

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { owner, tenants, tenant } = await loadOwnerContext()
  const t = await getTranslations('controller.ecom')
  const locale = await getLocale()
  const billingLines = listLines(tenant.id).catch(() => [])
  const isPartner = (await partnerForOwner(owner.id)) !== null
  // The menu, the pages' dates and the store's own amounts follow its region; a failed read leaves India's.
  const region = await readTenantRegion(tenant.id).catch(() => null)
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
  const licences = region?.isIndia !== false && hasService(tenant, 'store') ? await complianceAttention(tenant.id).catch(() => null) : null
  // Wallet-paid items still to move onto the subscription (/dashboard/billing/subscribe), and the earliest deadline.
  const legacy = (await billingLines).filter(l => l.status === 'legacy_wallet')
  const deadline = legacy.map(l => l.graceUntil).filter((d): d is string => !!d).sort()[0]
  // Jeffi bills on Indian time: the deadline reads as the billing page shows it.
  const deadlineDay = deadline ? formatDate(deadline, locale, { day: 'numeric', month: 'short', year: 'numeric' }, TIME_ZONE) : null
  // i18n-keys: controller.ecom.shared.serviceName.*
  const label = (s: string) => t(`shared.serviceName.${s === 'messaging' ? 'messaging' : 'documents'}`)
  const lite = (w: typeof tenant) => ({ slug: w.slug, display_name: w.display_name, status: w.status, service_types: w.service_types ?? ['store'] })
  return (
    <StoreRegionProvider country={region?.country} zone={region?.timeZone} currency={region?.currency}>
    <div>
      <ConsoleShell owner={{ email: owner.email, name: owner.name }} tenants={tenants.map(lite)} current={lite(tenant)} flags={[...(computeSpecEnabled() ? ['compute'] : []), ...(isPartner ? ['partner'] : [])]}>
        {review.length > 0 && (
          <Banner icon={review.some(r => r.status === 'rejected') ? AlertTriangle : Clock} tone={review.some(r => r.status === 'rejected') ? URGENT : 'org-gold-soft'}>
            {review.map(r => r.status === 'pending'
              ? <p key={r.service}><strong>{t('console.banners.underReview', { service: label(r.service) })}</strong> {verify(r.service) ? t('console.banners.approveAfterVerify') : t('console.banners.exploreMeanwhile', { time: t('shared.reviewTime') })}{verify(r.service)}</p>
              : <p key={r.service}><strong>{t('console.banners.notApproved', { service: label(r.service) })}</strong> {r.note ? `${r.note} — ` : ''}{verify(r.service) ? t('console.banners.completeThenRequest') : t('console.banners.replyOrWrite')}{verify(r.service)}</p>)}
          </Banner>
        )}
        {licences === 'action' && (
          <Banner icon={AlertTriangle} tone={URGENT}>
            <strong>{t('console.banners.licenceTitle')}</strong> {t('console.banners.licenceBody')}{' '}
            <Link href="/dashboard/licences" className="font-semibold underline underline-offset-2">
              {t('console.banners.licenceCta')}
            </Link>
          </Banner>
        )}
        {legacy.length > 0 && (
          <Banner icon={CreditCard} tone="org-gold-soft">
            <strong>{t('console.banners.chargesMoving')}</strong> —{' '}
            <Link href={`/dashboard/billing/subscribe?tenant=${encodeURIComponent(tenant.slug)}`} className="font-semibold underline underline-offset-2">
              {deadlineDay ? t('console.banners.setItUpBy', { date: deadlineDay }) : t('console.banners.setItUp')}
            </Link>
          </Banner>
        )}
        <CardHost app="portal">{children}</CardHost>
      </ConsoleShell>
      <OwnerHelpChat storeName={tenant.display_name} />
    </div>
    </StoreRegionProvider>
  )
}
