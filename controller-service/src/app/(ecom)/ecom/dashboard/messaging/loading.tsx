import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, SandTableLoading, SegmentedLoading } from '../_components/Skeleton'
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
      <CardLoading>
        <SandTableLoading columns={MESSAGE_COLUMNS.map(c => t(`messaging.columns.${c}`))} rows={6} edge="-m-6" minWidth="min-w-[720px]" />
      </CardLoading>
    </ConsoleLoading>
  )
}
