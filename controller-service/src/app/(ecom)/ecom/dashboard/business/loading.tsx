import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, FieldLoading, LinesLoading } from '../_components/Skeleton'

// i18n-keys: controller.ecom.business.fields.*
export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading
      eyebrow={t('business.eyebrow')}
      title={t('business.title')}
      description={t('business.description')}
    >
      <div className="space-y-6">
        <CardLoading title={t('business.checklist.title')}>
          <LinesLoading lines={3} />
        </CardLoading>
        <CardLoading title={t('business.items.profile')}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {(['legalName', 'tradeName', 'entityType', 'mobile'] as const).map(k => (
              <FieldLoading key={k} label={t(`business.fields.${k}`)} />
            ))}
            <FieldLoading label={t('business.fields.address')} className="sm:col-span-2" />
          </div>
        </CardLoading>
        <CardLoading title={t('business.items.pan')}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FieldLoading label={t('business.items.pan')} />
          </div>
        </CardLoading>
        <CardLoading title={t('business.items.gst')} />
        <CardLoading title={t('business.items.website')} />
        <CardLoading title={t('business.items.messaging_use')} />
      </div>
    </ConsoleLoading>
  )
}
