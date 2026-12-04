'use client'

import { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { api, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { FileButton, fieldInputCls } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import AdminSelect from '@/components/admin/AdminSelect'
import { humanize } from '@controller/lib/outreach/workflows/inputs'
import { WF_API, type WorkflowItem } from '../workflows/types'
import ColumnMapping from './ColumnMapping'
import InputsGrid from './InputsGrid'
import { useInputFields } from './useInputFields'
import {
  autoMap, blankRow, cleanRow, csvToRows, EXEC_API, filledRows, LIST_BASE_COLUMNS, missingIn, parseCsv, REPEAT_LABEL, startedToast, TEST_MAX_ROWS, unmappedRequired,
  type ExecMode, type ExecutionRow, type InputRow, type Repeat, type RowIssue,
} from './types'

type SourceKind = 'rows' | 'csv' | 'list'
type ListOption = { id: string; name: string; row_count?: number; mapping?: Record<string, string> | null }
type Csv = { name: string; headers: string[]; records: Record<string, string>[] }

const SOURCES: { value: SourceKind; label: string }[] = [
  { value: 'rows', label: 'Type rows' },
  { value: 'csv', label: 'Upload a CSV' },
  { value: 'list', label: 'Pick a list' },
]

/** Drops trailing untouched rows (a spare row at the bottom is not a row of data). */
const trimTrailing = (rows: InputRow[]) => {
  const keep = [...rows]
  while (keep.length > 1 && !filledRows([keep[keep.length - 1]]).length) keep.pop()
  return keep
}

const clipMap = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).filter(([, v]) => v))

/** The new-execution form: a published workflow, its inputs, a test or production size, a source (rows, CSV or list) and a schedule. */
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
  const [csv, setCsv] = useState<Csv | null>(null)
  const [csvMap, setCsvMap] = useState<Record<string, string>>({})
  const [listMap, setListMap] = useState<Record<string, string>>({})
  const [later, setLater] = useState(false)
  const [at, setAt] = useState('')
  const [repeat, setRepeat] = useState<Repeat>('none')
  const [issues, setIssues] = useState<RowIssue[]>([])
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const { inputs, error: inputsError } = useInputFields(workflowId || null)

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

  const list = lists.find(l => l.id === listId)
  const listColumns = useMemo(() => [...new Set([...LIST_BASE_COLUMNS, ...Object.keys(list?.mapping ?? {})])], [list])
  useEffect(() => {
    if (inputs && listId) setListMap(autoMap(listColumns, inputs))
  }, [inputs, listId, listColumns])

  const test = mode === 'test'
  const kind: 'rows' | 'list' = !test && source === 'list' ? 'list' : 'rows'
  const csvRows = useMemo(() => (csv ? csvToRows(csv.records, csvMap) : []), [csv, csvMap])
  const sent = useMemo(() => (source === 'csv' && !test ? csvRows : trimTrailing(rows)), [source, test, csvRows, rows])
  const rowMissing = useMemo(() => (inputs ? sent.flatMap((r, i) => (missingIn(inputs, r).length ? [i] : [])) : []), [inputs, sent])
  const tooMany = test && sent.length > TEST_MAX_ROWS
  const labelsOf = (names: string[]) => names.map(n => inputs?.find(i => i.name === n)?.label ?? humanize(n)).join(', ')

  const problem = (() => {
    if (!workflowId) return 'Pick a workflow'
    if (!inputs) return 'Loading the inputs'
    const map = kind === 'list' ? listMap : csvMap
    const lacking = unmappedRequired(inputs, map)
    if (kind === 'list') {
      if (!listId) return 'Pick a list'
      if (lacking.length) return `Map a column to: ${labelsOf(lacking)}`
    } else if (source === 'csv' && !test) {
      if (!csv) return 'Choose a CSV file'
      if (lacking.length) return `Map a column to: ${labelsOf(lacking)}`
      if (!csvRows.length) return 'The CSV has no rows'
      if (rowMissing.length) return `${rowMissing.length} row${rowMissing.length === 1 ? ' lacks' : 's lack'} a required value`
    } else {
      if (inputs.length && !filledRows(sent).length) return 'Add at least one row'
      if (tooMany) return `A test takes at most ${TEST_MAX_ROWS} rows`
      if (rowMissing.length) return `Fill in every required field (${rowMissing.length} row${rowMissing.length === 1 ? '' : 's'} incomplete)`
    }
    return later && !at ? 'Pick the date and time' : null
  })()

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
    if (!file || !inputs) return
    const text = await new Promise<string>(res => {
      const r = new FileReader()
      r.onload = () => res(String(r.result ?? ''))
      r.readAsText(file)
    })
    const { headers, records } = parseCsv(text)
    setCsv({ name: file.name, headers, records })
    setCsvMap(autoMap(headers, inputs))
    setIssues([])
    setConfirm(false)
  }

  async function submit() {
    if (problem) return
    if (!test && !confirm) return setConfirm(true)
    setBusy(true)
    setError(null)
    setIssues([])
    const iso = later && at ? new Date(`${at}:00+05:30`).toISOString() : undefined
    const schedule = iso || repeat !== 'none' ? { ...(iso ? { at: iso } : {}), ...(repeat !== 'none' ? { repeat } : {}) } : undefined
    const src = kind === 'list' ? { kind: 'list', listId, mapping: clipMap(listMap) } : { kind: 'rows', rows: sent.map(cleanRow) }
    const { ok, data } = await api<{ execution: ExecutionRow; rows?: RowIssue[]; missing?: string[] }>(EXEC_API, {
      method: 'POST',
      json: { workflowId, mode, source: src, ...(schedule ? { schedule } : {}), ...(test && dry ? { dry: true } : {}) },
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

  const reset = () => {
    setRows([blankRow()])
    setCsv(null)
    setCsvMap({})
    setListMap({})
    setListId('')
    setIssues([])
    setConfirm(false)
  }

  return (
    <Card
      title="New execution"
      hint="Starts the published version of a workflow for a set of rows of its trigger's inputs."
      action={<IconButton icon={X} label="Close new execution" onClick={onClose} />}
    >
      <div className="space-y-4" data-testid="new-execution">
        <p className="rounded-lg border border-border-default bg-surface-secondary px-3 py-2 text-xs text-foreground">
          Test and production run the same way: same nodes, channels and guards, and the same inputs. Only the size differs. A test to a real number really calls and messages it.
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
                reset()
              }}
              options={(workflows ?? []).map(w => ({ value: w.id, label: w.name }))}
            />
          </label>
          <div className="space-y-1 text-xs text-foreground-muted">
            Size
            <div>
              <SegmentedControl ariaLabel="Mode" value={mode} onChange={pickMode} options={[{ value: 'test', label: 'Test (1 to 5 rows)' }, { value: 'production', label: 'Production (any number)' }]} />
            </div>
          </div>
        </div>

        {test && (
          <div>
            <div className="flex h-control items-center">
              <Toggle label="Dry run (sends nothing)" checked={dry} onChange={setDry} disabled={busy} />
            </div>
            <p className="text-xs text-foreground-muted">Any number will do; channel steps show what they would send.</p>
          </div>
        )}

        {inputsError && <p className="text-sm text-red-600 dark:text-red-400">{inputsError}</p>}
        {workflowId && !inputs && !inputsError && <div className="h-24 animate-pulse rounded-lg bg-surface-secondary" />}

        {inputs && (
          <>
            {!test && (
              <SegmentedControl
                ariaLabel="Source"
                value={source}
                onChange={s => {
                  setSource(s)
                  setConfirm(false)
                }}
                options={SOURCES}
              />
            )}

            {!inputs.length && kind === 'rows' && <p className="text-sm text-foreground-muted">This workflow takes no inputs; each row is one empty run.</p>}

            {source === 'csv' && !test && (
              <div className="space-y-3">
                <div className="space-y-1 text-xs text-foreground-muted">
                  <p>CSV file (a header row; columns are matched to the inputs by name)</p>
                  <FileButton aria-label="CSV file" label="Choose CSV" accept=".csv,text/csv" showName disabled={busy} onFile={onFile} />
                </div>
                {csv && (
                  <>
                    <p className="text-xs text-foreground-muted">{`${csv.name}: ${csv.records.length} row${csv.records.length === 1 ? '' : 's'} read.`}</p>
                    <ColumnMapping inputs={inputs} columns={csv.headers} mapping={csvMap} onChange={setCsvMap} disabled={busy} />
                  </>
                )}
              </div>
            )}

            {kind === 'list' ? (
              <div className="space-y-3 text-xs text-foreground-muted">
                <label className="block space-y-1">
                  List
                  <AdminSelect
                    ariaLabel="List"
                    className="w-full sm:w-96"
                    value={listId}
                    placeholder={lists.length ? 'Pick a list' : 'No lists yet'}
                    onChange={v => {
                      setListId(v)
                      setConfirm(false)
                    }}
                    options={lists.map(l => ({ value: l.id, label: l.row_count !== undefined ? `${l.name} (${l.row_count})` : l.name }))}
                  />
                </label>
                {listId && (
                  <>
                    <p>Each input reads one of the list&apos;s columns.</p>
                    <ColumnMapping inputs={inputs} columns={listColumns} mapping={listMap} onChange={m => { setListMap(m); setConfirm(false) }} disabled={busy} />
                  </>
                )}
              </div>
            ) : (
              source !== 'csv' || test ? <InputsGrid inputs={inputs} rows={rows} onChange={r => { setRows(r); setConfirm(false) }} maxRows={test ? TEST_MAX_ROWS : undefined} issues={issues} disabled={busy} /> : null
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1 text-xs text-foreground-muted">
                When
                <div>
                  <SegmentedControl ariaLabel="Schedule" value={later ? 'later' : 'now'} onChange={v => setLater(v === 'later')} options={[{ value: 'now', label: 'Now' }, { value: 'later', label: 'At a time' }]} />
                </div>
              </div>
              {later && (
                <label className="block space-y-1 text-xs text-foreground-muted">
                  Date and time (IST)
                  <input type="datetime-local" aria-label="Start at" className={fieldInputCls} value={at} onChange={e => setAt(e.target.value)} />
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
        {issues.some(x => x.error && source === 'csv') && (
          <ul className="space-y-0.5 text-xs text-red-600 dark:text-red-400" data-testid="row-issues">
            {issues.filter(x => x.error).map(x => (
              <li key={x.row}>{`Row ${x.row + 1}: ${x.error}`}</li>
            ))}
          </ul>
        )}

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
          {confirm && !problem && <p className="text-xs text-amber-700 dark:text-amber-400">{kind === 'list' ? 'This runs the workflow for the whole list.' : `This runs the workflow for ${sent.length} row${sent.length === 1 ? '' : 's'}.`} Real calls and messages go out.</p>}
        </div>
      </div>
    </Card>
  )
}
