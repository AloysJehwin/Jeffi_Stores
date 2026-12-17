import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { adminPartnersView } from '@controller/lib/partners/queries'
import { partnerTerms } from '@controller/lib/partners/config'
import PartnersClient from './PartnersClient'

export const dynamic = 'force-dynamic'

// Marketing > Partners: applications to review, approved partners with their commission, payouts.
export default async function Page() {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  // The partner tables come with the release's schema; until then the page is empty.
  const view = await adminPartnersView().catch(() => ({ applications: [], partners: [] }))
  return (
    <PageBody>
      <PageHeader title={t('partners.title')} description={t('partners.description')} />
      <PartnersClient initial={view} terms={partnerTerms()} />
    </PageBody>
  )
}
