import { ChevronLeft } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { NewCampaignLoading } from '../[kind]/CampaignLoading'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <div className="space-y-5 max-md:space-y-4 p-4 sm:p-6" role="status" aria-label={t('campaigns.new.loading')}>
      <span className="inline-flex items-center gap-1 text-xs text-foreground-muted">
        <ChevronLeft className="h-3.5 w-3.5" />
        {t('campaigns.page.title')}
      </span>
      <NewCampaignLoading />
    </div>
  )
}
