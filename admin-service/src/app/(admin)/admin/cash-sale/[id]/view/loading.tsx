import { LoadingSection, LoadingSplit, LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingFields } from '../../../products/_components/loading-parts'

export default function Loading() {
  return (
    <PageLoading back="Invoices" actions={1}>
      <LoadingSplit
        main={
          <LoadingSection title="Line Items">
            <LoadingTable bare rows={4} columns={['Item', 'GST%', 'Qty', 'Unit Price', 'Taxable', 'Tax', 'Total']} numeric={['GST%', 'Qty', 'Unit Price', 'Taxable', 'Tax', 'Total']} />
          </LoadingSection>
        }
        aside={
          <>
            <LoadingSection title="Sale Details">
              <LoadingFields cols={1} labels={['Invoice #', 'Sale #', 'Date', 'Payment']} />
            </LoadingSection>
            <LoadingSection title="Customer">
              <LoadingFields cols={1} labels={['Name']} />
            </LoadingSection>
          </>
        }
      />
    </PageLoading>
  )
}
