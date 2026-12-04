'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Plus, Trash2 } from 'lucide-react'
import { api, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { FormGrid } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import { exampleRow, type WorkflowInput } from '@controller/lib/outreach/workflows/inputs'
import ExecutionDetail, { skipReason } from '../executions/ExecutionDetail'
import TypedInput from '../executions/TypedInput'
import { executionPath, runPath } from './types'
import { blankRow, cleanRow, EXEC_API, missingIn, startedToast, TEST_MAX_ROWS, type ExecutionDetailData, type ExecutionRow, type InputRow, type RowIssue } from '../executions/types'

const issueText = (i: unknown) => (typeof i === 'string' ? i : ((i as { message?: string })?.message ?? JSON.stringify(i)))

/**
 * A test runs the current draft for 1 to 5 rows of the trigger's inputs: the same nodes, channels and guards as
 * production. Dry (the default) sends nothing; a real test only reaches the program's test numbers.
 */
export default function TestRunForm({ workflowId, inputs, subject, sample, onSaveSample, disabled, onStarted }: { workflowId: string; inputs: WorkflowInput[]; subject: string | null; sample?: Record<string, unknown>[]; onSaveSample?: (rows: Record<string, unknown>[]) => void; disabled?: boolean; onStarted?: (executionId: string) => void }) {
  const toast = useActionToast()
  const [rows, setRows] = useState<InputRow[]>(() => (sample?.length ? sample.slice(0, TEST_MAX_ROWS).map(r => ({ ...r })) : [exampleRow(inputs)]))
  const [issues, setIssues] = useState<RowIssue[]>([])
  const [draftIssues, setDraftIssues] = useState<string[]>([])
  const [refusal, setRefusal] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [dry, setDry] = useState(true)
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

  const incomplete = rows.flatMap((r, i) => (missingIn(inputs, r).length ? [i + 1] : []))
  const problem = incomplete.length ? `Fill in every required field (row ${incomplete.join(', ')})` : null
  const setCell = (i: number, name: string, v: unknown) => setRows(rs => rs.map((r, n) => (n === i ? { ...r, [name]: v } : r)))

  async function submit() {
    setBusy(true)
    setRefusal(null)
    setIssues([])
    setDraftIssues([])
    const { ok, data } = await api<{ execution: ExecutionRow; rows?: RowIssue[]; issues?: unknown[] }>(EXEC_API, { method: 'POST', json: { workflowId, mode: 'test', dry, draft: true, source: { kind: 'rows', rows: rows.map(cleanRow) } } })
    setBusy(false)
    if (!ok) {
      setIssues(data.rows ?? [])
      setDraftIssues((data.issues ?? []).map(issueText))
      setRefusal(data.error || 'Could not start the test execution')
      return toast.error(data.error || 'Could not start the test execution')
    }
    const t = startedToast(data.execution, dry ? 'Dry run started' : 'Test execution started')
    toast[t.kind](t.text)
    setStarted(data.execution.id)
    onStarted?.(data.execution.id)
  }

  const locked = disabled || busy
  return (
    <div className="space-y-4">
      <Card title="Test execution" hint="Runs your current draft, no publish needed, for 1 to 5 rows of the trigger's inputs.">
        {!inputs.length && <p className="mb-3 text-sm text-foreground-muted">The trigger declares no inputs; each row is one empty run.</p>}
        <div className="space-y-3">
          {rows.map((r, i) => {
            const bad = issues.find(x => x.row === i)
            return (
              <div key={i} className="rounded-lg border border-border-default p-3" data-testid="test-row">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground-muted">{`Row ${i + 1}`}</span>
                  {rows.length > 1 && <IconButton icon={Trash2} label={`Remove row ${i + 1}`} variant="danger" disabled={locked} onClick={() => setRows(rs => rs.filter((_, n) => n !== i))} />}
                </div>
                <FormGrid>
                  {inputs.map(f => (
                    <TypedInput
                      key={f.name}
                      input={f.name === subject ? { ...f, description: [f.description, 'Run is about this number'].filter(Boolean).join(' · ') } : f}
                      value={r[f.name]}
                      onChange={v => setCell(i, f.name, v)}
                      error={bad?.problems?.find(p => p.field === f.name)?.message ?? (bad?.missing.includes(f.name) ? 'is required' : undefined)}
                      disabled={locked}
                    />
                  ))}
                </FormGrid>
                {bad?.error && <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">{bad.error}</p>}
              </div>
            )
          })}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" className={btnGhost} disabled={locked || rows.length >= TEST_MAX_ROWS} onClick={() => setRows(rs => [...rs, blankRow()])}>
            <Plus size={14} aria-hidden /> Add row
          </button>
          {onSaveSample && (
            <button type="button" className={btnGhost} disabled={locked} onClick={() => onSaveSample(rows.map(cleanRow))}>
              Save as test data
            </button>
          )}
          <span className="text-xs text-foreground-muted">{`${rows.length} of ${TEST_MAX_ROWS} rows`}</span>
        </div>
        <div className="mt-4">
          <div className="flex h-control items-center">
            <Toggle label="Dry run" checked={dry} onChange={setDry} disabled={locked} />
          </div>
          <p className="mt-1 text-xs text-foreground-muted">Sends nothing; any number works. Turn off to really call or message — only Settings › Test numbers are reached.</p>
        </div>
        {refusal && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{refusal}</p>}
        {draftIssues.length > 0 && (
          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-red-600 dark:text-red-400" data-testid="draft-issues">
            {draftIssues.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className={btnPrimary} disabled={locked || !!problem} onClick={submit}>
            {busy ? 'Starting…' : 'Start'}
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
