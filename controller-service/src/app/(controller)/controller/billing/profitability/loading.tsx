import { PageHeader } from '@/components/admin/kit/layout'
import { LoadingTabs } from '@/components/admin/kit/skeleton'
import { DESCRIPTION } from '../_components/profitability/groups'
import { ProfitabilityLoading, StorePickerLoading } from '../_components/profitability/skeletons'

export default function Loading() {
  return (
    <div className="p-4 sm:p-6 space-y-5" role="status" aria-busy="true" aria-label="Loading Profitability">
      <PageHeader title="Billing" description={DESCRIPTION} />
      <div className="relative">
        <LoadingTabs tabs={['Overview', 'All stores', 'Profitability']} active={2} />
        <div className="absolute bottom-1 right-0">
          <StorePickerLoading />
        </div>
      </div>
      <ProfitabilityLoading />
    </div>
  )
}
