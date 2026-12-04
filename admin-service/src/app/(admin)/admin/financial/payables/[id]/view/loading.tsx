import { LoadingKpis, LoadingSection, LoadingSplit, LoadingTable, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingFields } from '../../../../products/_components/loading-parts'

export default function Loading() {
  return (
    <PageLoading back="Financial">
      <LoadingKpis labels={['Total', 'Paid', 'Remaining']} />
      <LoadingSplit
        main={
          <LoadingSection title="Payment History">
            <LoadingTable bare rows={4} columns={['Date', 'Method', 'Amount', 'Reference / UTR', 'Payout ID', 'Status']} numeric={['Amount']} />
          </LoadingSection>
        }
        aside={
          <>
            <LoadingSection title="Bill Details">
              <LoadingFields cols={1} labels={['Supplier', 'GSTIN', 'Bill Date', 'Due Date']} />
            </LoadingSection>
            <LoadingSection title="Amounts">
              <LoadingFields cols={1} labels={['Base Amount', 'Tax', 'Total', 'Paid']} />
            </LoadingSection>
          </>
        }
      />
    </PageLoading>
  )
}
