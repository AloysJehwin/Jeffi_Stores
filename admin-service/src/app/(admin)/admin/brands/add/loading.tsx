import { useTranslations } from 'next-intl'
import { LoadingForm, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading back={t('brands.title')} title={t('brands.addNew')} description={t('brands.add.description')}>
      <LoadingForm
        sections={[
          { title: t('brandForm.sections.brand.title'), description: t('brandForm.sections.brand.description'), fields: [t('brandForm.fields.name'), t('brandForm.fields.slug'), t('brandForm.fields.website'), t('brandForm.fields.logo'), t('brandForm.fields.description')] },
          { title: t('brandForm.sections.returns.title'), description: t('brandForm.sections.returns.description'), fields: [t('brandForm.fields.returnDays'), t('brandForm.fields.replacementDays')] },
        ]}
      />
    </PageLoading>
  )
}
