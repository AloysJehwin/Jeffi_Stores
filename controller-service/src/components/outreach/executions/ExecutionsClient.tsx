'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Eye, ExternalLink, Plus, RefreshCw, Settings } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, Table, type Col } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { ListBusy } from '@/components/admin/kit/list-busy'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { takeStartValues, type StartValues } from '@controller/lib/outreach/shops/start-form'
import { executionPath, WF_API, type WorkflowItem } from '../workflows/types'
import ExecutionDetail from './ExecutionDetail'
import ExecutionSettings from './ExecutionSettings'
import NewExecution from './NewExecution'
import { useRunText } from '../runs/run-text'
import { useExecText } from './exec-text'
import { EXEC_API, EXEC_STATUS_LABEL, EXEC_STATUS_TONE, isActiveExec, type ExecutionRow, type ExecStatus } from './types'

const PAGE = 100
const STATUSES = Object.keys(EXEC_STATUS_LABEL) as ExecStatus[]

/** The Executions tab: every execution with its progress, a new-execution form, the settings panel, and one execution opened below. */
export default function ExecutionsClient() {
  const te = useTranslations('controller.workflows.executions')
  const rt = useRunText()
  const words = useExecText()
  const canWrite = useCanWrite('ecom_outreach:write')
  const [rows, setRows] = useState<ExecutionRow[] | null>(null)
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([])
  const [workflowId, setWorkflowId] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [panel, setPanel] = useState<'new' | 'settings' | null>(null)
  const [start, setStart] = useState<StartValues | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)

  const query = useCallback((before?: string) => {
    const qs = new URLSearchParams({ limit: String(PAGE) })
    if (workflowId) qs.set('workflowId', workflowId)
    if (status) qs.set('status', status)
    if (before) qs.set('before', before)
    return `${EXEC_API}?${qs}`
  }, [workflowId, status])
  // The filter the rows belong to: an answer for an older one is dropped.
  const live = useRef(query)
  // A refresh reloads the first page and keeps the pages loaded below it.
  const load = useCallback(async () => {
    const { ok, data } = await api<{ executions: ExecutionRow[] }>(query())
    if (live.current !== query) return
    if (!ok) return setError(data.error || te('loadFailed'))
    setError(null)
    setRows(prev => {
      const fresh = new Set(data.executions.map(x => x.id))
      const tail = prev && prev.length > PAGE ? prev.slice(PAGE).filter(x => !fresh.has(x.id)) : []
      return [...data.executions, ...tail]
    })
    setMore(m => (m || data.executions.length >= PAGE))
  }, [query, te])
  useEffect(() => {
    live.current = query
    setRows(null)
    setMore(false)
  }, [query])
  const anyActive = !!rows?.some(r => isActiveExec(r.status))
  useEffect(() => {
    load()
    const t = setInterval(() => {
      if (!document.hidden) load()
    }, anyActive ? 5000 : 30000)
    return () => clearInterval(t)
  }, [load, anyActive])
  async function loadMore() {
    const last = rows?.[rows.length - 1]
    if (!last) return
    setLoadingMore(true)
    const { ok, data } = await api<{ executions: ExecutionRow[] }>(query(last.createdAt))
    setLoadingMore(false)
    if (live.current !== query) return
    if (!ok) return setError(data.error || te('loadMoreFailed'))
    setRows(prev => [...(prev ?? []), ...data.executions])
    setMore(data.executions.length >= PAGE)
  }
  useEffect(() => {
    api<{ workflows: WorkflowItem[] }>(WF_API).then(({ ok, data }) => ok && setWorkflows(data.workflows.filter(w => !w.archived_at && (!w.scope || w.scope === 'outreach'))))
  }, [])

  // A lead another page handed over ("Start a call" in the shop list) opens the form with its details.
  useEffect(() => {
    if (!canWrite) return
    const given = takeStartValues()
    if (!given) return
    setStart(given)
    setPanel('new')
  }, [canWrite])
  const closeNew = () => {
    setPanel(null)
    setStart(null)
  }

  const cols: Col<ExecutionRow>[] = [
    {
      key: 'workflow',
      label: te('columns.workflow'),
      sort: r => r.workflowName,
      render: r => (
        <button type="button" className="text-start text-sm font-medium text-foreground hover:underline" onClick={() => setOpenId(r.id)}>
          {r.workflowName} {r.version != null && <span className="text-xs font-normal text-foreground-muted">{`v${r.version}`}</span>}
        </button>
      ),
    },
    { key: 'mode', label: te('columns.mode'), sort: r => r.mode, render: r => <span className="inline-flex flex-wrap gap-1"><Badge tone={r.mode === 'test' ? 'amber' : 'blue'}>{r.mode === 'test' ? te('test') : te('production')}</Badge>{r.dry && <Badge tone="muted">{te('dryRun')}</Badge>}</span> },
    { key: 'status', label: te('columns.status'), sort: r => r.status, render: r => <Badge tone={EXEC_STATUS_TONE[r.status]}>{words.status(r.status)}</Badge> },
    { key: 'source', label: te('columns.source'), render: r => (r.source.kind === 'list' ? r.source.listName ?? te('list') : te('rows', { count: r.total })) },
    {
      key: 'progress',
      label: te('columns.progress'),
      render: r => {
        // `started` counts every subject tried; those that could not start never got a run.
        const skipped = r.skippedCount ?? 0
        const extra = [r.counts.cancelled ? te('countsCancelled', { count: r.counts.cancelled }) : null, skipped ? te('detail.couldNotStart', { count: skipped }) : null].filter(Boolean)
        return (
          <span className="block">
            <span className="block text-sm text-foreground">{te('startedOf', { started: Math.max(0, r.started - skipped), total: r.total })}</span>
            <span className="block text-xs text-foreground-muted">{te('counts', { running: r.counts.running, waiting: r.counts.waiting, completed: r.counts.completed, failed: r.counts.failed })}</span>
            {extra.length > 0 && <span className="block text-xs text-foreground-muted">{extra.join(' · ')}</span>}
          </span>
        )
      },
    },
    {
      key: 'scheduled',
      label: te('columns.scheduled'),
      sort: r => r.scheduledAt ?? '',
      render: r => {
        const rep = r.repeat && r.repeat !== 'none' ? words.repeat(r.repeat) : null
        // Due when it was made (within a minute) and not repeating: it started right away.
        const now = !r.scheduledAt || Math.abs(Date.parse(r.scheduledAt) - Date.parse(r.createdAt)) <= 60_000
        return now && !rep ? te('now') : [r.scheduledAt ? rt.when(r.scheduledAt) : null, rep].filter(Boolean).join(' · ')
      },
    },
    { key: 'by', label: te('columns.startedBy'), render: r => r.createdBy ?? '-' },
    { key: 'when', label: te('columns.when'), sort: r => r.createdAt, render: r => rt.when(r.createdAt) },
    {
      key: 'open',
      label: '',
      render: r => (
        <span className="flex items-center justify-end gap-1">
          <IconButton icon={Eye} label={te('open')} onClick={() => setOpenId(r.id)} />
          <IconButton icon={ExternalLink} label={te('openPage')} href={executionPath(r.id)} />
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      {panel === 'settings' && <ExecutionSettings onClose={() => setPanel(null)} />}
      {panel === 'new' && canWrite && (
        <NewExecution
          start={start}
          onClose={closeNew}
          onCreated={e => {
            closeNew()
            setOpenId(e.id)
            load()
          }}
        />
      )}
      {openId && <ExecutionDetail key={openId} executionId={openId} onClose={() => setOpenId(null)} onChanged={load} onOpen={id => { setOpenId(id); load() }} />}

      <Card
        title={te('title')}
        hint={te('hint')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <AdminSelect ariaLabel={te('filterWorkflow')} className="w-48" value={workflowId} onChange={setWorkflowId} options={[{ value: '', label: te('allWorkflows') }, ...workflows.map(w => ({ value: w.id, label: w.name }))]} />
            <AdminSelect ariaLabel={te('filterStatus')} className="w-40" value={status} onChange={setStatus} options={[{ value: '', label: te('allStatuses') }, ...STATUSES.map(s => ({ value: s, label: words.status(s) }))]} />
            <IconButton icon={RefreshCw} label={te('refresh')} onClick={load} />
            <IconButton icon={Settings} label={te('settingsButton')} onClick={() => setPanel(p => (p === 'settings' ? null : 'settings'))} />
            {canWrite && <IconButton icon={Plus} label={te('newExecution')} onClick={() => setPanel(p => (p === 'new' ? null : 'new'))} />}
          </div>
        }
      >
        <ListBusy nav={false} busy={!rows && !error} dim={false}>
          {/* A failed reload keeps the rows (and the scroll) on screen. */}
          {error && <p className={`break-words text-red-600 dark:text-red-400 ${rows ? 'mb-2 text-xs' : 'text-sm'}`}>{error}</p>}
          {!rows ? (
            !error && <div className="h-24 animate-pulse rounded-lg bg-surface-secondary" />
          ) : (
            <>
              <Table rows={rows} cols={cols} rowKey={r => r.id} empty={te('empty')} noun={te('noun')} />
              {more && (
                <div className="mt-3 flex justify-center">
                  <button type="button" className={btnGhost} disabled={loadingMore} onClick={loadMore}>{loadingMore ? te('loading') : te('loadMore')}</button>
                </div>
              )}
            </>
          )}
        </ListBusy>
      </Card>
    </div>
  )
}
