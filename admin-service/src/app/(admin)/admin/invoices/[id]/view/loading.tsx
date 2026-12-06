import { useTranslations } from 'next-intl'
import { LoadingSection, LoadingSplit, LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingFields } from '../../../products/_components/loading-parts'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  const numeric = ['GST%', t('invoices.detail.cols.qty'), t('invoices.detail.cols.unitPrice'), t('invoices.modal.taxable'), t('invoices.detail.cols.tax'), t('invoices.list.total')]
  return (
    <PageLoading back={t('invoices.noun')} actions={3}>
      <LoadingSplit
        main={
          <>
            <LoadingSection title={t('invoices.detail.lineItems')}>
              <LoadingTable bare rows={4} columns={[t('invoices.detail.cols.item'), 'HSN', ...numeric]} numeric={numeric} />
            </LoadingSection>
            <LoadingSection title={t('invoices.detail.changeLog')} lines={3} />
          </>
        }
        aside={
          <>
            <LoadingSection title={t('invoices.detail.invoiceDetails')}>
              <LoadingFields cols={1} labels={[t('invoices.detail.invoiceHash'), t('invoices.detail.orderHash'), t('invoices.cols.date'), t('invoices.cols.source'), 'IRN']} />
            </LoadingSection>
            <LoadingSection title={t('invoices.cols.customer')}>
              <LoadingFields cols={1} labels={[t('invoices.form.name'), t('invoices.cols.phone'), t('invoices.detail.email'), t('invoices.detail.address')]} />
            </LoadingSection>
          </>
        }
      />
    </PageLoading>
  )
}
