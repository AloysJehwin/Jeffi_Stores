'use client'

import { useState } from 'react'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import type { WorkflowStepRow } from '@controller/lib/outreach/workflows/types'
import JsonView from '../workflows/ndv/JsonView'

/** Per-step input and output, read-only, in the data panel's JSON view. Phone-like values come masked from the run already. */
export default function StepData({ steps, labelOf }: { steps: WorkflowStepRow[]; labelOf?: (id: string) => string }) {
  const [id, setId] = useState<string | null>(null)
  const [side, setSide] = useState<'input' | 'output'>('output')
  if (!steps.length) return null
  const step = steps.find(s => s.id === id) ?? steps[steps.length - 1]
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Step" className="h-control rounded-lg border border-border-default bg-surface px-2 text-sm text-foreground" value={step.id} onChange={e => setId(e.target.value)}>
          {steps.map((s, i) => (
            <option key={s.id} value={s.id}>{`${i + 1}. ${labelOf?.(s.node_id) ?? s.node_id}${s.attempt > 1 ? ` (attempt ${s.attempt})` : ''}`}</option>
          ))}
        </select>
        <SegmentedControl ariaLabel="Data side" value={side} onChange={setSide} options={[{ value: 'input', label: 'Input' }, { value: 'output', label: 'Output' }]} />
      </div>
      {step.error && <p className="text-xs text-red-600 dark:text-red-400">{step.error}</p>}
      <div className="max-h-72 overflow-auto rounded-lg border border-border-default p-2">
        {step[side] == null ? <p className="text-xs text-foreground-muted">No {side}.</p> : <JsonView value={step[side]} root={side} />}
      </div>
    </div>
  )
}
