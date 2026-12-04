'use client'

import { Badge } from '@/components/admin/kit/core'
import type { RunExtras } from '@controller/lib/outreach/workflows/runs'

const TONE: Record<string, 'green' | 'amber' | 'red' | 'blue' | 'muted'> = { running: 'blue', waiting: 'amber', arrived: 'green', joining: 'amber', ended: 'muted', done: 'green', cancelled: 'muted' }
const STEP_TONE: Record<string, string> = { ok: 'bg-green-500', error: 'bg-red-500', waiting: 'bg-amber-500' }

/** A lane per parallel branch: where it forked, its exit, its state and the steps it took. Nothing when the run never forked. */
export default function BranchLanes({ branches, labelOf }: { branches: RunExtras['branches']; labelOf?: (id: string) => string }) {
  if (!branches.length) return null
  const label = (id: string | null) => (id ? labelOf?.(id) ?? id : '-')
  return (
    <ul className="space-y-1.5" aria-label="Parallel branches">
      {branches.map(b => (
        <li key={b.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border-default px-2.5 py-1.5 text-sm">
          <span className="min-w-0 text-foreground">
            {label(b.fork_node_id)} <span className="text-foreground-muted">· exit {b.exit}</span>
          </span>
          <Badge tone={TONE[b.status] ?? 'muted'}>{b.status}</Badge>
          {b.node_id && b.status !== 'done' && b.status !== 'cancelled' && <span className="text-xs text-foreground-muted">at {label(b.node_id)}</span>}
          <span className="ml-auto flex items-center gap-1" aria-label={`${b.steps.length} steps`}>
            {b.steps.slice(0, 40).map((s, i) => (
              <span key={i} title={`${label(s.node_id)}: ${s.status}`} className={`h-2.5 w-2.5 rounded-full ${STEP_TONE[s.status] ?? 'bg-foreground-muted'}`} />
            ))}
          </span>
        </li>
      ))}
    </ul>
  )
}
