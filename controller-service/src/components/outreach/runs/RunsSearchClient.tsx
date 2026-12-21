'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { ExternalLink, RefreshCw, TriangleAlert } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { FilterField } from '@jeffi/list-filters/client'
import { api, Badge } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { ListBusy, useListNav } from '@/components/admin/kit/list-busy'
import { ListFilters } from '@/components/admin/kit/list-filters'
import IconButton from '@/components/ui/IconButton'
import { RUN_SOURCES, RUN_STATUSES } from '@controller/lib/outreach/workflows/types'
import { withPhone } from '@controller/app/(controller)/controller/workflows/shared'
import { RUN_STATUS_TONE, runPath, WF_API, type RunSearchRow, type WorkflowItem } from '../workflows/types'
import BulkBar from './BulkBar'
import TopFailures from './TopFailures'
import { useRunText } from './run-text'

const PAGE = 50
const MAX_META_COLUMNS = 4
// URL params passed to the runs API as they are.
const PLAIN = ['workflowId', 'status', 'source', 'test', 'dry', 'q', 'tag', 'node'] as const
const UUID = /^[0-9a-f-]{36}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/
const startOfDay = (d: string) => new Date(`${d}T00:00:00`).toISOString()
const endOfDay = (d: string) => new Date(`${d}T23:59:59.999`).toISOString()

/** The Runs tab: every run of every workflow, newest first, loaded by cursor. Filters use the shared list bar and live in the URL. */
export default function RunsSearchClient() {
  const tr = useTranslations('controller.workflows.runs')
  const rt = useRunText()
  const sp = useSearchParams()
  const router = useListNav()
  const pathname = usePathname()
  const url = sp?.toString() ?? ''
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([])
  const [fail, setFail] = useState<{ node: string; code: string } | null>(null)
  const [showFailures, setShowFailures] = useState(false)
  const [rows, setRows] = useState<RunSearchRow[] | null>(null)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)

  useEffect(() => {
    api<{ workflows: WorkflowItem[] }>(WF_API).then(({ ok, data }) => ok && setWorkflows(data.workflows.filter(w => !w.archived_at && (!w.scope || w.scope === 'outreach'))))
  }, [])

  const fields = useMemo<FilterField[]>(
    () => [
      { name: 'workflowId', label: tr('search.workflowAria'), type: 'select', quick: true, options: workflows.map(w => ({ value: w.id, label: w.name })) },
      { name: 'status', label: tr('search.statusAria'), type: 'select', quick: true, options: RUN_STATUSES.map(s => ({ value: s, label: rt.statusName(s) })) },
      { name: 'source', label: tr('search.sourceAria'), type: 'select', quick: true, options: RUN_SOURCES.map(s => ({ value: s, label: rt.sourceName(s) })) },
      { name: ['from', 'to'], label: tr('columns.started'), type: 'date-range' },
      { name: 'test', label: tr('search.testAria'), type: 'select', options: [{ value: '1', label: tr('search.testOnly') }, { value: '0', label: tr('search.productionOnly') }] },
      { name: 'dry', label: tr('search.dryAria'), type: 'select', options: [{ value: '1', label: tr('search.dryOnly') }, { value: '0', label: tr('search.realOnly') }] },
      { name: 'tag', label: tr('search.tag'), type: 'text' },
      { name: 'node', label: tr('search.nodeReachedAria'), type: 'text', placeholder: tr('search.nodeReachedPlaceholder') },
      { name: 'meta', label: tr('search.runDataAria'), type: 'text', placeholder: tr('search.runDataPlaceholder') },
    ],
    [workflows, tr, rt],
  )

  const params = useMemo(() => new URLSearchParams(url), [url])
  const executionId = UUID.test(params.get('executionId') ?? '') ? (params.get('executionId') as string) : ''
  // meta filter: "key=value" (or just "key" for any run that saved the key)
  const meta = useMemo(() => {
    const [k, ...v] = (params.get('meta') ?? '').split('=')
    return k.trim() ? { key: k.trim(), value: v.join('=').trim() } : null
  }, [params])
  // The filter as the API names it; the bulk bar sends the same.
  const filters = useMemo(() => {
    const f: Record<string, string> = {}
    for (const k of PLAIN) {
      const v = params.get(k)?.trim()
      if (v) f[k] = v
    }
    if (executionId) f.executionId = executionId
    const from = params.get('from') ?? ''
    const to = params.get('to') ?? ''
    if (DAY.test(from)) f.from = startOfDay(from)
    if (DAY.test(to)) f.to = endOfDay(to)
    if (fail) {
      f.failedNode = fail.node
      f.errorCode = fail.code
    }
    return f
  }, [params, executionId, fail])

  const setParams = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(url)
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v)
      else p.delete(k)
    }
    if (!p.get('tab')) p.set('tab', 'runs')
    router.push(`${pathname}?${p}`, { scroll: false })
  }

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
    setLoading(true)
    const { ok, data } = await api<{ runs: RunSearchRow[] }>(query())
    if (id !== seq.current) return
    setLoading(false)
    if (!ok) return setError(data.error || tr('loadFailed'))
    setError(null)
    setRows(data.runs)
    setMore(data.runs.length >= PAGE)
  }, [query, tr])
  // A new filter keeps the old rows on screen, dimmed, until its own answer.
  useEffect(() => {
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
    <div className="space-y-4">
      <ListFilters entity="outreach.runs" fields={fields} search={{ placeholder: tr('search.searchPlaceholder'), param: 'q' }} noun={tr('noun')} tab="runs" views={false} />
      <Card
        title={tr('title')}
        hint={tr('search.hint')}
        action={
          <span className="flex items-center gap-1">
            <IconButton icon={TriangleAlert} label={showFailures ? tr('search.hideTopFailures') : tr('search.topFailures')} onClick={() => setShowFailures(v => !v)} />
            <IconButton icon={RefreshCw} label={tr('refresh')} onClick={load} />
          </span>
        }
      >
        {showFailures && (
          <TopFailures
            onFilter={g => {
              setParams({ workflowId: g.workflowId, status: 'failed' })
              setFail(g.nodeId ? { node: g.nodeId, code: g.code } : null)
            }}
          />
        )}
        {executionId && (
          <p className="mb-2 break-words text-sm text-foreground-muted">
            {tr.rich('search.ofExecution', { id: executionId.slice(0, 8), mono: c => <span className="font-mono">{c}</span> })}{' '}
            <button type="button" className="underline" onClick={() => setParams({ executionId: null })}>{tr('search.clear')}</button>
          </p>
        )}
        {fail && (
          <p className="mb-2 break-words text-sm text-foreground-muted">
            {tr.rich('search.failedAt', { node: fail.node, code: fail.code, mono: c => <span className="font-mono">{c}</span> })}{' '}
            <button type="button" className="underline" onClick={() => setFail(null)}>{tr('search.clear')}</button>
          </p>
        )}
        <div className="mb-3"><BulkBar filters={filters} meta={meta} /></div>

        <ListBusy busy={loading} dim={!!rows}>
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
                  <button type="button" className="inline-flex h-control items-center rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50" disabled={loadingMore || loading} onClick={loadMore}>
                    {loadingMore ? tr('search.loading') : tr('search.loadMore')}
                  </button>
                </div>
              )}
            </div>
          )}
        </ListBusy>
      </Card>
    </div>
  )
}
