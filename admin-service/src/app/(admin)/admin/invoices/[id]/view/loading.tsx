import { LoadingSection, LoadingSplit, LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingFields } from '../../../products/_components/loading-parts'

export default function Loading() {
  return (
    <PageLoading back="Invoices" actions={3}>
      <LoadingSplit
        main={
          <>
            <LoadingSection title="Line items">
              <LoadingTable bare rows={4} columns={['Item', 'HSN', 'GST%', 'Qty', 'Unit price', 'Taxable', 'Tax', 'Total']} numeric={['GST%', 'Qty', 'Unit price', 'Taxable', 'Tax', 'Total']} />
            </LoadingSection>
            <LoadingSection title="Change log" lines={3} />
          </>
        }
        aside={
          <>
            <LoadingSection title="Invoice details">
              <LoadingFields cols={1} labels={['Invoice #', 'Order #', 'Date', 'Source', 'IRN']} />
            </LoadingSection>
            <LoadingSection title="Customer">
              <LoadingFields cols={1} labels={['Name', 'Phone', 'Email', 'Address']} />
            </LoadingSection>
          </>
        }
      />
    </PageLoading>
  )
}
