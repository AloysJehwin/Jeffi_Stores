'use client'

import { useState } from 'react'
import { api, btnPrimary } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import ExecutionDetail from '../executions/ExecutionDetail'
import InputsGrid from '../executions/InputsGrid'
import { useInputFields } from '../executions/useInputFields'
import { blankRow, EXEC_API, filledRows, missingIn, TEST_MAX_ROWS, type ExecutionRow, type InputRow, type RowIssue } from '../executions/types'

/**
 * A test is an execution of 1 to 5 subjects: the same inputs, nodes, channels and guards as production. A test to a
 * real number really calls and messages it.
 */
export default function TestRunForm({ workflowId, disabled, onStarted }: { workflowId: string; disabled?: boolean; onStarted?: (executionId: string) => void }) {
  const toast = useActionToast()
  const { fields, error } = useInputFields(workflowId)
  const [rows, setRows] = useState<InputRow[]>([blankRow()])
  const [issues, setIssues] = useState<RowIssue[]>([])
  const [refusal, setRefusal] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [started, setStarted] = useState<string | null>(null)

  if (error) return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!fields) return <div className="h-24 animate-pulse rounded-xl border border-border-default bg-surface-elevated" />

  const sent = (() => {
    const keep = [...rows]
    while (keep.length > 1 && !filledRows([keep[keep.length - 1]]).length) keep.pop()
    return keep
  })()
  const incomplete = sent.flatMap((r, i) => (missingIn(fields, r).length ? [i + 1] : []))
  const problem = !filledRows(sent).length ? 'Add at least one row' : incomplete.length ? `Fill in every field in every row (row ${incomplete.join(', ')})` : null

  async function submit() {
    setBusy(true)
    setRefusal(null)
    setIssues([])
    const { ok, data } = await api<{ execution: ExecutionRow; rows?: RowIssue[] }>(EXEC_API, { method: 'POST', json: { workflowId, mode: 'test', source: { kind: 'rows', rows: sent } } })
    setBusy(false)
    if (!ok) {
      setIssues(data.rows ?? [])
      setRefusal(data.error || 'Could not start the test execution')
      return toast.error(data.error || 'Could not start the test execution')
    }
    toast.success('Test execution started')
    setStarted(data.execution.id)
    onStarted?.(data.execution.id)
  }

  return (
    <div className="space-y-4">
      <Card title="Test execution" hint="Runs the published version for 1 to 5 subjects, exactly like production: the same inputs, channels and guards. A test to a real number really calls and messages it.">
        {!fields.length && <p className="mb-3 text-sm text-foreground-muted">This workflow needs no extra fields; each row is one subject.</p>}
        <InputsGrid fields={fields} rows={rows} onChange={setRows} maxRows={TEST_MAX_ROWS} issues={issues} disabled={disabled || busy} />
        {refusal && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{refusal}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className={btnPrimary} disabled={disabled || busy || !!problem} onClick={submit}>
            {busy ? 'Starting…' : 'Start test execution'}
          </button>
          {problem && <p className="text-xs text-foreground-muted">{problem}</p>}
        </div>
      </Card>
      {started && <ExecutionDetail key={started} executionId={started} onClose={() => setStarted(null)} />}
    </div>
  )
}
