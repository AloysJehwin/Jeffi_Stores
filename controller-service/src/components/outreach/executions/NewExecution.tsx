'use client'

import { useEffect, useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { FileButton } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import DateTimePicker from '@/components/ui/DateTimePicker'
import AdminSelect from '@/components/admin/AdminSelect'
import { normalizePhone } from '@controller/lib/outreach/phone'
import { startRow, type StartValues } from '@controller/lib/outreach/shops/start-form'
import { humanize } from '@controller/lib/outreach/workflows/inputs'
import { WF_API, type WorkflowItem } from '../workflows/types'
import ColumnMapping from './ColumnMapping'
import DndTick, { useDndStanding, type DndEvidence } from './DndTick'
import InputsForm from './InputsForm'
import InputsGrid from './InputsGrid'
import { useExecText } from './exec-text'
import { useInputFields } from './useInputFields'
import {
  autoMap, blankRow, cleanRow, csvToRows, EXEC_API, filledRows, LIST_BASE_COLUMNS, missingIn, parseCsv, REPEAT_LABEL, TEST_MAX_ROWS, unmappedRequired,
  type ExecMode, type ExecutionRow, type InputRow, type Repeat, type RowIssue,
} from './types'

type SourceKind = 'rows' | 'csv' | 'list'
type ListOption = { id: string; name: string; row_count?: number; mapping?: Record<string, string> | null }
type Csv = { name: string; headers: string[]; records: Record<string, string>[] }

// i18n-keys: controller.workflows.executions.create.sources.*
const SOURCES: SourceKind[] = ['rows', 'csv', 'list']

/** Drops trailing untouched rows (a spare row at the bottom is not a row of data). */
const trimTrailing = (rows: InputRow[]) => {
  const keep = [...rows]
  while (keep.length > 1 && !filledRows([keep[keep.length - 1]]).length) keep.pop()
  return keep
}

const clipMap = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).filter(([, v]) => v))

/** The new-execution form: a published workflow, its inputs, a test or production size, a source (rows, CSV or list) and a schedule. */
export default function NewExecution({ start, onCreated, onClose }: {
  /** A lead's details from another page: the first row, once a workflow is picked. */
  start?: StartValues | null
  onCreated: (e: ExecutionRow) => void
  onClose: () => void
}) {
  const te = useTranslations('controller.workflows.executions')
  const tc = useTranslations('controller.workflows.executions.create')
  const words = useExecText()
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
  // A person's word per typed number (E.164) not yet cleared for the workflow's advertising call.
  const [ticks, setTicks] = useState<Record<string, DndEvidence>>({})
  const { inputs, subject, error: inputsError } = useInputFields(workflowId || null)
  const ti = useTranslations('controller.workflows.executions.inputs')

  useEffect(() => {
    api<{ workflows: WorkflowItem[] }>(WF_API).then(({ ok, data }) => {
      if (ok) setWorkflows(data.workflows.filter(w => !w.archived_at && (w.published ?? !!w.current_version_id) && (!w.scope || w.scope === 'outreach')))
      else setError(data.error || tc('loadWorkflowsFailed'))
    })
  }, [tc])
  useEffect(() => {
    if (mode !== 'production' || lists.length) return
    api<{ lists: ListOption[] }>('/api/admin/ecom/outreach/lists').then(({ ok, data }) => ok && setLists(data.lists))
  }, [mode, lists.length])

  useEffect(() => {
    if (inputs && start) setRows([startRow(inputs, start)])
  }, [inputs, start])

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
  // Typed rows of a production start: each number must be clear, a test number, or carry the person's tick.
  const typed = !test && kind === 'rows' && source !== 'csv' && !!subject
  const phoneAt = (i: number) => (subject ? normalizePhone(rows[i]?.[subject]) : null)
  const phones = useMemo(() => (typed && subject ? [...new Set(sent.map(r => normalizePhone(r[subject])).filter((p): p is string => !!p))] : []), [typed, subject, sent])
  const dnd = useDndStanding(workflowId, phones, typed)
  const dndPhones = dnd?.advertises ? phones : []
  const dndListed = dndPhones.filter(p => dnd?.numbers[p] === 'dnd').length
  const dndPending = dndPhones.some(p => !dnd?.numbers[p])
  const dndUnticked = dndPhones.filter(p => dnd?.numbers[p] === 'unknown' && !ticks[p]).length
  const setTick = (i: number, e: DndEvidence | undefined) => {
    const p = phoneAt(i)
    if (!p) return
    setTicks(t => {
      const next = { ...t }
      if (e) next[p] = e
      else delete next[p]
      return next
    })
    setConfirm(false)
  }
  const tickFor = (i: number) => {
    const p = phoneAt(i)
    return <DndTick standing={p && dnd?.advertises ? dnd.numbers[p] : undefined} evidence={p ? ticks[p] : undefined} onChange={e => setTick(i, e)} disabled={busy} />
  }

  const problem = (() => {
    if (!workflowId) return tc('problem.pickWorkflow')
    if (!inputs) return tc('problem.loadingInputs')
    const map = kind === 'list' ? listMap : csvMap
    const lacking = unmappedRequired(inputs, map)
    if (kind === 'list') {
      if (!listId) return tc('problem.pickList')
      if (lacking.length) return tc('problem.mapColumn', { names: labelsOf(lacking) })
    } else if (source === 'csv' && !test) {
      if (!csv) return tc('problem.chooseCsv')
      if (lacking.length) return tc('problem.mapColumn', { names: labelsOf(lacking) })
      if (!csvRows.length) return tc('problem.emptyCsv')
      if (rowMissing.length) return tc('problem.rowsLack', { count: rowMissing.length })
    } else {
      if (inputs.length && !filledRows(sent).length) return tc('problem.addRow')
      if (tooMany) return tc('problem.tooMany', { max: TEST_MAX_ROWS })
      if (rowMissing.length) return tc('problem.incomplete', { count: rowMissing.length })
      if (dndListed) return tc('problem.dndListed', { count: dndListed })
      if (dndPending) return tc('problem.dndChecking')
      if (dndUnticked) return tc('problem.dndTick', { count: dndUnticked })
    }
    return later && !at ? tc('problem.pickDate') : null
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
    const said = dndPhones.filter(p => dnd?.numbers[p] === 'unknown' && ticks[p]).map(p => ({ phone: p, evidence: ticks[p] }))
    const { ok, data } = await api<{ execution: ExecutionRow; rows?: RowIssue[]; missing?: string[] }>(EXEC_API, {
      method: 'POST',
      json: { workflowId, mode, source: src, ...(schedule ? { schedule } : {}), ...(test && dry ? { dry: true } : {}), ...(said.length ? { dnd: said } : {}) },
    })
    setBusy(false)
    setConfirm(false)
    if (!ok) {
      setIssues(data.rows ?? [])
      setError(data.error || tc('startFailed'))
      return
    }
    const t = words.startedToast(data.execution, test ? (dry ? te('toast.dryStarted') : te('toast.testStarted')) : te('toast.started'))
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
    setTicks({})
    setConfirm(false)
  }

  return (
    <Card
      title={tc('title')}
      hint={tc('hint')}
      action={<IconButton icon={X} label={tc('close')} onClick={onClose} />}
    >
      <div className="space-y-4 break-words" data-testid="new-execution">
        <p className="rounded-lg border border-border-default bg-surface-secondary px-3 py-2 text-xs text-foreground">
          {tc('sameWay')}
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-xs text-foreground-muted">
            <span className="block">{tc('workflow')}</span>
            <AdminSelect
              ariaLabel={tc('workflow')}
              className="w-full"
              value={workflowId}
              placeholder={workflows ? (workflows.length ? tc('pickPublished') : tc('nonePublished')) : tc('loading')}
              onChange={v => {
                setWorkflowId(v)
                reset()
              }}
              options={(workflows ?? []).map(w => ({ value: w.id, label: w.name }))}
            />
            {start?.business_name && !workflowId && <span className="block">{tc('waiting', { name: start.business_name })}</span>}
          </label>
          <div className="space-y-1 text-xs text-foreground-muted">
            {tc('size')}
            <div>
              <SegmentedControl ariaLabel={tc('modeAria')} value={mode} onChange={pickMode} options={[{ value: 'test', label: tc('testSize') }, { value: 'production', label: tc('productionSize') }]} />
            </div>
          </div>
        </div>

        {test && (
          <div>
            <div className="flex min-h-8 items-center">
              <Toggle label={tc('dry')} checked={dry} onChange={setDry} disabled={busy} />
            </div>
            <p className="text-xs text-foreground-muted">{tc('dryHelp')}</p>
          </div>
        )}

        {inputsError && <p className="text-sm text-red-600 dark:text-red-400">{inputsError}</p>}
        {workflowId && !inputs && !inputsError && <div className="h-24 animate-pulse rounded-lg bg-surface-secondary" />}

        {inputs && (
          <>
            {!test && (
              <SegmentedControl
                ariaLabel={tc('sourceAria')}
                value={source}
                onChange={s => {
                  setSource(s)
                  setConfirm(false)
                }}
                options={SOURCES.map(v => ({ value: v, label: tc(`sources.${v}`) }))}
              />
            )}

            {!inputs.length && kind === 'rows' && <p className="text-sm text-foreground-muted">{tc('noInputs')}</p>}

            {source === 'csv' && !test && (
              <div className="space-y-3">
                <div className="space-y-1 text-xs text-foreground-muted">
                  <p>{tc('csvHelp')}</p>
                  {/* The flex parent lets a long file name truncate. */}
                  <div className="flex min-w-0">
                    <FileButton aria-label={tc('csvAria')} label={tc('chooseCsv')} accept=".csv,text/csv" showName disabled={busy} onFile={onFile} />
                  </div>
                </div>
                {csv && (
                  <>
                    <p className="text-xs text-foreground-muted">{tc('csvRead', { name: csv.name, count: csv.records.length })}</p>
                    <ColumnMapping inputs={inputs} columns={csv.headers} mapping={csvMap} onChange={setCsvMap} disabled={busy} />
                  </>
                )}
              </div>
            )}

            {kind === 'list' ? (
              <div className="space-y-3 text-xs text-foreground-muted">
                <label className="block space-y-1">
                  <span className="block">{tc('list')}</span>
                  <AdminSelect
                    ariaLabel={tc('list')}
                    className="w-full sm:w-96"
                    value={listId}
                    placeholder={lists.length ? tc('pickList') : tc('noLists')}
                    onChange={v => {
                      setListId(v)
                      setConfirm(false)
                    }}
                    options={lists.map(l => ({ value: l.id, label: l.row_count !== undefined ? `${l.name} (${l.row_count})` : l.name }))}
                  />
                </label>
                {listId && (
                  <>
                    <p>{tc('eachInput')}</p>
                    <ColumnMapping inputs={inputs} columns={listColumns} mapping={listMap} onChange={m => { setListMap(m); setConfirm(false) }} disabled={busy} />
                  </>
                )}
              </div>
            ) : (
              source !== 'csv' || test ? (
                // A workflow that lays its inputs out (headings, a boxed one) shows one lead as that form; a second row, or no
                // layout, is the table.
                rows.length === 1 && inputs.some(i => i.group || i.highlight) ? (
                  <div className="space-y-3">
                    <InputsForm inputs={inputs} row={rows[0]} subject={subject} onChange={r => { setRows([r]); setConfirm(false) }} issue={issues.find(x => x.row === 0)} disabled={busy} below={tickFor(0)} />
                    <button type="button" className={btnGhost} disabled={busy} onClick={() => setRows([...rows, blankRow()])}>
                      <Plus size={14} aria-hidden /> {ti('addRow')}
                    </button>
                  </div>
                ) : (
                  <InputsGrid inputs={inputs} rows={rows} onChange={r => { setRows(r); setConfirm(false) }} maxRows={test ? TEST_MAX_ROWS : undefined} issues={issues} disabled={busy} subject={subject} below={tickFor} />
                )
              ) : null
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1 text-xs text-foreground-muted">
                {tc('when')}
                <div>
                  <SegmentedControl ariaLabel={tc('scheduleAria')} value={later ? 'later' : 'now'} onChange={v => setLater(v === 'later')} options={[{ value: 'now', label: tc('now') }, { value: 'later', label: tc('atTime') }]} />
                </div>
              </div>
              {later && (
                <label className="block space-y-1 text-xs text-foreground-muted">
                  <span className="block">{tc('dateTime')}</span>
                  <DateTimePicker placeholder={tc('startAtAria')} value={at} onChange={setAt} />
                </label>
              )}
              {!test && (
                <label className="block space-y-1 text-xs text-foreground-muted">
                  <span className="block">{tc('repeat')}</span>
                  <AdminSelect ariaLabel={tc('repeat')} className="w-full" value={repeat} onChange={v => setRepeat(v as Repeat)} options={(Object.keys(REPEAT_LABEL) as Repeat[]).map(r => ({ value: r, label: words.repeat(r) }))} />
                </label>
              )}
            </div>
          </>
        )}

        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        {issues.some(x => x.error && source === 'csv') && (
          <ul className="space-y-0.5 text-xs text-red-600 dark:text-red-400" data-testid="row-issues">
            {issues.filter(x => x.error).map(x => (
              <li key={x.row}>{tc('rowError', { number: x.row + 1, error: x.error! })}</li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={btnPrimary} disabled={!!problem || busy} onClick={submit}>
            {busy ? tc('starting') : test ? tc('startTest') : confirm ? tc('confirmProduction') : tc('startProduction')}
          </button>
          {confirm && !busy && (
            <button type="button" className={btnGhost} onClick={() => setConfirm(false)}>
              {tc('back')}
            </button>
          )}
          {problem && <p className="min-w-0 text-xs text-foreground-muted">{problem}</p>}
          {confirm && !problem && <p className="min-w-0 text-xs text-amber-700 dark:text-amber-400">{kind === 'list' ? tc('wholeList') : tc('forRows', { count: sent.length })} {tc('realGoOut')}</p>}
        </div>
      </div>
    </Card>
  )
}
