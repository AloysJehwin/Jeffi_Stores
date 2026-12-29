import { useTranslations } from 'next-intl'
import { FileText, Layers, Palette } from 'lucide-react'
import { CardLoading, ConsoleLoading, SandTableLoading, SegmentedLoading, Sk } from '../_components/Skeleton'
import { DOCUMENT_COLUMNS } from './columns'

// i18n-keys: controller.ecom.documents.columns.*
export default function Loading() {
  const t = useTranslations('controller.ecom')
  return (
    <ConsoleLoading
      eyebrow={t('documents.eyebrow')}
      title={t('documents.title')}
      description={t('documents.description')}
      actions={<SegmentedLoading labels={[t('documents.tabs.documents'), t('documents.tabs.designs'), t('documents.tabs.bulk')]} icons={[FileText, Palette, Layers]} />}
    >
      <div className="space-y-6 max-md:space-y-4">
        <Sk className="h-80 w-full rounded-2xl max-md:rounded-xl" />
        <CardLoading>
          <SandTableLoading columns={DOCUMENT_COLUMNS.map(c => (c ? t(`documents.columns.${c}`) : ''))} edge="-m-6 max-md:-m-4" minWidth="min-w-[760px]" />
        </CardLoading>
      </div>
    </ConsoleLoading>
  )
}
