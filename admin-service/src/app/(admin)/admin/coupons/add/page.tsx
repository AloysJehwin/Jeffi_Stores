import { getTranslations } from 'next-intl/server'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { FormPage, PageHeader } from '@/components/admin/kit'
import CouponForm from '../CouponForm'
import MobileEditBlock from '@/components/admin/MobileEditBlock'
import { createCoupon } from './actions'

export const dynamic = 'force-dynamic'

export default async function AddCouponPage() {
  const host = await getHost()
  const t = await getTranslations('admin.commerce')
  return (
    <MobileEditBlock>
      <FormPage
        header={
          <PageHeader
            back={{ href: ap('/admin/coupons', host), label: t('coupons.title') }}
            title={t('coupons.addPage.title')}
            description={t('coupons.addPage.description')}
          />
        }
      >
        <CouponForm action={createCoupon} submitLabel={t('coupons.form.saveAsDraft')} showUserSelector />
      </FormPage>
    </MobileEditBlock>
  )
}
