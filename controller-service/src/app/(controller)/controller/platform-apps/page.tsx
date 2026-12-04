import { ShieldCheck } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { PlatformApps } from '@/components/admin/setup/guide-parts'
import { PageIcon } from '@/components/admin/kit/page-icon'

export const dynamic = 'force-dynamic'

export default async function PlatformAppsPage() {
  await controllerPageArea('providers')
  return (
    <PageBody>
      <PageHeader
        title="Platform apps"
        description="Reviews of the platform's own apps (Google, Meta, Amazon and others) that every store signs in through unless it brings its own app, and where each stands."
        media={<PageIcon><ShieldCheck className="h-5 w-5" /></PageIcon>}
      />
      <PlatformApps />
    </PageBody>
  )
}
