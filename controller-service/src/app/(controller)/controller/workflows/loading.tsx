import { LoadingTable, LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  return (
    <PageLoading title="Workflows" description="Workflows of nodes and agents, run by executions on lists and inputs. Build a workflow, start an execution, and watch every run.">
      <LoadingTabs tabs={['Workflows', 'Executions', 'Runs', 'Lists', 'Agents', 'Contacts', 'Suppressions', 'Settings']} />
      <LoadingTable columns={['Workflow', 'Trigger', 'Status', 'Open', 'Done', 'Failed']} title="Workflows" />
    </PageLoading>
  )
}
