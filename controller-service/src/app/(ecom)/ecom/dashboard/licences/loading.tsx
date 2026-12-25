import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, PillLoading, SkeletonRows } from '../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading
      eyebrow={t('licences.eyebrow')}
      title={t('licences.title')}
      description={t('licences.description')}
      actions={<PillLoading />}
    >
      <div className="space-y-6 max-md:space-y-4">
        <CardLoading title={t('licences.onFile')}>
          <SkeletonRows rows={3} cols={3} />
        </CardLoading>
        <CardLoading title={t('licences.sellingNew')} />
      </div>
    </ConsoleLoading>
  )
}
