import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'
import { LoadingFields } from '../../products/_components/loading-parts'

export function GstKpisSkeleton() {
  const t = useTranslations('admin.commerce')
  return <LoadingKpis labels={[t('gst.kpi.invoices'), t('gst.kpi.taxableValue'), 'CGST', 'SGST', 'IGST', t('gst.kpi.totalTax')]} />
}

/** A GST tab's cards while the reports load. */
export function GstTabSkeleton({ tab }: { tab: 'gstr1' | 'gstr3b' | 'irn' | 'itc' }) {
  const t = useTranslations('admin.commerce')
  const tax = [t('gst.col.taxable'), 'CGST', 'SGST', 'IGST']
  const total = t('gst.col.total')
  const totalTax = t('gst.col.totalTax')
  const date = t('gst.col.date')
  const invoiceNo = t('gst.col.invoiceNo')
  const customer = t('gst.col.customer')
  const taxable = t('gst.col.taxable')
  const supplier = t('gst.col.supplier')
  if (tab === 'gstr3b')
    return (
      <div className="space-y-4">
        <LoadingSection title={t('gst.gstr3bSummary')}>
          <LoadingFields labels={[t('gst.entity'), 'GSTIN']} />
        </LoadingSection>
        <LoadingSection title={t('gst.outwardSupplies')}>
          <LoadingKpis labels={[t('gst.kpi.taxableValue'), t('gst.kpi.integratedTax'), t('gst.kpi.centralTax'), t('gst.kpi.stateTax')]} />
        </LoadingSection>
        <LoadingSection title={t('gst.byRate')}>
          <LoadingTable bare rows={4} columns={[t('gst.col.gstRate'), t('gst.col.supplyType'), ...tax, totalTax]} numeric={[...tax, totalTax]} />
        </LoadingSection>
        <LoadingSection title={t('gst.paymentOfTax')}>
          <LoadingKpis labels={[t('gst.kpi.igstPayable'), t('gst.kpi.cgstPayable'), t('gst.kpi.sgstPayable'), t('gst.kpi.totalPayable')]} />
        </LoadingSection>
      </div>
    )
  if (tab === 'irn')
    return (
      <LoadingSection title={t('gst.irnStatusTitle')}>
        <LoadingTable
          bare
          columns={[invoiceNo, date, customer, t('gst.col.type'), t('gst.col.amount'), 'IRN', t('gst.col.ackNo'), t('gst.col.ackDate'), t('gst.col.status')]}
          numeric={[t('gst.col.amount')]}
        />
      </LoadingSection>
    )
  if (tab === 'itc')
    return (
      <div className="space-y-4">
        <LoadingSection title={t('gst.itcLedger')}>
          <LoadingKpis labels={[t('gst.kpi.poLineItems'), t('gst.kpi.totalTaxablePurchases'), t('gst.kpi.totalItc'), t('gst.kpi.noGstin')]} />
        </LoadingSection>
        <LoadingSection title={t('gst.bySupplier')}>
          <LoadingTable bare rows={4} columns={[supplier, 'GSTIN', t('gst.col.pos'), taxable, t('gst.col.itcTax')]} numeric={[t('gst.col.pos'), taxable, t('gst.col.itcTax')]} />
        </LoadingSection>
        <LoadingSection title={t('gst.lineDetail')}>
          <LoadingTable
            bare
            rows={5}
            columns={[t('gst.col.poNo'), t('gst.col.receivedOn'), supplier, t('gst.col.product'), t('gst.col.qty'), t('gst.col.unitCost'), t('gst.col.gstPct'), taxable, 'ITC']}
            numeric={[t('gst.col.qty'), t('gst.col.unitCost'), t('gst.col.gstPct'), taxable, 'ITC']}
          />
        </LoadingSection>
      </div>
    )
  return (
    <div className="space-y-4">
      <LoadingSection title={t('gst.b2bInvoicesTitle')}>
        <LoadingTable bare rows={5} columns={[invoiceNo, date, customer, 'GSTIN', ...tax, total]} numeric={[...tax, total]} />
      </LoadingSection>
      <LoadingSection title={t('gst.b2cInvoicesTitle')}>
        <LoadingTable bare rows={5} columns={[invoiceNo, date, customer, ...tax, total]} numeric={[...tax, total]} />
      </LoadingSection>
      <LoadingSection title={t('gst.hsnSummary')}>
        <LoadingTable bare rows={4} columns={[t('gst.col.hsnCode'), t('gst.col.gstRate'), ...tax, totalTax]} numeric={[t('gst.col.gstRate'), ...tax, totalTax]} />
      </LoadingSection>
    </div>
  )
}
