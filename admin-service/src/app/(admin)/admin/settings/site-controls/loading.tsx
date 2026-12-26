import { getTranslations } from 'next-intl/server'
import { LoadingForm, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { addressFormat, postcodeLabel } from '@/lib/shared/address-formats'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

const TABS = ['store', 'payments', 'orders', 'notifications', 'customers', 'storefront', 'languages']
const IDENTITY = ['identity.favicon', 'identity.name', 'identity.email', 'identity.phone', 'identity.web', 'identity.accent', 'identity.tagline', 'identity.hours']
const LEGAL = ['legalName', 'tradeName', 'gstin', 'address', 'city', 'pincode', 'state', 'stateCode', 'invoicePrefix', 'accountHolder', 'bankName', 'accountNumber', 'ifsc', 'branch']

export default async function Loading() {
  const t = await getTranslations('admin.core')
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  let legal: string[]
  if (region.isIndia) {
    // i18n-keys: admin.core.siteControls.legal.*
    legal = LEGAL.map(key => (key === 'gstin' ? 'GSTIN' : t(`siteControls.legal.${key}`)))
  } else {
    // As the page's legal card abroad: a tax ID, the register entry and the country's address fields.
    const ta = await getTranslations('account')
    const format = addressFormat(region.country)
    const place = format.fields.flatMap(field =>
      field === 'city'
        ? [t('siteControls.legal.city')]
        : field === 'postcode'
          ? // i18n-keys: account.addressFormat.postcode.*
            [ta(`addressFormat.postcode.${postcodeLabel(region.country)}`)]
          : field === 'region'
            ? // i18n-keys: account.addressFormat.region.*
              [ta(`addressFormat.region.${format.regionLabel}`)]
            : []
    )
    legal = [t('siteControls.legal.legalName'), t('siteControls.legal.tradeName'), t('siteControls.abroad.taxId'), t('siteControls.abroad.registration'), t('siteControls.legal.address'), ...place, t('siteControls.legal.invoicePrefix')]
  }
  return (
    <PageLoading
      title={t('siteControls.title')}
      description={t('siteControls.description')}
    >
      {/* i18n-keys: admin.core.siteControls.tabs.* */}
      <LoadingTabs tabs={TABS.map(id => t(`siteControls.tabs.${id}`))} />
      <LoadingForm
        footer={false}
        sections={[
          {
            title: t('siteControls.identity.title'),
            description: t('siteControls.identity.description'),
            // i18n-keys: admin.core.siteControls.identity.*
            fields: IDENTITY.map(key => t(`siteControls.${key}`)),
          },
          {
            title: t('siteControls.legal.title'),
            description: t('siteControls.legal.description'),
            fields: legal,
          },
        ]}
      />
    </PageLoading>
  )
}
