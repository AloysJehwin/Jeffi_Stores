import { PageBody } from '@/components/admin/kit/layout'
import AnalyticsClient from './_components/AnalyticsClient'

export const dynamic = 'force-dynamic'

// The admin's own dashboards (and those shared with them), built from the metric catalog.
export default function AnalyticsPage() {
  return (
    <PageBody>
      <AnalyticsClient />
    </PageBody>
  )
}
