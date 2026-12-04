'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { api, btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { WF_API, type WorkflowItem } from '../workflows/types'
import InputsGrid from './InputsGrid'
import { useInputFields } from './useInputFields'
import {
  blankRow, csvToRows, EXEC_API, filledRows, mapHeaders, missingIn, parseCsv, REPEAT_LABEL, startedToast, TEST_MAX_ROWS,
  type ExecMode, type ExecutionRow, type InputRow, type Repeat, type RowIssue,
} from './types'

type SourceKind = 'rows' | 'csv' | 'list'
type ListOption = { id: string; name: string; row_count?: number }

const SOURCES: { key: SourceKind; label: string }[] = [
  { key: 'rows', label: 'Type rows' },
  { key: 'csv', label: 'Upload a CSV' },
  { key: 'list', label: 'Pick a list' },
]

/** Drops trailing untouched rows (a spare row at the bottom is not a subject). */
const trimTrailing = (rows: InputRow[]) => {
  const keep = [...rows]
  while (keep.length > 1 && !filledRows([keep[keep.length - 1]]).length) keep.pop()
  return keep
}

/** The new-execution form: a published workflow, its inputs, a test or production size, a source and a schedule. */
export default function NewExecution({ onCreated, onClose }: { onCreated: (e: ExecutionRow) => void; onClose: () => void }) {
  const toast = useActionToast()
  const [workflows, setWorkflows] = useState<WorkflowItem[] | null>(null)
  const [lists, setLists] = useState<ListOption[]>([])
  const [workflowId, setWorkflowId] = useState('')
  const [mode, setMode] = useState<ExecMode>('test')
  const [dry, setDry] = useState(false)
  const [source, setSource] = useState<SourceKind>('rows')
  const [rows, setRows] = useState<InputRow[]>([blankRow()])
  const [listId, setListId] = useState('')
  const [csvInfo, setCsvInfo] = useState<{ name: string; count: number; unmatched: string[] } | null>(null)
  const [later, setLater] = useState(false)
  const [at, setAt] = useState('')
  const [repeat, setRepeat] = useState<Repeat>('none')
  const [issues, setIssues] = useState<RowIssue[]>([])
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const { fields, listColumns, error: fieldsError } = useInputFields(workflowId || null)

  useEffect(() => {
    api<{ workflows: WorkflowItem[] }>(WF_API).then(({ ok, data }) => {
      if (ok) setWorkflows(data.workflows.filter(w => !w.archived_at && (w.published ?? !!w.current_version_id) && (!w.scope || w.scope === 'outreach')))
      else setError(data.error || 'Could not load the workflows')
    })
  }, [])
  useEffect(() => {
    if (mode !== 'production' || lists.length) return
    api<{ lists: ListOption[] }>('/api/admin/ecom/outreach/lists').then(({ ok, data }) => ok && setLists(data.lists))
  }, [mode, lists.length])

  const test = mode === 'test'
  const kind: 'rows' | 'list' = !test && source === 'list' ? 'list' : 'rows'
  const sent = useMemo(() => trimTrailing(rows), [rows])
  const rowMissing = useMemo(() => (fields ? sent.flatMap((r, i) => (missingIn(fields, r).length ? [i] : [])) : []), [fields, sent])
  const tooMany = test && sent.length > TEST_MAX_ROWS

  const problem = !workflowId
    ? 'Pick a workflow'
    : !fields
      ? 'Loading the fields'
      : kind === 'list'
        ? (listId ? null : 'Pick a list')
        : !filledRows(sent).length
          ? 'Add at least one row'
          : tooMany
            ? `A test takes at most ${TEST_MAX_ROWS} rows`
            : rowMissing.length
              ? `Fill in every field in every row (${rowMissing.length} row${rowMissing.length === 1 ? '' : 's'} incomplete)`
              : later && !at
                ? 'Pick the date and time'
                : null

  function pickMode(m: ExecMode) {
    setMode(m)
    setConfirm(false)
    if (m === 'test') {
      setRepeat('none')
      setSource('rows')
      setRows(r => r.slice(0, TEST_MAX_ROWS))
    }
  }

  async function onFile(file: File | undefined) {
    if (!file || !fields) return
    const text = await new Promise<string>(res => {
      const r = new FileReader()
      r.onload = () => res(String(r.result ?? ''))
      r.readAsText(file)
    })
    const { headers, records } = parseCsv(text)
    const { map, unmatched } = mapHeaders(headers, fields)
    setCsvInfo({ name: file.name, count: records.length, unmatched })
    setRows(records.length ? csvToRows(records, map) : [blankRow()])
    setIssues([])
  }

  async function submit() {
    if (problem) return
    if (!test && !confirm) return setConfirm(true)
    setBusy(true)
    setError(null)
    setIssues([])
    const iso = later && at ? new Date(`${at}:00+05:30`).toISOString() : undefined
    const schedule = iso || repeat !== 'none' ? { ...(iso ? { at: iso } : {}), ...(repeat !== 'none' ? { repeat } : {}) } : undefined
    const { ok, data } = await api<{ execution: ExecutionRow; rows?: RowIssue[]; missing?: string[] }>(EXEC_API, {
      method: 'POST',
      json: { workflowId, mode, source: kind === 'list' ? { kind: 'list', listId } : { kind: 'rows', rows: sent }, ...(schedule ? { schedule } : {}), ...(test && dry ? { dry: true } : {}) },
    })
    setBusy(false)
    setConfirm(false)
    if (!ok) {
      setIssues(data.rows ?? [])
      setError(data.error || 'Could not start the execution')
      return
    }
    const t = startedToast(data.execution, test ? (dry ? 'Dry run started' : 'Test execution started') : 'Execution started')
    toast[t.kind](t.text)
    onCreated(data.execution)
  }

  return (
    <Card
      title="New execution"
      hint="Starts the published version of a workflow for a set of subjects."
      action={<IconButton icon={X} label="Close new execution" onClick={onClose} />}
    >
      <div className="space-y-4" data-testid="new-execution">
        <p className="rounded-lg border border-border-default bg-surface-secondary px-3 py-2 text-xs text-foreground">
          Test and production run the same way: same nodes, channels and guards, and the same required inputs. Only the size differs. A test to a real number really calls and messages it.
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-xs text-foreground-muted">
            Workflow
            <AdminSelect
              ariaLabel="Workflow"
              className="w-full"
              value={workflowId}
              placeholder={workflows ? (workflows.length ? 'Pick a published workflow' : 'No published workflows') : 'Loading…'}
              onChange={v => {
                setWorkflowId(v)
                setRows([blankRow()])
                setCsvInfo(null)
                setIssues([])
              }}
              options={(workflows ?? []).map(w => ({ value: w.id, label: w.name }))}
            />
          </label>
          <div className="space-y-1 text-xs text-foreground-muted">
            Size
            <div role="radiogroup" aria-label="Mode" className="flex flex-wrap gap-2">
              {([['test', 'Test (1 to 5 rows)'], ['production', 'Production (any number)']] as const).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => pickMode(m)}
                  className={`h-control whitespace-nowrap rounded-lg border px-3 text-sm ${mode === m ? 'border-accent-500 bg-surface-secondary text-foreground' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {test && (
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" checked={dry} onChange={e => setDry(e.target.checked)} disabled={busy} aria-label="Dry run (sends nothing)" />
            Dry run (sends nothing)
            <span className="text-xs text-foreground-muted">Any contact will do; channel steps show what they would send.</span>
          </label>
        )}

        {fieldsError && <p className="text-sm text-red-600 dark:text-red-400">{fieldsError}</p>}
        {workflowId && !fields && !fieldsError && <div className="h-24 animate-pulse rounded-lg bg-surface-secondary" />}

        {fields && (
          <>
            {!test && (
              <div role="radiogroup" aria-label="Source" className="flex flex-wrap gap-2">
                {SOURCES.map(s => (
                  <button
                    key={s.key}
                    type="button"
                    role="radio"
                    aria-checked={source === s.key}
                    onClick={() => {
                      setSource(s.key)
                      setConfirm(false)
                    }}
                    className={`h-control rounded-lg border px-3 text-sm ${source === s.key ? 'border-accent-500 bg-surface-secondary text-foreground' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            {!fields.length && kind === 'rows' && <p className="text-sm text-foreground-muted">This workflow needs no extra fields; each row is one subject.</p>}

            {source === 'csv' && !test && (
              <div className="space-y-2">
                <label className="block space-y-1 text-xs text-foreground-muted">
                  CSV file (a header row, columns matched to the fields by name)
                  <input ref={fileRef} type="file" accept=".csv,text/csv" aria-label="CSV file" className={inputCls} onChange={e => onFile(e.target.files?.[0])} />
                </label>
                {csvInfo && (
                  <p className="text-xs text-foreground-muted">
                    {`${csvInfo.name}: ${csvInfo.count} row${csvInfo.count === 1 ? '' : 's'} read.`}
                    {csvInfo.unmatched.length > 0 && <span className="text-amber-700 dark:text-amber-400">{` No column matched ${csvInfo.unmatched.join(', ')}; fill those in below.`}</span>}
                  </p>
                )}
              </div>
            )}

            {kind === 'list' ? (
              <div className="space-y-1 text-xs text-foreground-muted">
                <label className="block space-y-1">
                  List
                  <AdminSelect
                    ariaLabel="List"
                    className="w-full sm:w-96"
                    value={listId}
                    placeholder={lists.length ? 'Pick a list' : 'No lists yet'}
                    onChange={setListId}
                    options={lists.map(l => ({ value: l.id, label: l.row_count !== undefined ? `${l.name} (${l.row_count})` : l.name }))}
                  />
                </label>
                <p>{listColumns.length ? `The list's columns are the inputs: ${listColumns.join(', ')}. Every row must carry all of them.` : `Every row of the list must carry: ${fields.map(f => f.label).join(', ') || 'no extra fields'}.`}</p>
              </div>
            ) : (
              <InputsGrid fields={fields} rows={rows} onChange={r => { setRows(r); setConfirm(false) }} maxRows={test ? TEST_MAX_ROWS : undefined} issues={issues} disabled={busy} />
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1 text-xs text-foreground-muted">
                When
                <div role="radiogroup" aria-label="Schedule" className="flex flex-wrap gap-2">
                  {([[false, 'Now'], [true, 'At a time']] as const).map(([v, label]) => (
                    <button
                      key={label}
                      type="button"
                      role="radio"
                      aria-checked={later === v}
                      onClick={() => setLater(v)}
                      className={`h-control rounded-lg border px-3 text-sm ${later === v ? 'border-accent-500 bg-surface-secondary text-foreground' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {later && (
                <label className="block space-y-1 text-xs text-foreground-muted">
                  Date and time (IST)
                  <input type="datetime-local" aria-label="Start at" className={inputCls} value={at} onChange={e => setAt(e.target.value)} />
                </label>
              )}
              {!test && (
                <label className="block space-y-1 text-xs text-foreground-muted">
                  Repeat
                  <AdminSelect ariaLabel="Repeat" className="w-full" value={repeat} onChange={v => setRepeat(v as Repeat)} options={(Object.keys(REPEAT_LABEL) as Repeat[]).map(r => ({ value: r, label: REPEAT_LABEL[r] }))} />
                </label>
              )}
            </div>
          </>
        )}

        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={btnPrimary} disabled={!!problem || busy} onClick={submit}>
            {busy ? 'Starting…' : test ? 'Start test execution' : confirm ? 'Confirm: start production execution' : 'Start production execution'}
          </button>
          {confirm && !busy && (
            <button type="button" className={btnGhost} onClick={() => setConfirm(false)}>
              Back
            </button>
          )}
          {problem && <p className="text-xs text-foreground-muted">{problem}</p>}
          {confirm && !problem && <p className="text-xs text-amber-700 dark:text-amber-400">{kind === 'list' ? 'This runs the workflow for the whole list.' : `This runs the workflow for ${filledRows(sent).length} subject${filledRows(sent).length === 1 ? '' : 's'}.`} Real calls and messages go out.</p>}
        </div>
      </div>
    </Card>
  )
}
