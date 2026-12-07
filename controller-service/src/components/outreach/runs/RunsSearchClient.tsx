'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, RefreshCw, Search, TriangleAlert, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api, Badge } from '@/components/admin/kit/core'
import { TextInput } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import DatePicker from '@/components/ui/DatePicker'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { RUN_SOURCES, RUN_STATUSES } from '@controller/lib/outreach/workflows/types'
import { withPhone } from '@controller/app/(controller)/controller/workflows/shared'
import { RUN_STATUS_TONE, runPath, WF_API, type RunSearchRow, type WorkflowItem } from '../workflows/types'
import BulkBar from './BulkBar'
import TopFailures from './TopFailures'
import { useRunText } from './run-text'

const PAGE = 50
// `label` is a key under runs.search.
// i18n-keys: controller.workflows.runs.search.*
const TEST_OPTIONS = [{ value: '', label: 'testAndProduction' }, { value: '1', label: 'testOnly' }, { value: '0', label: 'productionOnly' }]
const DRY_OPTIONS = [{ value: '', label: 'dryAndReal' }, { value: '1', label: 'dryOnly' }, { value: '0', label: 'realOnly' }]
const MAX_META_COLUMNS = 4
const startOfDay = (d: string) => new Date(`${d}T00:00:00`).toISOString()
const endOfDay = (d: string) => new Date(`${d}T23:59:59.999`).toISOString()

/** The Runs tab: every run of every workflow, filterable, newest first, loaded by cursor. */
export default function RunsSearchClient({ executionId: execFromUrl }: { executionId?: string } = {}) {
  const tr = useTranslations('controller.workflows.runs')
  const rt = useRunText()
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([])
  const [workflowId, setWorkflowId] = useState('')
  const [wfText, setWfText] = useState('')
  const [wfOpen, setWfOpen] = useState(false)
  const [status, setStatus] = useState('')
  const [source, setSource] = useState('')
  const [test, setTest] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [dry, setDry] = useState('')
  const [tag, setTag] = useState('')
  const [node, setNode] = useState('')
  const [metaText, setMetaText] = useState('')
  const [fail, setFail] = useState<{ node: string; code: string } | null>(null)
  const [executionId, setExecutionId] = useState(execFromUrl ?? '')
  const [showFailures, setShowFailures] = useState(false)
  const [qText, setQText] = useState('')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<RunSearchRow[] | null>(null)
  const [more, setMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)

  useEffect(() => {
    api<{ workflows: WorkflowItem[] }>(WF_API).then(({ ok, data }) => ok && setWorkflows(data.workflows.filter(w => !w.archived_at && (!w.scope || w.scope === 'outreach'))))
  }, [])
  useEffect(() => {
    const t = setTimeout(() => setQ(qText.trim()), 300)
    return () => clearTimeout(t)
  }, [qText])

  // meta filter: "key=value" (or just "key" for any run that saved the key)
  const meta = useMemo(() => {
    const [k, ...v] = metaText.split('=')
    return k.trim() ? { key: k.trim(), value: v.join('=').trim() } : null
  }, [metaText])
  // The filter as the API names it; the bulk bar sends the same.
  const filters = useMemo(() => {
    const f: Record<string, string> = {}
    if (workflowId) f.workflowId = workflowId
    if (executionId) f.executionId = executionId
    if (status) f.status = status
    if (source) f.source = source
    if (test) f.test = test
    if (dry) f.dry = dry
    if (from) f.from = startOfDay(from)
    if (to) f.to = endOfDay(to)
    if (q) f.q = q
    if (tag.trim()) f.tag = tag.trim()
    if (node.trim()) f.node = node.trim()
    if (fail) {
      f.failedNode = fail.node
      f.errorCode = fail.code
    }
    return f
  }, [workflowId, executionId, status, source, test, dry, from, to, q, tag, node, fail])

  const query = useCallback(
    (before?: string) => {
      const p = new URLSearchParams({ limit: String(PAGE), ...filters })
      if (meta) p.set(`meta.${meta.key}`, meta.value)
      if (before) p.set('before', before)
      return `${WF_API}/runs?${p}`
    },
    [filters, meta],
  )

  const load = useCallback(async () => {
    const id = ++seq.current
    const { ok, data } = await api<{ runs: RunSearchRow[] }>(query())
    if (id !== seq.current) return
    if (!ok) return setError(data.error || tr('loadFailed'))
    setError(null)
    setRows(data.runs)
    setMore(data.runs.length >= PAGE)
  }, [query, tr])
  useEffect(() => {
    setRows(null)
    load()
  }, [load])

  async function loadMore() {
    const last = rows?.[rows.length - 1]
    if (!last) return
    setLoadingMore(true)
    const id = seq.current
    const { ok, data } = await api<{ runs: RunSearchRow[] }>(query(last.started_at))
    setLoadingMore(false)
    if (id !== seq.current) return
    if (!ok) return setError(data.error || tr('search.loadMoreFailed'))
    setRows(r => [...(r ?? []), ...data.runs])
    setMore(data.runs.length >= PAGE)
  }

  const metaKeys = useMemo(() => [...new Set((rows ?? []).flatMap(r => Object.keys(r.meta ?? {})))].slice(0, MAX_META_COLUMNS), [rows])

  const matches = useMemo(() => {
    const t = wfText.trim().toLowerCase()
    return workflows.filter(w => !t || w.name.toLowerCase().includes(t))
  }, [workflows, wfText])
  const pick = (w: WorkflowItem | null) => {
    setWorkflowId(w?.id ?? '')
    setWfText(w?.name ?? '')
    setWfOpen(false)
  }

  const duration = (r: RunSearchRow) => {
    const end = r.finished_at ? new Date(r.finished_at).getTime() : null
    if (end === null) return '-'
    const s = Math.max(0, Math.round((end - new Date(r.started_at).getTime()) / 1000))
    if (s < 60) return tr('duration.seconds', { seconds: s })
    return s < 3600 ? tr('duration.minutes', { minutes: Math.floor(s / 60), seconds: s % 60 }) : tr('duration.hours', { hours: Math.floor(s / 3600), minutes: Math.floor((s % 3600) / 60) })
  }
  const ago = (iso: string) => {
    const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
    if (s < 60) return tr('ago.justNow')
    return s < 3600 ? tr('ago.minutes', { count: Math.floor(s / 60) }) : s < 86400 ? tr('ago.hours', { count: Math.floor(s / 3600) }) : tr('ago.days', { count: Math.floor(s / 86400) })
  }
  const headers: { key: string; label: string; right?: boolean }[] = [
    { key: 'started', label: tr('columns.started') },
    { key: 'workflow', label: tr('columns.workflow') },
    { key: 'subject', label: tr('columns.subject') },
    { key: 'status', label: tr('columns.status') },
    { key: 'outcome', label: tr('columns.outcomeError') },
    ...metaKeys.map(k => ({ key: `meta.${k}`, label: k })),
    { key: 'source', label: tr('columns.source') },
    { key: 'steps', label: tr('columns.steps'), right: true },
    { key: 'duration', label: tr('columns.duration'), right: true },
    { key: 'actions', label: '' },
  ]

  return (
    <Card title={tr('title')} hint={tr('search.hint')} action={<span className="flex items-center gap-1"><IconButton icon={TriangleAlert} label={showFailures ? tr('search.hideTopFailures') : tr('search.topFailures')} onClick={() => setShowFailures(v => !v)} /><IconButton icon={RefreshCw} label={tr('refresh')} onClick={load} /></span>}>
      {showFailures && (
        <TopFailures
          onFilter={g => {
            setWorkflowId(g.workflowId)
            setWfText(g.workflowName)
            setStatus('failed')
            setFail(g.nodeId ? { node: g.nodeId, code: g.code } : null)
          }}
        />
      )}
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <div className="relative w-56">
          <TextInput
            aria-label={tr('search.workflowAria')}
            className="pr-8"
            placeholder={tr('search.allWorkflows')}
            value={wfText}
            onFocus={() => setWfOpen(true)}
            onBlur={() => setTimeout(() => setWfOpen(false), 150)}
            onChange={e => {
              setWfText(e.target.value)
              setWorkflowId('')
              setWfOpen(true)
            }}
          />
          {(wfText || workflowId) && (
            <button type="button" aria-label={tr('search.clearWorkflow')} className="absolute right-2 top-1/2 -translate-y-1/2 text-foreground-muted hover:text-foreground" onMouseDown={e => e.preventDefault()} onClick={() => pick(null)}>
              <X className="h-4 w-4" />
            </button>
          )}
          {wfOpen && (
            <ul role="listbox" className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg">
              {matches.length ? (
                matches.map(w => (
                  <li key={w.id} role="option" aria-selected={w.id === workflowId} className="cursor-pointer break-words px-3 py-1.5 text-sm text-foreground hover:bg-surface-secondary" onMouseDown={e => e.preventDefault()} onClick={() => pick(w)}>
                    {w.name}
                  </li>
                ))
              ) : (
                <li className="px-3 py-1.5 text-sm text-foreground-muted">{tr('search.noWorkflowMatches')}</li>
              )}
            </ul>
          )}
        </div>
        <AdminSelect ariaLabel={tr('search.statusAria')} className="w-36" value={status} onChange={setStatus} options={[{ value: '', label: tr('search.allStatuses') }, ...RUN_STATUSES.map(s => ({ value: s, label: rt.statusName(s) }))]} />
        <AdminSelect ariaLabel={tr('search.sourceAria')} className="w-36" value={source} onChange={setSource} options={[{ value: '', label: tr('search.allSources') }, ...RUN_SOURCES.map(s => ({ value: s, label: rt.sourceName(s) }))]} />
        <AdminSelect ariaLabel={tr('search.testAria')} className="w-44" value={test} onChange={setTest} options={TEST_OPTIONS.map(o => ({ value: o.value, label: tr(`search.${o.label}`) }))} />
        <DatePicker aria-label={tr('search.from')} placeholder={tr('search.from')} className="w-40" clearable value={from} max={to || undefined} onChange={setFrom} />
        <DatePicker aria-label={tr('search.to')} placeholder={tr('search.to')} className="w-40" clearable value={to} min={from || undefined} onChange={setTo} />
        <AdminSelect ariaLabel={tr('search.dryAria')} className="w-36" value={dry} onChange={setDry} options={DRY_OPTIONS.map(o => ({ value: o.value, label: tr(`search.${o.label}`) }))} />
        <TextInput aria-label={tr('search.tag')} className="w-32" placeholder={tr('search.tag')} value={tag} onChange={e => setTag(e.target.value)} />
        <TextInput aria-label={tr('search.nodeReachedAria')} className="w-36" placeholder={tr('search.nodeReachedPlaceholder')} value={node} onChange={e => setNode(e.target.value)} />
        <TextInput aria-label={tr('search.runDataAria')} className="w-40" placeholder={tr('search.runDataPlaceholder')} value={metaText} onChange={e => setMetaText(e.target.value)} />
        <div className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
          <TextInput aria-label={tr('search.searchAria')} className="pl-8" placeholder={tr('search.searchPlaceholder')} value={qText} onChange={e => setQText(e.target.value)} />
        </div>
      </div>

      {executionId && (
        <p className="mb-2 break-words text-sm text-foreground-muted">
          {tr.rich('search.ofExecution', { id: executionId.slice(0, 8), mono: c => <span className="font-mono">{c}</span> })}{' '}
          <button type="button" className="underline" onClick={() => setExecutionId('')}>{tr('search.clear')}</button>
        </p>
      )}
      {fail && (
        <p className="mb-2 break-words text-sm text-foreground-muted">
          {tr.rich('search.failedAt', { node: fail.node, code: fail.code, mono: c => <span className="font-mono">{c}</span> })}{' '}
          <button type="button" className="underline" onClick={() => setFail(null)}>{tr('search.clear')}</button>
        </p>
      )}
      <div className="mb-3"><BulkBar filters={filters} meta={meta} /></div>

      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>
      ) : !rows ? (
        <div className="h-24 animate-pulse rounded-lg bg-surface-secondary" />
      ) : !rows.length ? (
        <p className="py-6 text-center text-sm text-foreground-muted">{tr('search.noMatch')}</p>
      ) : (
        <div className="min-w-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border-default text-left text-xs text-foreground-muted">
                  {headers.map(h => (
                    <th key={h.key} className={`whitespace-nowrap px-2 py-2 font-medium ${h.right ? 'text-right' : ''}`}>{h.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} className="border-b border-border-default/60 last:border-0 hover:bg-surface-secondary">
                    <td className="whitespace-nowrap px-2 py-2" title={rt.when(r.started_at)}>
                      <Link href={runPath(r.id)} className="text-foreground hover:underline">{ago(r.started_at)}</Link>
                    </td>
                    <td className="min-w-[8rem] break-words px-2 py-2">{r.workflow_name}</td>
                    <td className="whitespace-nowrap px-2 py-2">{withPhone(r.contact?.name ?? r.subject?.label, r.contact?.phone) || '-'}</td>
                    <td className="whitespace-nowrap px-2 py-2">
                      <span className="inline-flex gap-1">
                        <Badge tone={RUN_STATUS_TONE[r.status] ?? 'muted'}>{rt.status(r.status)}</Badge>
                        {r.is_test && <Badge tone="amber">{tr('test')}</Badge>}
                        {r.is_dry && <Badge tone="amber">{tr('dry')}</Badge>}
                        {r.annotation?.tags?.map(t => <Badge key={t} tone="blue">{t}</Badge>)}
                      </span>
                    </td>
                    <td className="max-w-xs truncate px-2 py-2" title={r.error ?? r.outcome ?? undefined}>
                      {r.error ? <span className="text-red-600 dark:text-red-400">{r.error}</span> : r.outcome ?? '-'}
                    </td>
                    {metaKeys.map(k => <td key={k} className="max-w-40 truncate px-2 py-2" title={r.meta?.[k]}>{r.meta?.[k] ?? '-'}</td>)}
                    <td className="whitespace-nowrap px-2 py-2">{rt.source(r.source)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.steps}</td>
                    <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{duration(r)}</td>
                    <td className="px-2 py-2 text-right"><IconButton icon={ExternalLink} label={tr('openRun')} href={runPath(r.id)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {more && (
            <div className="mt-3 flex justify-center">
              <button type="button" className="inline-flex h-control items-center rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50" disabled={loadingMore} onClick={loadMore}>
                {loadingMore ? tr('search.loading') : tr('search.loadMore')}
              </button>
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
