import { useTranslations } from 'next-intl'
import { BillingOverviewLoading, EcomListLoading } from '../_components/skeletons'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <EcomListLoading title={t('nav.billing')} description={t('billing.description')} listLabel={t('billing.allStores')} extraTabs={[t('profitability.tab')]}>
      <BillingOverviewLoading />
    </EcomListLoading>
  )
}
