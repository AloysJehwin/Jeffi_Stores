import { useTranslations } from 'next-intl'
import { LoadingForm } from '@/components/admin/kit/skeleton'

/** CategoryForm's sections while the add / edit page loads. */
export function CategoryFormLoading() {
  const t = useTranslations('admin.commerce')
  return (
    <LoadingForm
      sections={[
        {
          title: t('categoryForm.sections.category.title'),
          description: t('categoryForm.sections.category.description'),
          fields: [t('categoryForm.fields.name'), t('categoryForm.fields.icon'), t('categoryForm.fields.image'), t('categoryForm.fields.parent'), t('categoryForm.fields.displayOrder'), t('categoryForm.fields.skuPrefix'), t('categoryForm.fields.googleCategory'), t('categoryForm.fields.description')],
        },
        {
          title: t('categoryForm.sections.returns.title'),
          description: t('categoryForm.sections.returns.description'),
          fields: [t('categoryForm.fields.returnDays'), t('categoryForm.fields.replacementDays')],
        },
      ]}
    />
  )
}
