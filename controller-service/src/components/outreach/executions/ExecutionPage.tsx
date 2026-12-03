'use client'

import { useRouter } from 'next/navigation'
import ExecutionDetail from './ExecutionDetail'

/** The execution's own page: the detail with Close going back to the list. */
export default function ExecutionPage({ executionId }: { executionId: string }) {
  const router = useRouter()
  return <ExecutionDetail executionId={executionId} onClose={() => router.push('/workflows?tab=executions')} />
}
