import { useTranslations } from 'next-intl'
import { BackLoading, CampaignEditLoading } from '../CampaignLoading'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <div className="space-y-5 max-md:space-y-4 p-4 sm:p-6" role="status" aria-label={t('campaigns.view.loading')}>
      <BackLoading />
      <CampaignEditLoading />
    </div>
  )
}
