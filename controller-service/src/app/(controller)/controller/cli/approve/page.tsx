import { Terminal } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { PageIcon } from '@/components/admin/kit/page-icon'
import ApproveClient from './ApproveClient'

export const dynamic = 'force-dynamic'

// scripts/team-env.mjs login opens this page. Any signed-in member; the code is typed here, never taken from the URL.
export default function ApproveTerminalPage() {
  return (
    <PageBody>
      <PageHeader
        title="Sign in a terminal"
        description="Enter the code your terminal is showing."
        media={
          <PageIcon>
            <Terminal className="h-5 w-5" />
          </PageIcon>
        }
      />
      <ApproveClient />
    </PageBody>
  )
}
