'use client'

import { useTranslations } from 'next-intl'
import { Badge } from '@/components/admin/kit/core'
import type { RunExtras } from '@controller/lib/outreach/workflows/runs'
import type { WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { portName } from '../workflows/graph-utils'
import { useRunText } from './run-text'

const TONE: Record<string, 'green' | 'amber' | 'red' | 'blue' | 'muted'> = { running: 'blue', waiting: 'amber', arrived: 'green', joining: 'amber', ended: 'muted', done: 'green', cancelled: 'muted' }
const STEP_TONE: Record<string, string> = { ok: 'bg-green-500', error: 'bg-red-500', waiting: 'bg-amber-500' }

/** A lane per parallel branch: where it forked, its exit, its state and the steps it took. Nothing when the run never forked. */
export default function BranchLanes({ branches, labelOf, nodeOf }: { branches: RunExtras['branches']; labelOf?: (id: string) => string; nodeOf?: (id: string | null) => WorkflowNode | undefined }) {
  const tr = useTranslations('controller.workflows.runs')
  const tw = useTranslations('controller.workflows')
  const rt = useRunText()
  if (!branches.length) return null
  const label = (id: string | null) => (id ? labelOf?.(id) ?? id : '-')
  return (
    <ul className="space-y-1.5" aria-label={tr('branches.aria')}>
      {branches.map(b => (
        <li key={b.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border-default px-2.5 py-1.5 text-sm">
          <span className="min-w-0 break-words text-foreground">
            {label(b.fork_node_id)} <span className="text-foreground-muted">{tr('branches.exit', { exit: portName(nodeOf?.(b.fork_node_id), b.exit, tw) })}</span>
          </span>
          <Badge tone={TONE[b.status] ?? 'muted'}>{rt.branchStatus(b.status)}</Badge>
          {b.node_id && b.status !== 'done' && b.status !== 'cancelled' && <span className="min-w-0 break-words text-xs text-foreground-muted">{tr('branches.at', { name: label(b.node_id) })}</span>}
          <span dir="ltr" className="ms-auto rtl:ms-0 rtl:me-auto flex flex-wrap items-center justify-end gap-1" aria-label={tr('branches.stepsAria', { count: b.steps.length })}>
            {b.steps.slice(0, 40).map((s, i) => (
              <span key={i} title={tr('branches.stepTitle', { name: label(s.node_id), status: rt.stepStatus(s.status) })} className={`h-2.5 w-2.5 rounded-full ${STEP_TONE[s.status] ?? 'bg-foreground-muted'}`} />
            ))}
          </span>
        </li>
      ))}
    </ul>
  )
}
