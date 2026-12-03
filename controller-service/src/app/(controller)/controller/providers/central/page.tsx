import { Landmark } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import CentralProviders from '@controller/components/controller/CentralProviders'

export const dynamic = 'force-dynamic'

export default async function CentralProvidersRoute() {
  const session = await controllerPageArea('providers')
  return (
    <PageBody>
      <PageHeader
        title="Central providers"
        description="The platform's own Razorpay and Delhivery accounts. Jeffi Stores uses them like a store would; stores without their own account use them too. Their keys live in the platform's secrets."
        media={<Landmark className="h-5 w-5 text-accent-500" />}
      />
      <CentralProviders canWrite={hasControllerScope(session, 'providers:write')} />
    </PageBody>
  )
}
