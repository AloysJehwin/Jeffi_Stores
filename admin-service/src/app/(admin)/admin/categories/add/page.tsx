import { getTranslations } from 'next-intl/server'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { getAllCategories } from '@/lib/queries'
import CategoryForm from '@/components/admin/CategoryForm'
import { FormPage, PageHeader } from '@/components/admin/kit'
import MobileEditBlock from '@/components/admin/MobileEditBlock'
import { createCategory } from './actions'

export default async function AddCategoryPage() {
  const host = await getHost()
  const categories = await getAllCategories()
  const t = await getTranslations('admin.commerce')

  return (
    <MobileEditBlock>
    <FormPage header={<PageHeader back={{ href: ap('/admin/categories', host), label: t('categories.title') }} title={t('categories.addNew')} description={t('categories.add.description')} />}>
      <CategoryForm categories={categories || []} action={createCategory} submitLabel={t('categoryForm.actions.saveDraft')} />
    </FormPage>
    </MobileEditBlock>
  )
}
