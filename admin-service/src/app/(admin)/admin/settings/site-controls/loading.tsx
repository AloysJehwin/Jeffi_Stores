import { useTranslations } from 'next-intl'
import { LoadingForm, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'

const TABS = ['store', 'payments', 'orders', 'notifications', 'customers', 'storefront', 'signIn', 'dailyEmail', 'ai']
const IDENTITY = ['identity.favicon', 'identity.name', 'identity.email', 'identity.phone', 'identity.web', 'identity.accent', 'identity.tagline', 'identity.hours']
const LEGAL = ['legalName', 'tradeName', 'gstin', 'address', 'city', 'pincode', 'state', 'stateCode', 'invoicePrefix', 'accountHolder', 'bankName', 'accountNumber', 'ifsc', 'branch']

export default function Loading() {
  const t = useTranslations('admin.core')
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
            // i18n-keys: admin.core.siteControls.legal.*
            fields: LEGAL.map(key => (key === 'gstin' ? 'GSTIN' : t(`siteControls.legal.${key}`))),
          },
        ]}
      />
    </PageLoading>
  )
}
