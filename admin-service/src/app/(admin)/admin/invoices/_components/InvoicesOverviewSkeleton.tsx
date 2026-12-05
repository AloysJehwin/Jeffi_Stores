import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'

/** The Invoices overview body while its data loads. */
export default function InvoicesOverviewSkeleton() {
  const t = useTranslations('admin.commerce')
  return (
    <>
      <LoadingKpis
        labels={[
          t('invoices.overview.kpi.invoicedValue'),
          t('invoices.noun'),
          t('invoices.overview.kpi.gstCollected'),
          t('invoices.overview.kpi.averageInvoice'),
          t('invoices.overview.kpi.paid'),
          t('invoices.overview.kpi.unpaid'),
          t('invoices.overview.kpi.outstanding'),
          t('invoices.overview.kpi.eInvoiceCoverage'),
          t('invoices.overview.kpi.refunded'),
          t('invoices.overview.kpi.voided'),
        ]}
      />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <LoadingSection title={t('invoices.overview.needsAttention')} lines={3} />
        <LoadingSection title={t('invoices.overview.unpaidByAge')} lines={4} />
      </div>
      <LoadingChart title={t('invoices.overview.overTime')} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <LoadingSection title={t('invoices.overview.paidVsUnpaid')} lines={3} />
        <LoadingSection title={t('invoices.overview.byChannel')} lines={3} />
        <LoadingSection title={t('invoices.overview.byGstRate')}>
          <LoadingTable bare rows={4} columns={[t('invoices.overview.rate'), t('invoices.modal.taxable'), 'GST']} numeric={[t('invoices.modal.taxable'), 'GST']} />
        </LoadingSection>
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <LoadingSection title={t('invoices.overview.oldestUnpaid')}>
          <LoadingTable bare rows={5} columns={[t('invoices.overview.invoice'), t('invoices.cols.customer'), t('invoices.overview.age'), t('invoices.cols.amount')]} numeric={[t('invoices.overview.age'), t('invoices.cols.amount')]} />
        </LoadingSection>
        <LoadingSection title={t('invoices.overview.topCustomers')}>
          <LoadingTable bare rows={5} columns={[t('invoices.cols.customer'), t('invoices.noun'), t('invoices.overview.value'), t('invoices.overview.kpi.unpaid')]} numeric={[t('invoices.noun'), t('invoices.overview.value'), t('invoices.overview.kpi.unpaid')]} />
        </LoadingSection>
      </div>
    </>
  )
}
