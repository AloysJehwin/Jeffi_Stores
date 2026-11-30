import { GroupLabel } from '@/components/admin/kit/stats'
import { PageHeader } from '@/components/admin/kit/layout'
import { PeriodBarLoading } from '../_components/skeletons'
import { DESCRIPTION, GROUPS, HEADER_ICON } from '../_components/overview/header'
import { QuickLinks } from '../_components/overview/QuickLinks'
import { CardLoading, KpisLoading } from '../_components/overview/skeletons'

// The Overview's shape with its real labels (PageBody's padding, the real header) while the first render streams in.
export default function Loading() {
  return (
    <div className="space-y-5 p-4 sm:p-6" role="status" aria-busy="true" aria-label="Loading Overview">
      <PageHeader title="Overview" media={HEADER_ICON} description={DESCRIPTION} />
      <QuickLinks />
      <PeriodBarLoading />
      <KpisLoading />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <CardLoading title="Platform revenue" chart className="xl:col-span-2" />
        <CardLoading title="Needs attention" rows={5} />
      </div>
      <GroupLabel {...GROUPS.money} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <CardLoading title="Stores" rows={6} />
        <CardLoading title="Revenue by stream" rows={6} />
        <CardLoading title="Wallet top-ups vs spend" chart />
      </div>
      <GroupLabel {...GROUPS.usage} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <CardLoading title="Messages sent" rows={5} />
        <CardLoading title="AI usage" rows={5} />
        <CardLoading title="Infrastructure" rows={5} />
      </div>
    </div>
  )
}
