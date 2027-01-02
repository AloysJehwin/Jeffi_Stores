'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ExternalLink, ListRestart, Play, RefreshCw, RotateCcw, Workflow, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api, Badge, btnGhost } from '@/components/admin/kit/core'
import { DetailHeader } from '@/components/admin/kit/actions'
import { ConfirmDialog } from '@/components/admin/kit/dialog'
import { Card } from '@/components/admin/kit/layout'
import { useIsMobile } from '@/hooks/useIsMobile'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import IconButton from '@/components/ui/IconButton'
import SlackButton from '@controller/components/slack/SlackButton'
import Popover from '@/components/ui/Popover'
import { OPEN_RUN_STATUSES, type WorkflowRunLogRow } from '@controller/lib/outreach/workflows/types'
import { maskPhone, withPhone } from '@controller/app/(controller)/controller/workflows/shared'
import ApprovalBar from '../workflows/ApprovalBar'
import { useNodeText } from '../workflows/node-text'
import { executionPath, RUN_STATUS_TONE, runPath, WF_API, type RunDetail } from '../workflows/types'
import { versionName } from '../workflows/version-name'
import RunExtras from './RunExtras'
import RunGraph from './RunGraph'
import RunLogStream from './RunLogStream'
import RunNotice, { runNotice, tryRunNow } from './RunNotice'
import RunTimeline from './RunTimeline'
import { useRunText } from './run-text'
import { ALREADY_CALLED, goOnStep, reachesThem } from './go-on'

// Not inside an id (a UUID segment can hold 10+ digits).
const PHONE_LIKE = /(?<![\w-])\+?\d{10,14}(?![\w-])/g
const mask = (s: string) => s.replace(PHONE_LIKE, m => maskPhone(m))
const KV = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <div className="min-w-0">
    <dt className="break-words text-[11px] font-medium text-foreground-muted">{k}</dt>
    <dd className="break-words text-sm text-foreground">{children}</dd>
  </div>
)
const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v))
const LOG_PAGE = 500

export default function RunPage({ runId }: { runId: string }) {
  const tr = useTranslations('controller.workflows.runs')
  const tp = useTranslations('controller.workflows.runPage')
  const tw = useTranslations('controller.workflows')
  const tc = useTranslations('common')
  const rt = useRunText()
  const nt = useNodeText()
  const router = useRouter()
  const [d, setD] = useState<RunDetail | null>(null)
  const [logs, setLogs] = useState<WorkflowRunLogRow[]>([])
  const [error, setError] = useState<string | null>(null)
  // A reload that fails keeps the run on screen and says so; only a first load that fails shows the error alone.
  const [stale, setStale] = useState(false)
  const hasData = useRef(false)
  const [actionError, setActionError] = useState<string | null>(null)
  // A re-run from the start refused because it would call them again: go on from the step after the last one this run finished.
  const [goOn, setGoOn] = useState<{ id: string; label: string; asks: boolean } | null>(null)
  const [askGoOn, setAskGoOn] = useState(false)
  const [trying, setTrying] = useState(false)
  const [askCancel, setAskCancel] = useState(false)
  const [menu, setMenu] = useState(false)
  const menuBtn = useRef<HTMLElement>(null)
  // On a phone the re-run menu hangs under the header: its row is folded into "…".
  const corner = useRef<HTMLDivElement>(null)
  const phone = useIsMobile()
  const [version, setVersion] = useState<'original' | 'latest'>('original')
  const [now, setNow] = useState(() => Date.now())
  const lastLog = useRef<string | null>(null)

  // The log comes a page at a time; a long call writes more than one.
  const loadLogs = useCallback(async () => {
    for (let page = 0; page < 10; page++) {
      const lg = await api<{ logs: WorkflowRunLogRow[] }>(`${WF_API}/runs/${runId}/logs${lastLog.current ? `?after=${lastLog.current}` : ''}`)
      if (!lg.ok || !lg.data.logs?.length) return
      const got = lg.data.logs
      lastLog.current = got[got.length - 1].id
      setLogs(cur => { const seen = new Set(cur.map(l => l.id)); return [...cur, ...got.filter(l => !seen.has(l.id))].sort((a, b) => Number(a.id) - Number(b.id)) })
      if (got.length < LOG_PAGE) return
    }
  }, [runId])

  const load = useCallback(async () => {
    const [det] = await Promise.all([api<RunDetail>(`${WF_API}/runs/${runId}`), loadLogs()])
    if (!det.ok) {
      if (hasData.current) return setStale(true)
      return setError(det.data.error || tr('loadOneFailed'))
    }
    hasData.current = true
    setError(null)
    setStale(false)
    setD(det.data)
  }, [runId, loadLogs, tr])

  // Another run starts from nothing; a reload of this one keeps the page (and the graph's zoom) until new data is in.
  useEffect(() => {
    lastLog.current = null
    hasData.current = false
    setLogs([])
    setD(null)
    setStale(false)
  }, [runId])
  useEffect(() => {
    load()
  }, [load])

  const open = !!d && OPEN_RUN_STATUSES.includes(d.run.status)
  useEffect(() => {
    if (!open) return
    const t = setInterval(load, 3000)
    const c = setInterval(() => setNow(Date.now()), 1000)
    return () => {
      clearInterval(t)
      clearInterval(c)
    }
  }, [open, load])

  // Once the run closes, read the log again from the start: lines written as it closed are not behind the last id.
  const wasOpen = useRef(false)
  useEffect(() => {
    if (wasOpen.current && !open) {
      lastLog.current = null
      loadLogs()
    }
    wasOpen.current = open
  }, [open, loadLogs])

  const graph = d?.workflow?.graph ?? null
  const labelOf = useCallback((id: string) => {
    const n = graph?.nodes.find(x => x.id === id)
    return n?.label?.trim() ? nt.name(n.type, n.label) : id
  }, [graph, nt])

  const nodeChoices = useMemo(() => {
    if (!d || !graph) return []
    const order = [...new Set(d.steps.map(s => s.node_id)), ...graph.nodes.map(n => n.id)]
    return [...new Set(order)].filter(id => graph.nodes.some(n => n.id === id)).map(id => {
      const n = graph.nodes.find(x => x.id === id)!
      return { id, label: n.label?.trim() ? nt.name(n.type, n.label) : n.type }
    })
  }, [d, graph, nt])

  async function rerun(body: { fromNodeId?: string; version?: 'original' | 'latest' }) {
    setActionError(null)
    setGoOn(null)
    setMenu(false)
    // Its own fetch: only the refusal to call them again (its own code) offers going on from a step.
    const r = await fetch(`${WF_API}/runs/${runId}/rerun`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify(body) })
    const data: { run?: { id: string }; error?: string; code?: string } = await r.json().catch(() => ({}))
    if (!r.ok || !data.run) {
      setActionError(data.error || tp('rerunFailed'))
      const next = data.code === ALREADY_CALLED && !body.fromNodeId && d ? goOnStep(d.run, d.steps, graph) : null
      const step = next && nodeChoices.find(n => n.id === next.id)
      if (next && step) setGoOn({ ...step, asks: reachesThem(next.type) })
      return
    }
    router.push(runPath(data.run.id))
  }
  async function tryNow() {
    setActionError(null)
    setTrying(true)
    const out = await tryRunNow(runId)
    setTrying(false)
    if (!out.ok) return setActionError(out.error || tp('notice.tryNowFailed'))
    load()
  }
  async function cancel() {
    const { ok, data } = await api(`${WF_API}/runs/${runId}`, { method: 'DELETE' })
    if (!ok) return setActionError(data.error || tr('cancelFailed'))
    load()
  }

  if (error) return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!d) return <div className="h-48 animate-pulse rounded-xl bg-surface-secondary" />

  const { run } = d
  const notice = runNotice(run, d.steps, now)
  const latestDiffers = d.workflow?.currentVersion != null && d.workflow.currentVersion !== d.workflow.version
  const subject = withPhone(d.subject?.label ?? d.contact?.name ?? d.contact?.business_name, d.contact?.phone)
  const trigger = (run.context?.trigger ?? { kind: '-', data: {} }) as { kind: string; data?: Record<string, unknown> }
  const inputs = Object.entries(trigger.data ?? {})
  const end = run.finished_at ? new Date(run.finished_at).getTime() : now
  const span = (a: string, b: number) => {
    const s = Math.max(0, Math.round((b - new Date(a).getTime()) / 1000))
    return s < 60 ? tr('duration.seconds', { seconds: s }) : tr('duration.minutes', { minutes: Math.floor(s / 60), seconds: s % 60 })
  }

  return (
    <div className="space-y-4">
      {/* On a phone the actions are rows of "…", Cancel last; the subject and its number wait in Details. */}
      <div ref={corner} className="relative">
        <DetailHeader
          title={d.workflow ? <Link href={`/workflows/${d.workflow.id}`} className="hover:underline">{d.workflow.name}</Link> : tr('run')}
          subtitle={subject || undefined}
          states={
            <>
              <Badge tone={RUN_STATUS_TONE[run.status] ?? 'muted'}>{rt.status(run.status)}</Badge>
              {run.is_test && <Badge tone="amber">{tr('test')}</Badge>}
              {run.is_dry && <Badge tone="amber">{tr('dry')}</Badge>}
            </>
          }
          actions={
            <>
              <SlackButton title={`${d.workflow?.name ?? tr('run')}: ${rt.status(run.status)}`} />
              <IconButton icon={RefreshCw} label={tp('refresh')} onClick={load} />
              {(notice?.kind === 'held' || notice?.kind === 'paused') && <IconButton icon={Play} label={tp('notice.tryNow')} busy={trying} onClick={tryNow} />}
              <IconButton icon={RotateCcw} label={tp('rerun')} onClick={() => rerun({})} />
              <IconButton ref={menuBtn} icon={ListRestart} label={tp('rerunFromNode')} onClick={() => setMenu(m => !m)} />
              {d.workflow && <IconButton icon={Workflow} label={tp('openWorkflow')} href={`/workflows/${d.workflow.id}`} />}
              {d.execution && <IconButton icon={ExternalLink} label={tp('openExecution')} href={executionPath(d.execution.id)} />}
              {open && <IconButton icon={X} label={tr('cancelRun')} variant="danger" onClick={() => setAskCancel(true)} />}
            </>
          }
        />
        <Popover open={menu} anchor={phone ? corner : menuBtn} placement="bottom-end" onDismiss={() => setMenu(false)} role="menu" aria-label={tp('rerunFromNode')} className="w-64 rounded-lg border border-border-default bg-surface p-2 shadow-lg">
            {latestDiffers && (
              <SegmentedControl className="mb-2" ariaLabel={tp('versionAria')} value={version} onChange={setVersion} options={[{ value: 'original', label: tp('thisVersion') }, { value: 'latest', label: tp('latestPublished') }]} />
            )}
            <ul className="max-h-64 overflow-auto">
              {nodeChoices.length === 0 && <li className="px-2 py-1 text-xs text-foreground-muted">{tp('noNodes')}</li>}
              {nodeChoices.map(n => (
                <li key={n.id}>
                  <button type="button" role="menuitem" className="w-full break-words rounded px-2 py-1 max-md:min-h-control text-start text-sm text-foreground hover:bg-surface-secondary" onClick={() => rerun({ fromNodeId: n.id, version: latestDiffers ? version : 'original' })}>
                    {n.label}
                  </button>
                </li>
              ))}
            </ul>
        </Popover>
      </div>
      <ConfirmDialog
        open={askCancel}
        variant="danger"
        title={tr('cancelRun')}
        message={tp('cancelMessage')}
        confirmLabel={tr('cancelRun')}
        cancelLabel={tp('keepRunning')}
        onClose={yes => {
          setAskCancel(false)
          if (yes) cancel()
        }}
      />
      {actionError && <p className="break-words text-sm text-red-600 dark:text-red-400" role="alert">{actionError}</p>}
      {goOn && (
        <button type="button" className={btnGhost} onClick={() => (goOn.asks ? setAskGoOn(true) : rerun({ fromNodeId: goOn.id, version: 'original' }))}>
          {tp('goOnFrom', { step: goOn.label })}
        </button>
      )}
      <ConfirmDialog
        open={askGoOn && !!goOn}
        title={goOn ? tp('goOnFrom', { step: goOn.label }) : undefined}
        message={tp('goOnAsk')}
        confirmLabel={tc('actions.continue')}
        onClose={yes => {
          setAskGoOn(false)
          if (yes && goOn) rerun({ fromNodeId: goOn.id, version: 'original' })
        }}
      />
      {stale && <p className="text-xs text-foreground-muted">{tp('stale')}</p>}

      <RunNotice runId={run.id} run={run} steps={d.steps} labelOf={labelOf} onChanged={load} />
      <ApprovalBar run={run} onDecided={load} />
      {graph && (
        <Card title={tp('flow')} hint={open ? tp('flowOpen') : tp('flowDone')}>
          <RunGraph graph={graph} steps={d.steps} run={run} viewportKey={`run:${runId}`} />
        </Card>
      )}

      <Card title={tp('summary')}>
        {run.error && <p className="mb-3 break-words rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm font-medium text-red-700 dark:text-red-300">{mask(run.error)}</p>}
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KV k={tp('status')}>{rt.status(run.status)}</KV>
          <KV k={tp('outcome')}>{run.outcome ?? '-'}</KV>
          <KV k={tp('trigger')}>{trigger.kind}</KV>
          <KV k={tp('source')}>
            {rt.source(run.source)}
            {d.parent && <>{' '}{tp.rich('rerunOf', { id: d.parent.id.slice(0, 8), link: c => <Link className="underline" href={runPath(d.parent!.id)}>{c}</Link> })}</>}
          </KV>
          <KV k={tp('version')}>
            {versionName(d.workflow?.version, tw)}
            {latestDiffers && <span className="text-foreground-muted">{' '}{tp('latestIs', { version: d.workflow!.currentVersion! })}</span>}
          </KV>
          <KV k={tp('started')}>{rt.when(run.started_at)}</KV>
          <KV k={tp('ended')}>{rt.when(run.finished_at)}</KV>
          <KV k={tp('duration')}>{span(run.started_at, end)}</KV>
          <KV k={tp('steps')}>{run.steps}</KV>
          <KV k={tp('admitted')}>{rt.when(run.admitted_at)}</KV>
          {d.execution && <KV k={tp('execution')}><Link className="underline" href={executionPath(d.execution.id)}>{d.execution.id.slice(0, 8)}</Link></KV>}
          {d.reruns && d.reruns.length > 0 && (
            <KV k={tp('reruns')}>
              {d.reruns.map(r => (
                <Link key={r.id} className="me-2 underline" href={runPath(r.id)}>{r.id.slice(0, 8)}</Link>
              ))}
            </KV>
          )}
        </dl>
        {inputs.length > 0 && (
          <div className="mt-3 border-t border-border-default pt-3">
            <p className="mb-1 text-[11px] font-medium text-foreground-muted">{tp('inputs')}</p>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {inputs.map(([k, v]) => (
                <KV key={k} k={k}>{mask(show(v))}</KV>
              ))}
            </dl>
          </div>
        )}
      </Card>

      <RunTimeline steps={d.steps} logs={logs} graph={graph} workflowId={run.workflow_id} runId={run.id} finished={run.status !== 'running' && run.status !== 'waiting'} />
      <RunLogStream logs={logs} labelOf={labelOf} live={open} />
      <RunExtras runId={run.id} open={open} steps={d.steps} graph={graph} />
    </div>
  )
}
