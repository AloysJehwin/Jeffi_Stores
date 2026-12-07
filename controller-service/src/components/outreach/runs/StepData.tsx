'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import type { WorkflowStepRow } from '@controller/lib/outreach/workflows/types'
import JsonView from '../workflows/ndv/JsonView'

/** Per-step input and output, read-only, in the data panel's JSON view. Phone-like values come masked from the run already. */
export default function StepData({ steps, labelOf }: { steps: WorkflowStepRow[]; labelOf?: (id: string) => string }) {
  const tr = useTranslations('controller.workflows.runs')
  const [id, setId] = useState<string | null>(null)
  const [side, setSide] = useState<'input' | 'output'>('output')
  if (!steps.length) return null
  const step = steps.find(s => s.id === id) ?? steps[steps.length - 1]
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <AdminSelect ariaLabel={tr('stepData.stepAria')} className="w-72 max-w-full" value={step.id} onChange={setId} options={steps.map((s, i) => {
          const values = { number: i + 1, name: labelOf?.(s.node_id) ?? s.node_id }
          return { value: s.id, label: s.attempt > 1 ? tr('stepData.optionAttempt', { ...values, attempt: s.attempt }) : tr('stepData.option', values) }
        })} />
        <SegmentedControl ariaLabel={tr('stepData.sideAria')} value={side} onChange={setSide} options={[{ value: 'input', label: tr('input') }, { value: 'output', label: tr('output') }]} />
      </div>
      {step.error && <p className="break-words text-xs text-red-600 dark:text-red-400">{step.error}</p>}
      <div className="max-h-72 overflow-auto rounded-lg border border-border-default p-2">
        {step[side] == null ? <p className="text-xs text-foreground-muted">{side === 'input' ? tr('stepData.noInput') : tr('stepData.noOutput')}</p> : <JsonView value={step[side]} root={side} />}
      </div>
    </div>
  )
}
