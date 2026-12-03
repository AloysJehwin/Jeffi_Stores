import { Sparkles } from 'lucide-react'
import { PageHeader } from '@/components/admin/kit/layout'
import { Sk } from '@/components/admin/kit/skeleton'
import { ToolCardsSkeleton } from '../_components/AgentLoadingParts'

export default function Loading() {
  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto" role="status" aria-busy="true" aria-label="Loading Proposed Tools">
      <div className="mb-4">
        <PageHeader
          title="Proposed Tools"
          media={<Sparkles className="w-5 h-5 shrink-0 text-accent-500" />}
          actions={
            <>
              <Sk className="h-control-sm w-32 rounded-lg" />
              <Sk className="h-control w-8 rounded-lg" />
            </>
          }
        />
      </div>
      <p className="text-xs text-foreground-muted mb-4">
        New admin-agent capabilities proposed by the LLM. <strong>Approving here makes them callable</strong> by the
        admin agent — every individual invocation will still go through the normal action approval queue.
      </p>
      <ToolCardsSkeleton />
    </div>
  )
}
