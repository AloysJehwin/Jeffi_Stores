import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, SandTableLoading, SegmentedLoading, Sk } from '../_components/Skeleton'
import { MESSAGE_COLUMNS } from './columns'

// i18n-keys: controller.ecom.messaging.columns.*
export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading
      eyebrow={t('messaging.eyebrow')}
      title={t('messaging.title')}
      description={t('messaging.description')}
      actions={<SegmentedLoading labels={[t('messaging.tabs.log'), t('messaging.tabs.templates'), t('messaging.tabs.bulk')]} />}
    >
      <div className="space-y-6 max-md:space-y-4">
        <Sk className="h-80 w-full rounded-2xl max-md:rounded-xl" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => <Sk key={i} className="h-24 w-full rounded-2xl max-md:rounded-xl" />)}
        </div>
        <CardLoading>
          <SandTableLoading columns={MESSAGE_COLUMNS.map(c => t(`messaging.columns.${c}`))} rows={6} edge="-m-6 max-md:-m-4" minWidth="min-w-[720px]" />
        </CardLoading>
      </div>
    </ConsoleLoading>
  )
}
