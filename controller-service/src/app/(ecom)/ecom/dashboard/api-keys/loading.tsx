import { useTranslations } from 'next-intl'
import { CardLoading, ConsoleLoading, FieldLoading, SandTableLoading, Sk } from '../_components/Skeleton'

export default function Loading() {
  const t = useTranslations('controller.ecom')
  const columns = [t('apiKeys.columns.name'), t('apiKeys.columns.key'), t('apiKeys.columns.scopes'), t('apiKeys.columns.usage'), t('apiKeys.columns.lastUsed'), '']
  return (
    <ConsoleLoading eyebrow={t('apiKeys.eyebrow')} title={t('apiKeys.title')} description={t('apiKeys.description')}>
      <div className="space-y-6">
        <CardLoading title={t('apiKeys.createTitle')}>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 items-end">
            <FieldLoading label={t('apiKeys.name')} />
            <Sk className="h-10 w-28 rounded-full" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {Array.from({ length: 5 }).map((_, i) => <Sk key={i} className="h-8 w-28 rounded-full" />)}
          </div>
        </CardLoading>
        <CardLoading title={t('apiKeys.keys')}>
          <SandTableLoading columns={columns} rows={3} />
        </CardLoading>
      </div>
    </ConsoleLoading>
  )
}
