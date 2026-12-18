'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Plus, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { FormGrid } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import type { WorkflowInput } from '@controller/lib/outreach/workflows/inputs'
import ExecutionDetail, { skipReason } from '../executions/ExecutionDetail'
import TypedInput from '../executions/TypedInput'
import { textKey } from './node-text'
import { executionPath, runPath } from './types'
import { blankRow, cleanRow, EXEC_API, missingIn, startedToast, TEST_MAX_ROWS, type ExecutionDetailData, type ExecutionRow, type InputRow, type RowIssue } from '../executions/types'

const issueText = (i: unknown) => (typeof i === 'string' ? i : ((i as { message?: string })?.message ?? JSON.stringify(i)))

/**
 * A test runs the current draft for 1 to 5 rows of the trigger's inputs: the same nodes, channels and guards as
 * production. Dry (the default) sends nothing; a real test only reaches the program's test numbers. A new row starts
 * blank (the pinned test data aside): an input's example is a placeholder, and an empty field sends nothing.
 */
export default function TestRunForm({ workflowId, inputs, subject, sample, onSaveSample, disabled, onStarted }: { workflowId: string; inputs: WorkflowInput[]; subject: string | null; sample?: Record<string, unknown>[]; onSaveSample?: (rows: Record<string, unknown>[]) => void; disabled?: boolean; onStarted?: (executionId: string) => void }) {
  const toast = useActionToast()
  const tw = useTranslations('controller.workflows')
  const [rows, setRows] = useState<InputRow[]>(() => (sample?.length ? sample.slice(0, TEST_MAX_ROWS).map(r => ({ ...r })) : [blankRow()]))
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
  const problem = incomplete.length ? tw('testRun.fillRequired', { rows: incomplete.join(', ') }) : null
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
      setRefusal(data.error || tw('testRun.startFailed'))
      return toast.error(data.error || tw('testRun.startFailed'))
    }
    const e = data.execution
    const t = startedToast(e, dry ? tw('testRun.dryStarted') : tw('testRun.started'))
    // startedToast words its own failure and partial lines in English.
    toast[t.kind](t.kind === 'warning' ? tw('testRun.startedPartly', { started: e.started, total: e.total, skipped: e.skippedCount ?? 0 }) : t.kind === 'error' && !e.error ? tw('testRun.noRun') : t.text)
    setStarted(data.execution.id)
    onStarted?.(data.execution.id)
  }

  const locked = disabled || busy
  return (
    <div className="space-y-4">
      <Card title={tw('testRun.title')} hint={tw('testRun.hint')}>
        {!inputs.length && <p className="mb-3 text-sm text-foreground-muted">{tw('testRun.noInputs')}</p>}
        <div className="space-y-3">
          {rows.map((r, i) => {
            const bad = issues.find(x => x.row === i)
            return (
              <div key={i} className="rounded-lg border border-border-default p-3" data-testid="test-row">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground-muted">{tw('testRun.row', { number: i + 1 })}</span>
                  {rows.length > 1 && <IconButton icon={Trash2} label={tw('testRun.removeRow', { number: i + 1 })} variant="danger" disabled={locked} onClick={() => setRows(rs => rs.filter((_, n) => n !== i))} />}
                </div>
                <FormGrid>
                  {inputs.map(f => (
                    <TypedInput
                      key={f.name}
                      input={f.name === subject ? { ...f, description: [f.description, tw('testRun.subjectNote')].filter(Boolean).join(' · ') } : f}
                      value={r[f.name]}
                      onChange={v => setCell(i, f.name, v)}
                      error={bad?.problems?.find(p => p.field === f.name)?.message ?? (bad?.missing.includes(f.name) ? tw('testRun.isRequired') : undefined)}
                      disabled={locked}
                    />
                  ))}
                </FormGrid>
                {bad?.error && <p role="alert" className="mt-2 break-words text-xs text-red-600 dark:text-red-400">{bad.error}</p>}
              </div>
            )
          })}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" className={btnGhost} disabled={locked || rows.length >= TEST_MAX_ROWS} onClick={() => setRows(rs => [...rs, blankRow()])}>
            <Plus size={14} aria-hidden /> {tw('testRun.addRow')}
          </button>
          {onSaveSample && (
            <button type="button" className={btnGhost} disabled={locked} onClick={() => onSaveSample(rows.map(cleanRow))}>
              {tw('testRun.saveSample')}
            </button>
          )}
          <span className="text-xs text-foreground-muted">{tw('testRun.rowCount', { count: rows.length, max: TEST_MAX_ROWS })}</span>
        </div>
        <div className="mt-4">
          <div className="flex min-h-8 items-center">
            <Toggle label={tw('testRun.dryRun')} checked={dry} onChange={setDry} disabled={locked} />
          </div>
          <p className="mt-1 text-xs text-foreground-muted">{tw('testRun.dryRunHelp')}</p>
        </div>
        {refusal && <p role="alert" className="mt-3 break-words text-sm text-red-600 dark:text-red-400">{refusal}</p>}
        {draftIssues.length > 0 && (
          <ul className="mt-2 list-disc space-y-0.5 break-words pl-5 text-xs text-red-600 dark:text-red-400" data-testid="draft-issues">
            {draftIssues.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className={btnPrimary} disabled={locked || !!problem} onClick={submit}>
            {busy ? tw('testRun.starting') : tw('testRun.start')}
          </button>
          {problem && <p className="min-w-0 break-words text-xs text-foreground-muted">{problem}</p>}
        </div>
      </Card>
      {started && outcome && <TestOutcome data={outcome} executionId={started} />}
      {started && <ExecutionDetail key={started} executionId={started} onClose={() => setStarted(null)} />}
    </div>
  )
}

function TestOutcome({ data, executionId }: { data: ExecutionDetailData; executionId: string }) {
  const tw = useTranslations('controller.workflows')
  const { execution: e, runs } = data
  // i18n-keys: controller.workflows.testRun.skipReason.*
  const reason = (r: string) => (tw.has(`testRun.skipReason.${textKey(r)}`) ? tw(`testRun.skipReason.${textKey(r)}`) : skipReason(r))
  if (runs.length)
    return (
      <Card title={tw('testRun.outcomeTitle')} hint={tw('testRun.runsStarted', { count: runs.length })}>
        <div className="flex flex-wrap gap-2">
          {runs.map((r, i) => (
            <Link key={r.id} href={runPath(r.id)} className="inline-flex h-control items-center rounded-lg bg-accent-500 px-3 text-sm font-medium text-white hover:bg-accent-600">
              {runs.length === 1 ? tw('testRun.openRun') : tw('testRun.openRunNumber', { number: i + 1 })}
            </Link>
          ))}
          <Link href={executionPath(executionId)} className="inline-flex h-control items-center rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary">{tw('testRun.openExecution')}</Link>
        </div>
      </Card>
    )
  const skipped = e.skipped ?? []
  if (!e.error && !skipped.length && !['completed', 'failed', 'cancelled'].includes(e.status)) return null
  return (
    <Card title={tw('testRun.noRun')} hint={tw('testRun.noRunHint')}>
      {e.error && <p role="alert" className="break-words text-sm font-medium text-red-600 dark:text-red-400">{e.error}</p>}
      {skipped.length > 0 && (
        <ul className="mt-2 space-y-1 break-words text-sm text-amber-700 dark:text-amber-300">
          {skipped.map((s, i) => (
            <li key={i}>{s.label ? tw('testRun.skippedNamed', { row: s.row + 1, label: s.label, reason: reason(s.reason) }) : tw('testRun.skipped', { row: s.row + 1, reason: reason(s.reason) })}</li>
          ))}
        </ul>
      )}
      <Link href={executionPath(executionId)} className="mt-3 inline-block text-sm text-accent-500 hover:underline">{tw('testRun.openExecution')}</Link>
    </Card>
  )
}
