import { UserRound } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import ProfileClient from './ProfileClient'

export const dynamic = 'force-dynamic'

export default function ControllerProfilePage() {
  return (
    <PageBody>
      <PageHeader
        title="My profile"
        description="Your controller sign-in methods and sessions. Separate from the store admin."
        media={
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-surface-secondary text-accent-500">
            <UserRound className="h-5 w-5" />
          </span>
        }
      />
      <ProfileClient />
    </PageBody>
  )
}
