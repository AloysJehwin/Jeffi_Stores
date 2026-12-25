import { Radar } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PageIcon } from '@/components/admin/kit/page-icon'
import { LoadingSection, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <PageLoading back={t('support.title')} actions={3} media={<PageIcon><Radar className="h-5 w-5" /></PageIcon>}>
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 xl:grid-cols-2">
        {(['health', 'provisioning', 'planBilling', 'wallet', 'kyc', 'numbers'] as const).map(id => (
          <LoadingSection key={id} title={t(`support.tenant360.sections.${id}`)} lines={id === 'provisioning' ? 6 : 4} />
        ))}
      </div>
    </PageLoading>
  )
}
