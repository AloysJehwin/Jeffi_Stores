import { ShieldCheck } from 'lucide-react'
import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { PlatformApps } from '@/components/admin/setup/guide-parts'
import { PageIcon } from '@/components/admin/kit/page-icon'

export const dynamic = 'force-dynamic'

export default async function PlatformAppsPage() {
  await controllerPageArea('providers')
  const t = await getTranslations('controller.console')
  return (
    <PageBody>
      <PageHeader
        title={t('nav.platformApps')}
        description={t('platformApps.description')}
        media={<PageIcon><ShieldCheck className="h-5 w-5" /></PageIcon>}
      />
      <PlatformApps />
    </PageBody>
  )
}
