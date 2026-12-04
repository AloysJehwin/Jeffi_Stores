'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { api, btnPrimary } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import ExecutionDetail, { skipReason } from '../executions/ExecutionDetail'
import InputsGrid from '../executions/InputsGrid'
import { useInputFields } from '../executions/useInputFields'
import { executionPath, runPath } from './types'
import { blankRow, EXEC_API, filledRows, missingIn, startedToast, TEST_MAX_ROWS, type ExecutionDetailData, type ExecutionRow, type InputRow, type RowIssue } from '../executions/types'

/**
 * A test is an execution of 1 to 5 subjects: the same inputs, nodes, channels and guards as production. A test to a
 * real number really calls and messages it.
 */
export default function TestRunForm({ workflowId, disabled, onStarted, changed, publishedVersion }: { workflowId: string; disabled?: boolean; onStarted?: (executionId: string) => void; changed?: boolean; publishedVersion?: number }) {
  const toast = useActionToast()
  const { fields, error } = useInputFields(workflowId)
  const [rows, setRows] = useState<InputRow[]>([blankRow()])
  const [issues, setIssues] = useState<RowIssue[]>([])
  const [refusal, setRefusal] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [dry, setDry] = useState(false)
  const [started, setStarted] = useState<string | null>(null)

  const [outcome, setOutcome] = useState<ExecutionDetailData | null>(null)
  useEffect(() => {
    if (!started) return
    let live = true
    const t0 = Date.now()
    setOutcome(null)
    const tick = async () => {
      const { ok, data } = await api<ExecutionDetailData>(`${EXEC_API}/${started}`)
      if (!live) return
      if (ok) {
        const done = data.execution.status === 'completed' || data.execution.status === 'failed' || data.execution.status === 'cancelled'
        if (data.runs.length || done || Date.now() - t0 >= 20000) return setOutcome(data)
      } else if (Date.now() - t0 >= 20000) return
      timer = setTimeout(tick, 1500)
    }
    let timer = setTimeout(tick, 0)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [started])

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
    const { ok, data } = await api<{ execution: ExecutionRow; rows?: RowIssue[] }>(EXEC_API, { method: 'POST', json: { workflowId, mode: 'test', source: { kind: 'rows', rows: sent }, ...(dry ? { dry: true } : {}) } })
    setBusy(false)
    if (!ok) {
      setIssues(data.rows ?? [])
      setRefusal(data.error || 'Could not start the test execution')
      return toast.error(data.error || 'Could not start the test execution')
    }
    const t = startedToast(data.execution, dry ? 'Dry run started' : 'Test execution started')
    toast[t.kind](t.text)
    setStarted(data.execution.id)
    onStarted?.(data.execution.id)
  }

  return (
    <div className="space-y-4">
      <Card title="Test execution" hint="Runs the published version for 1 to 5 subjects, exactly like production: the same inputs, channels and guards. A test to a real number really calls and messages it.">
        {changed && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">{`Runs published v${publishedVersion}, not your unpublished edits. Publish to test them.`}</p>}
        {!fields.length && <p className="mb-3 text-sm text-foreground-muted">This workflow needs no extra fields; each row is one subject.</p>}
        <label className="mb-3 flex items-center gap-2 text-sm text-foreground">
          <input type="checkbox" checked={dry} onChange={e => setDry(e.target.checked)} disabled={disabled || busy} aria-label="Dry run (sends nothing)" />
          Dry run (sends nothing)
          <span className="text-xs text-foreground-muted">Any contact will do; channel steps show what they would send, and a waiting step can be simulated on the run page.</span>
        </label>
        <InputsGrid fields={fields} rows={rows} onChange={setRows} maxRows={TEST_MAX_ROWS} issues={issues} disabled={disabled || busy} />
        {refusal && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{refusal}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className={btnPrimary} disabled={disabled || busy || !!problem} onClick={submit}>
            {busy ? 'Starting…' : dry ? 'Start dry run' : 'Start test execution'}
          </button>
          {problem && <p className="text-xs text-foreground-muted">{problem}</p>}
        </div>
      </Card>
      {started && outcome && <TestOutcome data={outcome} executionId={started} />}
      {started && <ExecutionDetail key={started} executionId={started} onClose={() => setStarted(null)} />}
    </div>
  )
}

function TestOutcome({ data, executionId }: { data: ExecutionDetailData; executionId: string }) {
  const { execution: e, runs } = data
  if (runs.length)
    return (
      <Card title="Test started" hint={`${runs.length} run${runs.length === 1 ? '' : 's'} started.`}>
        <div className="flex flex-wrap gap-2">
          {runs.map((r, i) => (
            <Link key={r.id} href={runPath(r.id)} className="inline-flex h-control items-center rounded-lg bg-accent-500 px-3 text-sm font-medium text-white hover:bg-accent-600">
              {runs.length === 1 ? 'Open run' : `Open run ${i + 1}`}
            </Link>
          ))}
          <Link href={executionPath(executionId)} className="inline-flex h-control items-center rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary">Open execution</Link>
        </div>
      </Card>
    )
  const skipped = e.skipped ?? []
  if (!e.error && !skipped.length && !['completed', 'failed', 'cancelled'].includes(e.status)) return null
  return (
    <Card title="No run started" hint="The execution finished without starting a run.">
      {e.error && <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">{e.error}</p>}
      {skipped.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm text-amber-700 dark:text-amber-300">
          {skipped.map((s, i) => (
            <li key={i}>{`Row ${s.row + 1}${s.label ? ` · ${s.label}` : ''} · ${skipReason(s.reason)}`}</li>
          ))}
        </ul>
      )}
      <Link href={executionPath(executionId)} className="mt-3 inline-block text-sm text-accent-500 hover:underline">Open execution</Link>
    </Card>
  )
}
