import Link from 'next/link'
import { ShieldOff } from 'lucide-react'
import { PageBody } from '@/components/admin/kit/layout'
import { EmptyState } from '@/components/admin/kit/states'

export const dynamic = 'force-dynamic'

export default function NoAccessPage() {
  return (
    <PageBody>
      <EmptyState
        icon={<ShieldOff className="h-5 w-5" />}
        title="Not part of your role"
        body="Your controller role doesn't include this page. Ask an administrator if you need it."
        actionNode={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Link href="/" className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600">Go to overview</Link>
            <Link href="/profile" className="control-md border border-border-default bg-surface font-medium text-foreground hover:bg-surface-secondary">My profile</Link>
          </div>
        }
      />
    </PageBody>
  )
}
