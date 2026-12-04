'use client'

import { useCallback, useEffect, useState } from 'react'
import { Eye, ExternalLink, Plus, RefreshCw, Settings } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, Table, when, type Col } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { executionPath, WF_API, type WorkflowItem } from '../workflows/types'
import ExecutionDetail from './ExecutionDetail'
import ExecutionSettings from './ExecutionSettings'
import NewExecution from './NewExecution'
import { EXEC_API, EXEC_STATUS_LABEL, EXEC_STATUS_TONE, isActiveExec, REPEAT_LABEL, type ExecutionRow, type ExecStatus } from './types'

const PAGE = 100
const STATUS_FILTERS = [{ value: '', label: 'All statuses' }, ...(Object.keys(EXEC_STATUS_LABEL) as ExecStatus[]).map(s => ({ value: s, label: EXEC_STATUS_LABEL[s] }))]

/** The Executions tab: every execution with its progress, a new-execution form, the settings panel, and one execution opened below. */
export default function ExecutionsClient() {
  const canWrite = useCanWrite('ecom_outreach:write')
  const [rows, setRows] = useState<ExecutionRow[] | null>(null)
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([])
  const [workflowId, setWorkflowId] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [panel, setPanel] = useState<'new' | 'settings' | null>(null)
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
  // A refresh reloads the first page and keeps the pages loaded below it.
  const load = useCallback(async () => {
    const { ok, data } = await api<{ executions: ExecutionRow[] }>(query())
    if (!ok) return setError(data.error || 'Could not load the executions')
    setError(null)
    setRows(prev => {
      const fresh = new Set(data.executions.map(x => x.id))
      const tail = prev && prev.length > PAGE ? prev.slice(PAGE).filter(x => !fresh.has(x.id)) : []
      return [...data.executions, ...tail]
    })
    setMore(m => (m || data.executions.length >= PAGE))
  }, [query])
  useEffect(() => {
    setRows(null)
    setMore(false)
  }, [query])
  const anyActive = !!rows?.some(r => isActiveExec(r.status))
  useEffect(() => {
    load()
    const t = setInterval(load, anyActive ? 5000 : 30000)
    return () => clearInterval(t)
  }, [load, anyActive])
  async function loadMore() {
    const last = rows?.[rows.length - 1]
    if (!last) return
    setLoadingMore(true)
    const { ok, data } = await api<{ executions: ExecutionRow[] }>(query(last.createdAt))
    setLoadingMore(false)
    if (!ok) return setError(data.error || 'Could not load more executions')
    setRows(prev => [...(prev ?? []), ...data.executions])
    setMore(data.executions.length >= PAGE)
  }
  useEffect(() => {
    api<{ workflows: WorkflowItem[] }>(WF_API).then(({ ok, data }) => ok && setWorkflows(data.workflows.filter(w => !w.archived_at && (!w.scope || w.scope === 'outreach'))))
  }, [])

  const cols: Col<ExecutionRow>[] = [
    {
      key: 'workflow',
      label: 'Workflow',
      sort: r => r.workflowName,
      render: r => (
        <button type="button" className="text-left text-sm font-medium text-foreground hover:underline" onClick={() => setOpenId(r.id)}>
          {r.workflowName} {r.version != null && <span className="text-xs font-normal text-foreground-muted">{`v${r.version}`}</span>}
        </button>
      ),
    },
    { key: 'mode', label: 'Mode', sort: r => r.mode, render: r => <span className="inline-flex flex-wrap gap-1"><Badge tone={r.mode === 'test' ? 'amber' : 'blue'}>{r.mode === 'test' ? 'Test' : 'Production'}</Badge>{r.dry && <Badge tone="muted">Dry run</Badge>}</span> },
    { key: 'status', label: 'Status', sort: r => r.status, render: r => <Badge tone={EXEC_STATUS_TONE[r.status]}>{EXEC_STATUS_LABEL[r.status]}</Badge> },
    { key: 'source', label: 'Source', render: r => (r.source.kind === 'list' ? r.source.listName ?? 'List' : `${r.total} row${r.total === 1 ? '' : 's'}`) },
    {
      key: 'progress',
      label: 'Progress',
      render: r => (
        <span className="block">
          <span className="block text-sm text-foreground">{`${r.started} of ${r.total} started`}</span>
          <span className="block text-xs text-foreground-muted">{`${r.counts.running} running · ${r.counts.waiting} waiting · ${r.counts.completed} completed · ${r.counts.failed} failed`}</span>
        </span>
      ),
    },
    {
      key: 'scheduled',
      label: 'Scheduled',
      sort: r => r.scheduledAt ?? '',
      render: r => {
        const rep = r.repeat && r.repeat !== 'none' ? REPEAT_LABEL[r.repeat] : null
        // Due when it was made (within a minute) and not repeating: it started right away.
        const now = !r.scheduledAt || Math.abs(Date.parse(r.scheduledAt) - Date.parse(r.createdAt)) <= 60_000
        return now && !rep ? 'Now' : [r.scheduledAt ? when(r.scheduledAt) : null, rep].filter(Boolean).join(' · ')
      },
    },
    { key: 'by', label: 'Started by', render: r => r.createdBy ?? '-' },
    { key: 'when', label: 'When', sort: r => r.createdAt, render: r => when(r.createdAt) },
    {
      key: 'open',
      label: '',
      render: r => (
        <span className="flex items-center justify-end gap-1">
          <IconButton icon={Eye} label="Open execution" size="sm" onClick={() => setOpenId(r.id)} />
          <IconButton icon={ExternalLink} label="Open execution page" size="sm" href={executionPath(r.id)} />
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-5">
      {panel === 'settings' && <ExecutionSettings onClose={() => setPanel(null)} />}
      {panel === 'new' && canWrite && (
        <NewExecution
          onClose={() => setPanel(null)}
          onCreated={e => {
            setPanel(null)
            setOpenId(e.id)
            load()
          }}
        />
      )}
      {openId && <ExecutionDetail key={openId} executionId={openId} onClose={() => setOpenId(null)} onChanged={load} onOpen={id => { setOpenId(id); load() }} />}

      <Card
        title="Executions"
        hint="Each one starts a workflow for a set of subjects: rows you type, a CSV or a list."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <AdminSelect ariaLabel="Filter by workflow" className="w-48" value={workflowId} onChange={setWorkflowId} options={[{ value: '', label: 'All workflows' }, ...workflows.map(w => ({ value: w.id, label: w.name }))]} />
            <AdminSelect ariaLabel="Filter by status" className="w-40" value={status} onChange={setStatus} options={STATUS_FILTERS} />
            <IconButton icon={RefreshCw} label="Refresh executions" onClick={load} />
            <IconButton icon={Settings} label="Settings" onClick={() => setPanel(p => (p === 'settings' ? null : 'settings'))} />
            {canWrite && <IconButton icon={Plus} label="New execution" onClick={() => setPanel(p => (p === 'new' ? null : 'new'))} />}
          </div>
        }
      >
        {error ? (
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        ) : !rows ? (
          <div className="h-24 animate-pulse rounded-lg bg-surface-secondary" />
        ) : (
          <>
            <Table rows={rows} cols={cols} rowKey={r => r.id} empty="No executions yet. Start one with New execution." noun="executions" />
            {more && (
              <div className="mt-3 flex justify-center">
                <button type="button" className={btnGhost} disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'Load more'}</button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  )
}
