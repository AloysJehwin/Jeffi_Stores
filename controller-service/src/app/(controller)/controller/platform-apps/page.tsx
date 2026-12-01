import { ShieldCheck } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { PlatformApps } from '@/components/admin/setup/guide-parts'

export const dynamic = 'force-dynamic'

export default async function PlatformAppsPage() {
  await controllerPageArea('providers')
  return (
    <PageBody>
      <PageHeader
        title="Platform apps"
        description="The approvals only the platform does (Google, Meta, Amazon and other app reviews) and where each stands."
        media={<ShieldCheck className="h-5 w-5 text-accent-500" />}
      />
      <PlatformApps />
    </PageBody>
  )
}
