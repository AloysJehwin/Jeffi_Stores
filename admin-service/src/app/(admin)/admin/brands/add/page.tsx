import { getTranslations } from 'next-intl/server'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import BrandForm from '@/components/admin/BrandForm'
import MobileEditBlock from '@/components/admin/MobileEditBlock'
import { FormPage, PageHeader } from '@/components/admin/kit'
import { createBrand } from './actions'

export default async function AddBrandPage() {
  const host = await getHost()
  const t = await getTranslations('admin.commerce')
  return (
    <MobileEditBlock>
      <FormPage
        header={<PageHeader back={{ href: ap('/admin/brands', host), label: t('brands.title') }} title={t('brands.addNew')} description={t('brands.add.description')} />}
      >
        <BrandForm action={createBrand} submitLabel={t('brandForm.actions.saveDraft')} />
      </FormPage>
    </MobileEditBlock>
  )
}
