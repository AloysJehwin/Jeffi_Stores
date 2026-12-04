'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import {
  applyEdgeChanges, applyNodeChanges, Background, Controls, MarkerType, MiniMap, ReactFlow, ReactFlowProvider, useReactFlow,
  type Connection, type Edge, type EdgeChange, type Node, type NodeChange,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Copy, FlaskConical, History, KeyRound, Save, Settings, TriangleAlert, Upload, Webhook } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useIsMobile } from '@/hooks/useIsMobile'
import DesktopOnlyNotice from '@/components/admin/DesktopOnlyNotice'
import { api, Badge, btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import { nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import type { WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { connectEdge, EMPTY_GRAPH, GRID, isTrigger, makeNode, nodeSummary, pruneEdges, removeNode, triggerOf } from './graph-utils'
import Inspector, { type NodePatch } from './Inspector'
import Palette, { DRAG_TYPE } from './Palette'
import { RunsTable, RunView } from './RunsPanel'
import TestRunForm from './TestRunForm'
import VersionsPanel from './VersionsPanel'
import WfNode, { type WfNodeData } from './WfNode'
import WorkflowSettingsPanel from './WorkflowSettingsPanel'
import { NEW_AUDIENCES } from '@controller/app/(controller)/controller/workflows/shared'
import { EMPTY_OPTIONS, WF_API, stableJson, workflowState, type Audience, type Options, type WorkflowDetail } from './types'

const nodeTypes = { wf: WfNode }
const AUTOSAVE_MS = 1200
const RETRY_MS = 5000

type Panel = 'test' | 'webhook' | null
type SidePanel = 'settings' | 'versions' | null
type SaveState = 'saved' | 'dirty' | 'saving' | 'error'
/** PATCH 409: someone else saved the draft since this tab loaded it. */
type DraftConflict = { rev: number; saved_by: string | null; saved_at: string }
const revOf = (w: unknown): number => Number((w as { draft_rev?: number } | null | undefined)?.draft_rev ?? 0)

export default function WorkflowEditorClient({ workflowId }: { workflowId: string }) {
  return (
    <ReactFlowProvider>
      <Editor workflowId={workflowId} />
    </ReactFlowProvider>
  )
}

function Editor({ workflowId }: { workflowId: string }) {
  const canWrite = useCanWrite('ecom_outreach:write')
  const isMobile = useIsMobile()
  const toast = useActionToast()
  const router = useRouter()
  const pathname = usePathname()
  const runId = useSearchParams().get('run')
  const flow = useReactFlow()
  const wrapRef = useRef<HTMLDivElement>(null)

  const [detail, setDetail] = useState<WorkflowDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [graph, setGraph] = useState<WorkflowGraph>(EMPTY_GRAPH)
  const [name, setName] = useState('')
  const [options, setOptions] = useState<Options>(EMPTY_OPTIONS)
  const [optionsLoaded, setOptionsLoaded] = useState(false)
  const [save, setSave] = useState<SaveState>('saved')
  const [panel, setPanel] = useState<Panel>(null)
  const [side, setSide] = useState<SidePanel>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [hook, setHook] = useState<{ token: string; url: string } | null>(null)
  const [runsKey, setRunsKey] = useState(0)
  const [rfNodes, setRfNodes] = useState<Node[]>([])
  const [rfEdges, setRfEdges] = useState<Edge[]>([])
  const [conflict, setConflict] = useState<DraftConflict | null>(null)
  const [note, setNote] = useState('')

  const graphRef = useRef(graph)
  graphRef.current = graph
  const rev = useRef(0)
  // The draft revision this tab last saw; PATCH sends it so a newer one elsewhere is a conflict, not an overwrite.
  const draftRev = useRef(0)
  const forceSave = useRef(false)
  const pendingSelect = useRef<string | null>(null)
  const added = useRef(0)

  const wf = detail?.workflow
  useEffect(() => {
    if (wf) draftRev.current = revOf(wf)
  }, [wf])
  const audience: Audience = wf?.audience === 'shopper' ? 'shopper' : wf?.audience === 'owner' ? 'owner' : 'lead'

  const load = useCallback(async () => {
    const { ok, data } = await api<WorkflowDetail>(`${WF_API}/${workflowId}`)
    if (!ok) return setError(data.error || 'Could not load the workflow')
    setError(null)
    setDetail(data)
    draftRev.current = revOf(data.workflow)
    setName(data.workflow.name)
    setGraph(cur => (rev.current === 0 ? data.workflow.draft_graph ?? EMPTY_GRAPH : cur))
  }, [workflowId])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    api<Options>(`${WF_API}/options`).then(({ ok, data }) => {
      if (ok) {
        setOptions({ ...EMPTY_OPTIONS, ...data })
        setOptionsLoaded(true)
      }
    })
  }, [])

  // ---- validation ----
  const validation = useMemo(() => validateGraph(graph, optionsLoaded ? { toolNames: options.tools.map(t => t.name) } : undefined), [graph, options.tools, optionsLoaded])
  const invalidIds = useMemo(() => new Set(validation.errors.map(i => i.nodeId).filter((x): x is string => !!x)), [validation])
  const names = useMemo(
    () => ({
      agents: Object.fromEntries(options.agents.map(a => [a.id, a.title])),
      lists: Object.fromEntries(options.lists.map(l => [l.id, l.name])),
      workflows: Object.fromEntries((options.workflows ?? []).map(w => [w.id, w.name])),
    }),
    [options]
  )

  // ---- graph <-> canvas ----
  useEffect(() => {
    setRfNodes(cur =>
      graph.nodes.map(n => {
        const prev = cur.find(c => c.id === n.id)
        const select = pendingSelect.current === n.id
        return { ...prev, id: n.id, type: 'wf', position: n.position, selected: select ? true : pendingSelect.current ? false : prev?.selected, data: { node: n, invalid: invalidIds.has(n.id), summary: nodeSummary(n, names) } satisfies WfNodeData }
      })
    )
    pendingSelect.current = null
  }, [graph, invalidIds, names])
  useEffect(() => {
    setRfEdges(cur =>
      graph.edges.map(e => ({
        id: e.id, source: e.from, sourceHandle: e.fromPort, target: e.to, targetHandle: 'in',
        label: e.fromPort === 'out' ? undefined : e.fromPort, markerEnd: { type: MarkerType.ArrowClosed },
        selected: cur.find(c => c.id === e.id)?.selected,
      }))
    )
  }, [graph.edges])

  const edit = useCallback((fn: (g: WorkflowGraph) => WorkflowGraph) => {
    rev.current += 1
    setGraph(fn)
    setSave('dirty')
  }, [])

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      setRfNodes(cur => applyNodeChanges(changes, cur))
      const moved = new Map<string, { x: number; y: number }>()
      const gone = new Set<string>()
      for (const c of changes) {
        if (c.type === 'position' && c.position) moved.set(c.id, c.position)
        if (c.type === 'remove') gone.add(c.id)
      }
      if (!moved.size && !gone.size) return
      edit(g => {
        let next: WorkflowGraph = { ...g, nodes: g.nodes.map(n => (moved.has(n.id) ? { ...n, position: moved.get(n.id)! } : n)) }
        for (const id of gone) next = removeNode(next, id)
        return next
      })
    },
    [edit]
  )
  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      setRfEdges(cur => applyEdgeChanges(changes, cur))
      const gone = new Set(changes.filter(c => c.type === 'remove').map(c => c.id))
      if (gone.size) edit(g => ({ ...g, edges: g.edges.filter(e => !gone.has(e.id)) }))
    },
    [edit]
  )
  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target) return
      edit(g => ({ ...g, edges: connectEdge(g.edges, c.source!, c.sourceHandle || 'out', c.target!) }))
    },
    [edit]
  )

  function addNode(type: string, at?: { x: number; y: number }) {
    if (!canWrite) return
    if (isTrigger({ type }) && triggerOf(graph)) return toast.error('A workflow has exactly one trigger')
    let pos = at
    if (!pos) {
      const r = wrapRef.current?.getBoundingClientRect()
      const centre = r ? flow.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 }) : { x: 80, y: 80 }
      const k = added.current++ % 6
      pos = { x: centre.x - 112 + k * GRID, y: centre.y - 40 + k * GRID }
    }
    const node = makeNode(type, graph.nodes.map(n => n.id), pos)
    pendingSelect.current = node.id
    edit(g => ({ ...g, nodes: [...g.nodes, node] }))
  }

  const selectedId = rfNodes.find(n => n.selected)?.id ?? null
  const selected: WorkflowNode | null = graph.nodes.find(n => n.id === selectedId) ?? null

  function patchNode(id: string, patch: NodePatch) {
    const apply = (n: WorkflowNode): WorkflowNode => {
      const next: WorkflowNode = { ...n, ...(patch.label !== undefined ? { label: patch.label } : {}), ...(patch.config ? { config: patch.config } : {}) }
      if ('settings' in patch) {
        if (patch.settings) next.settings = patch.settings
        else delete next.settings
      }
      if ('disabled' in patch) {
        if (patch.disabled) next.disabled = true
        else delete next.disabled
      }
      if ('pinned' in patch) delete next.pinned
      return next
    }
    edit(g => pruneEdges({ ...g, nodes: g.nodes.map(n => (n.id === id ? apply(n) : n)) }))
  }
  // Picking a node shows its Inspector, so a settings or versions panel makes way.
  useEffect(() => {
    if (selectedId) setSide(null)
  }, [selectedId])

  function focusNode(id: string) {
    setRfNodes(cur => cur.map(n => ({ ...n, selected: n.id === id })))
    flow.fitView({ nodes: [{ id }], duration: 300, maxZoom: 1.2 })
  }

  // ---- saving ----
  const failures = useRef(0)
  // Saves run one after another: two PATCHes in flight could land out of order and put an older graph back.
  const saveChain = useRef<Promise<unknown>>(Promise.resolve())
  const saveNow = useCallback((): Promise<boolean> => {
    const p = saveChain.current.then(() => saveOnce())
    saveChain.current = p.catch(() => {})
    return p
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workflowId, toast])
  const saveOnce = async (): Promise<boolean> => {
    const sent = rev.current
    setSave('saving')
    const force = forceSave.current
    const { ok, data } = await api<Partial<WorkflowDetail> & { conflict?: DraftConflict }>(`${WF_API}/${workflowId}`, { method: 'PATCH', json: { graph: graphRef.current, rev: draftRev.current, ...(force ? { force: true } : {}) } })
    if (!ok) {
      setSave('error')
      if (data.conflict) {
        // No auto-retry: the person chooses between their draft and the one saved elsewhere.
        failures.current = 2
        setConflict(data.conflict)
        return false
      }
      if (failures.current++ === 0) toast.error(data.error || 'Could not save the draft')
      return false
    }
    failures.current = 0
    forceSave.current = false
    setConflict(null)
    draftRev.current = revOf(data.workflow)
    if (data.workflow) setDetail(d => (d ? { ...d, workflow: { ...d.workflow, ...data.workflow! } } : d))
    setSave(rev.current === sent ? 'saved' : 'dirty')
    return true
  }
  useEffect(() => {
    if (!canWrite) return
    // A failed save is tried once more on its own; after that the Retry button does it.
    if (save === 'error' && failures.current === 1) {
      const t = setTimeout(() => void saveNow(), RETRY_MS)
      return () => clearTimeout(t)
    }
    if (save !== 'dirty') return
    const t = setTimeout(() => void saveNow(), AUTOSAVE_MS)
    return () => clearTimeout(t)
  }, [save, graph, canWrite, saveNow])
  // Leaving with edits that have not reached the server asks first.
  useEffect(() => {
    if (save === 'saved' || !canWrite) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [save, canWrite])

  async function patchMeta(body: Record<string, unknown>) {
    const { ok, data } = await api<Partial<WorkflowDetail>>(`${WF_API}/${workflowId}`, { method: 'PATCH', json: body })
    if (!ok) return toast.error(data.error || 'Could not save')
    if (data.workflow) draftRev.current = revOf(data.workflow)
    if (data.workflow) setDetail(d => (d ? { ...d, workflow: { ...d.workflow, ...data.workflow! } } : d))
  }

  async function publish() {
    setBusy('publish')
    if (save !== 'saved' && !(await saveNow())) return setBusy(null)
    const { ok, data } = await api<{ unchanged?: boolean; version?: { version: number } }>(`${WF_API}/${workflowId}/publish`, { method: 'POST', json: note.trim() ? { note: note.trim() } : {} })
    setBusy(null)
    if (!ok) return toast.error(data.error || 'Could not publish')
    setNote('')
    toast.success(data.unchanged ? `Nothing new: v${data.version?.version ?? ''} already matches the draft` : 'Published')
    await load()
  }

  async function setStatus(status: 'active' | 'paused') {
    setBusy('status')
    const { ok, data } = await api(`${WF_API}/${workflowId}/status`, { method: 'POST', json: { status } })
    setBusy(null)
    if (!ok) return toast.error(data.error || `Could not ${status === 'active' ? 'activate' : 'pause'}`)
    toast.success(status === 'active' ? 'Workflow active' : 'Workflow paused')
    await load()
  }

  async function rotate() {
    setBusy('webhook')
    const { ok, data } = await api<{ token: string; url: string }>(`${WF_API}/${workflowId}/webhook`, { method: 'POST' })
    setBusy(null)
    if (!ok) return toast.error(data.error || 'Could not rotate the secret')
    setHook({ token: data.token, url: data.url })
  }

  // "Reload theirs": drop this tab's edits and take the draft as saved elsewhere.
  async function reloadTheirs() {
    rev.current = 0
    failures.current = 0
    setConflict(null)
    await load()
    setSave('saved')
  }

  // "Keep mine": the next save is forced over theirs.
  function keepMine() {
    forceSave.current = true
    setConflict(null)
    failures.current = 0
    void saveNow()
  }

  async function reloadAfterRestore() {
    rev.current = 0
    await load()
    setSave('saved')
    toast.success('Restored to the draft')
  }

  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => toast.success('Copied'), () => toast.error('Could not copy'))

  const closeRun = () => router.replace(pathname)
  const graphFor = useCallback((versionId: string) => detail?.versions.find(v => v.id === versionId)?.graph ?? graphRef.current, [detail])

  if (error) return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!detail || !wf) return <div className="h-[480px] animate-pulse rounded-xl border border-border-default bg-surface-elevated" />

  const current = detail.versions.find(v => v.id === wf.current_version_id)
  const published = !!current
  // The saved draft against the published version (both as the server stores them); an unsaved edit is a change too.
  const changed = published && (save !== 'saved' || stableJson(wf.draft_graph) !== stableJson(current!.graph))
  const state = workflowState(wf.status, published)
  const hasWebhook = graph.nodes.some(n => n.type === 'trigger.webhook')
  const issues = [...validation.errors.map(i => ({ ...i, level: 'error' as const })), ...validation.warnings.map(i => ({ ...i, level: 'warning' as const }))]
  const saveText = !canWrite ? 'Read only' : save === 'saving' ? 'Saving…' : save === 'dirty' ? 'Unsaved changes' : save === 'error' ? 'Save failed' : 'Saved'
  const dis = !canWrite

  const activeToggle = (
    <Toggle
      label="Active"
      checked={wf.status === 'active'}
      disabled={dis || !!busy || (!published && wf.status !== 'active')}
      onChange={on => setStatus(on ? 'active' : 'paused')}
    />
  )
  const publishedBadge = published && <Badge tone={changed ? 'amber' : 'green'}>{`Published v${current!.version}${changed ? ' · unpublished changes' : ''}`}</Badge>
  const runs = (
    <>
      {runId && <RunView runId={runId} graphFor={graphFor} onClose={closeRun} />}
      <RunsTable workflowId={workflowId} graph={graph} canWrite={canWrite} refreshKey={runsKey} />
    </>
  )

  // Phones: no builder, but pause or resume and the runs still work.
  if (isMobile) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="w-full break-words text-lg font-bold text-foreground">{name}</h1>
          <Badge tone={state.tone}>{state.label}</Badge>
          {publishedBadge}
          <div className="ml-auto">{activeToggle}</div>
        </div>
        <DesktopOnlyNotice title="Edit this workflow on a computer" message="The builder needs a larger screen. Here you can pause or resume it and follow its runs." />
        {runs}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input aria-label="Workflow name" className={`${inputCls} !w-64`} disabled={dis} value={name} onChange={e => setName(e.target.value)} onBlur={() => name.trim() && name.trim() !== wf.name && patchMeta({ name: name.trim() })} />
        <AdminSelect ariaLabel="Audience" className="w-36" disabled={dis} value={audience} onChange={v => patchMeta({ audience: v })} options={[...NEW_AUDIENCES.map(a => ({ value: a.value, label: a.label })), ...(audience === 'shopper' ? [{ value: 'shopper', label: 'Shoppers' }] : [])]} />
        <Badge tone={state.tone}>{state.label}</Badge>
        {publishedBadge}
        <span className={`text-xs ${save === 'error' ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`} aria-live="polite">
          {saveText}
          {save === 'error' && canWrite && (
            <button type="button" className="ml-1.5 underline" onClick={() => void saveNow()}>
              Retry
            </button>
          )}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {activeToggle}
          <IconButton icon={Save} label="Save draft" disabled={dis || save === 'saved' || save === 'saving'} onClick={() => void saveNow()} />
          <input aria-label="Version note" className={`${inputCls} !w-40`} disabled={dis} maxLength={200} value={note} onChange={e => setNote(e.target.value)} placeholder="Version note (optional)" />
          <button type="button" className={btnPrimary} disabled={dis || !!busy || !validation.ok} onClick={publish}>
            <Upload size={14} aria-hidden /> Publish
          </button>
          <IconButton icon={Settings} label="Workflow settings" onClick={() => setSide(p => (p === 'settings' ? null : 'settings'))} />
          <IconButton icon={History} label="Versions" onClick={() => setSide(p => (p === 'versions' ? null : 'versions'))} />
          <IconButton icon={FlaskConical} label="Test run" disabled={!published} onClick={() => setPanel(p => (p === 'test' ? null : 'test'))} />
          {hasWebhook && <IconButton icon={Webhook} label="Webhook" onClick={() => setPanel(p => (p === 'webhook' ? null : 'webhook'))} />}
        </div>
      </div>

      {conflict && canWrite && (
        <div role="alert" data-testid="draft-conflict" className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
          <span>
            {conflict.saved_by ?? 'Someone'} saved this draft at {new Date(conflict.saved_at).toLocaleTimeString()}, after you opened it.
          </span>
          <span className="ml-auto flex gap-2">
            <button type="button" className={btnGhost} onClick={() => void reloadTheirs()}>
              Reload theirs
            </button>
            <button type="button" className={btnPrimary} onClick={keepMine}>
              Keep mine
            </button>
          </span>
        </div>
      )}

      {panel === 'test' && <TestRunForm workflowId={workflowId} disabled={dis} onStarted={() => setRunsKey(k => k + 1)} />}
      {panel === 'webhook' && hasWebhook && (
        <Card
          title="Webhook"
          hint="Your system POSTs { phone, name?, businessName?, data? } to the URL with the secret in the x-workflow-token header."
          action={<IconButton icon={KeyRound} label={hook ? 'Rotate again' : 'Create or rotate secret'} disabled={dis || busy === 'webhook'} onClick={rotate} />}
        >
          {hook ? (
            <div className="space-y-2 text-sm">
              <p className="text-xs text-amber-700 dark:text-amber-400">Shown once. Copy both now; rotating again replaces the secret.</p>
              {([['URL', hook.url], ['Secret', hook.token]] as const).map(([k, v]) => (
                <div key={k} className="flex items-center gap-2">
                  <span className="w-14 text-xs text-foreground-muted">{k}</span>
                  <code className="min-w-0 flex-1 truncate rounded bg-surface-secondary px-2 py-1 text-xs" title={v}>{v}</code>
                  <IconButton icon={Copy} label={`Copy ${k.toLowerCase()}`} size="sm" onClick={() => copy(v)} />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-foreground-muted">The secret is stored hashed, so it can only be shown once. Create or rotate it to get the URL and a new secret.</p>
          )}
        </Card>
      )}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[208px_minmax(0,1fr)_288px]">
        <aside className="max-h-[calc(100vh-16rem)] min-h-[520px] overflow-y-auto rounded-xl border border-border-default bg-surface-elevated p-3 lg:order-1">
          <Palette onAdd={t => addNode(t)} disabled={dis} />
        </aside>
        <div
          ref={wrapRef}
          className="h-[calc(100vh-16rem)] min-h-[520px] min-w-0 overflow-hidden rounded-xl border border-border-default bg-surface lg:order-2"
          data-testid="wf-canvas"
          onDragOver={e => {
            if (canWrite && e.dataTransfer.types.includes(DRAG_TYPE)) {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
            }
          }}
          onDrop={e => {
            const t = e.dataTransfer.getData(DRAG_TYPE)
            if (!t || !canWrite) return
            e.preventDefault()
            const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY })
            addNode(t, { x: p.x - 112, y: p.y - 20 })
          }}
        >
          <ReactFlow
            nodes={rfNodes}
            edges={rfEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            isValidConnection={c => !!c.source && !!c.target && c.source !== c.target}
            snapToGrid
            snapGrid={[GRID, GRID]}
            nodesDraggable={canWrite}
            nodesConnectable={canWrite}
            deleteKeyCode={canWrite ? ['Backspace', 'Delete'] : null}
            fitView
            fitViewOptions={{ maxZoom: 1 }}
            minZoom={0.2}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={GRID} />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable />
          </ReactFlow>
        </div>
        <aside className="max-h-[calc(100vh-16rem)] min-h-[520px] overflow-y-auto rounded-xl border border-border-default bg-surface-elevated p-4 lg:order-3" aria-label="Inspector">
          {side === 'settings' ? (
            <WorkflowSettingsPanel workflowId={workflowId} settings={wf.settings} workflows={options.workflows ?? []} disabled={dis} onSaved={w => setDetail(d => (d ? { ...d, workflow: { ...d.workflow, ...w } } : d))} onClose={() => setSide(null)} />
          ) : side === 'versions' ? (
            <VersionsPanel workflowId={workflowId} versions={detail.versions} currentVersionId={wf.current_version_id} draft={graph} disabled={dis} onRestored={reloadAfterRestore} onClose={() => setSide(null)} />
          ) : selected ? (
            <Inspector key={selected.id} workflowId={workflowId} node={selected} nodeIds={graph.nodes.map(n => n.id)} options={options} audience={audience} disabled={dis} onChange={p => patchNode(selected.id, p)} onDelete={() => edit(g => removeNode(g, selected.id))} />
          ) : (
            <p className="text-sm text-foreground-muted">Select a node to edit it. Click or drag a node from the left to add one, drag from a port to connect, Delete removes the selection.</p>
          )}
        </aside>
      </div>

      {issues.length > 0 && (
        <Card title={`Issues (${validation.errors.length} errors, ${validation.warnings.length} warnings)`} hint="Click an issue to jump to its node.">
          <ul className="space-y-1.5" data-testid="issues">
            {issues.map((i, n) => {
              const node = graph.nodes.find(x => x.id === i.nodeId)
              const label = node ? (node.label?.trim() || nodeSpec(node.type)?.label || node.id) : null
              return (
                <li key={n} className="flex items-start gap-2 text-sm">
                  <TriangleAlert size={14} className={`mt-0.5 shrink-0 ${i.level === 'error' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`} aria-hidden />
                  {i.nodeId && node ? (
                    <button type="button" className="text-left text-foreground hover:underline" onClick={() => focusNode(i.nodeId!)}>
                      <span className="font-medium">{label}</span>: {i.message}
                    </button>
                  ) : (
                    <span className="text-foreground">{i.message}</span>
                  )}
                </li>
              )
            })}
          </ul>
        </Card>
      )}

      {runs}
    </div>
  )
}
