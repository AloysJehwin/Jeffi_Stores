import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { PricingLoading } from './PricingLoading'

export default function Loading() {
  return (
    <PageLoading title="Pricing" description="Server pricing and margins, AI unit prices, the SMS & WhatsApp add-on fee and message prices.">
      <LoadingTabs tabs={['Server', 'AI', 'SMS & WhatsApp add-on', 'Message prices']} active={0} />
      <PricingLoading />
    </PageLoading>
  )
}
