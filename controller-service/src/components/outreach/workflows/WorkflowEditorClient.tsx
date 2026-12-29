'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import {
  applyEdgeChanges, applyNodeChanges, Background, Controls, MarkerType, MiniMap, ReactFlow, ReactFlowProvider, useReactFlow,
  type Connection, type Edge, type EdgeChange, type Node, type NodeChange,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Activity, BarChart3, ChevronDown, ChevronRight, Copy, Download, FlaskConical, Group, History, KeyRound, LayoutGrid, Loader2, Maximize, MessageCircle, Play, Plus, Redo2, Save, Settings, Sparkles, StickyNote as StickyNoteIcon, Trash2, TriangleAlert, Undo2, Ungroup, Upload, Webhook } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useIsMobile } from '@/hooks/useIsMobile'
import DesktopOnlyNotice from '@/components/admin/DesktopOnlyNotice'
import { api, Badge, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { FileButton, TextInput } from '@/components/admin/kit/form'
import { Dialog } from '@/components/admin/kit/dialog'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import { nodePorts, nodeSpec, type SubNodeKind } from '@controller/lib/outreach/workflows/node-manifest'
import { groupNodes, groupOf, MAX_GROUP_LABEL, patchGroup, removeFromGroups, ungroup, withAttached, type GroupPatch } from '@controller/lib/outreach/workflows/builders'
import { isWebhookTrigger } from '@controller/lib/outreach/workflows/library/hooks'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import { subjectInput, workflowInputs } from '@controller/lib/outreach/workflows/inputs'
import type { GraphFragment, StickyNote } from '@controller/lib/outreach/workflows/portable'
import { isMainEdge, type WorkflowGraph, type WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { cardHeight, changedNodeIds, connectEdge, connectRefusal, connectSubEdge, EMPTY_GRAPH, fragmentOf, GROUP_PREFIX, groupAt, groupBox, fragmentText, freePort, GRID, insertOnEdge, isTrigger, makeNode, nodeSummary, parseFragment, pasteFragment, portName, pruneEdges, removeNode, SLOT_PREFIX, isSubCard, snap, subEdgeProps, subEdges, SUB_PREFIX, triggerOf } from './graph-utils'
import BuilderGroupNode, { type BuilderGroupData } from './canvas/BuilderGroup'
import { builderNode, collapseEdge, collapsedMembers } from './canvas/builder-view'
import ContextMenu, { type MenuItem } from './canvas/ContextMenu'
import { groupStyle } from './canvas/group-colors'
import { resolveOverlaps } from './canvas/overlap'
import ExecutionsSidebar from './canvas/ExecutionsSidebar'
import { useFlowViewport } from './canvas/viewport'
import { NODE_WIDTH, COL_GAP, placeSubNodes, SUB_WIDTH, subExtra, tidyLayout } from './canvas/layout'
import NodeSearch from './canvas/NodeSearch'
import RunOverlay, { nodeRunsFrom, pinsFromSteps, useRunOverlay } from './canvas/RunOverlay'
import TakeOverButton from './TakeOverButton'
import { isTextTarget, matchShortcut } from './canvas/shortcuts'
import StickyNoteNode, { DEFAULT_NOTE_SIZE, newNote, type StickyNoteData } from './canvas/StickyNote'
import { useHistory } from './canvas/useHistory'
import BuilderPanel from './BuilderPanel'
import { blockPresets, instantiateBlock } from './block-presets'
import Inspector, { type NodePatch } from './Inspector'
import { useNodeText } from './node-text'
import { pinnedInput } from './ndv/data'
import TestStep from './ndv/TestStep'
import Palette, { DRAG_TYPE } from './Palette'
import { decodeDrop, presetOf, type PaletteDrop } from './palette-model'
import { RunsTable, RunView, runHighlights } from './RunsPanel'
import TestRunForm from './TestRunForm'
import AssistantPanel from './AssistantPanel'
import VersionsPanel from './VersionsPanel'
import ChatPanel from './items/ChatPanel'
import { chatTriggerOf, onlyChatTrigger } from './items/TriggerPanel'
import NodeView from './items/NodeView'
import { connectItems, edgeCounts, isItemsGraph, multiInputs, nodeBadges, slotOf } from './items/run-model'
import { exportN8nJson, importN8nJson, looksLikeN8n } from './items/api'
import { IT } from './items/text'
import { useItemsRun } from './items/useItemsRun'
import WfNode, { type WfNodeData } from './WfNode'
import WorkflowSettingsPanel from './WorkflowSettingsPanel'
import { EMPTY_OPTIONS, WF_API, stableJson, workflowState, type Options, type WorkflowDetail } from './types'

const nodeTypes = { wf: WfNode, note: StickyNoteNode, builder: BuilderGroupNode }
// workflowState's label -> its message key.
const STATE_KEYS: Record<string, string> = { Draft: 'draft', Active: 'active', Paused: 'paused', 'Not active': 'notActive' }
/** React Flow ids of sticky notes: kept apart from node ids. */
const NOTE_PREFIX = 'note:'
const MAX_NOTES = 100
const AUTOSAVE_MS = 1200
const RETRY_MS = 5000

type Panel = 'test' | 'webhook' | null
type SidePanel = 'settings' | 'versions' | 'assistant' | null
type SaveState = 'saved' | 'dirty' | 'saving' | 'error'
/** PATCH 409: someone else saved the draft since this tab loaded it. */
type DraftConflict = { rev: number; saved_by: string | null; saved_at: string }
const revOf = (w: unknown): number => Number((w as { draft_rev?: number } | null | undefined)?.draft_rev ?? 0)
/** A sub-node just attached to a node in a builder joins that builder. */
const joinParentGroup = (g: WorkflowGraph, parentId: string): WorkflowGraph => (groupOf(g, parentId) ? groupNodes(g, [parentId]).graph : g)
/** A node dropped inside a builder's box joins it. */
function intoBox(g: WorkflowGraph, nodeId: string, boxId?: string): WorkflowGraph {
  const box = boxId ? (g.groups ?? []).find(x => x.id === boxId) : undefined
  return box ? groupNodes(g, [box.nodes[0], nodeId]).graph : g
}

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
  const tw = useTranslations('controller.workflows')
  const words = useNodeText()
  const fmt = createFormatters(useLocale())
  // React Flow's own accessible names.
  const flowLabels = useMemo(() => ({
    'node.a11yDescription.default': tw('editor.flow.nodeHelp'),
    'node.a11yDescription.keyboardDisabled': tw('editor.flow.nodeMoveHelp'),
    'edge.a11yDescription.default': tw('editor.flow.edgeHelp'),
    'controls.ariaLabel': tw('editor.flow.controls'),
    'controls.zoomIn.ariaLabel': tw('editor.flow.zoomIn'),
    'controls.zoomOut.ariaLabel': tw('editor.flow.zoomOut'),
    'controls.fitView.ariaLabel': tw('editor.flow.fitView'),
    'minimap.ariaLabel': tw('editor.flow.miniMap'),
    'handle.ariaLabel': tw('editor.flow.handle'),
  }), [tw])
  const router = useRouter()
  const pathname = usePathname()
  const runId = useSearchParams().get('run')
  const history = useHistory<WorkflowGraph>()
  const flow = useReactFlow()
  // Pan and zoom survive a remount or a reload of the page.
  const viewport = useFlowViewport(`editor:${workflowId}`)
  const wrapRef = useRef<HTMLDivElement>(null)
  const n8nFile = useRef<HTMLInputElement>(null)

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
  // WP3.3 canvas state. selectedRunId is contract C7: the Inspector's data view and the run overlay follow it.
  const [selectedRunId, setSelectedRunId] = useState<string | null>(runId)
  useEffect(() => {
    if (runId) setSelectedRunId(runId)
  }, [runId])
  const [execOpen, setExecOpen] = useState(false)
  const [showCounts, setShowCounts] = useState(true)
  const [search, setSearch] = useState<{ edgeId?: string; parent?: string; kind?: SubNodeKind } | null>(null)
  const [stale, setStale] = useState<Set<string>>(new Set())
  // Collapsed builders are a view choice, not part of the draft.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)
  // Deleting a builder asks whether its nodes go too; `resolve` answers React Flow's onBeforeDelete.
  const [deleteAsk, setDeleteAsk] = useState<{ ids: string[]; resolve: (keep: 'keep' | 'delete' | 'cancel') => void } | null>(null)
  // Items engine: the node open in the full-screen node view.
  const [ndvId, setNdvId] = useState<string | null>(null)

  const graphRef = useRef(graph)
  graphRef.current = graph
  const itemsMode = isItemsGraph(graph)
  const chatNode = itemsMode ? chatTriggerOf(graph.nodes) : undefined
  const [chatOpen, setChatOpen] = useState(false)
  useEffect(() => { if (!chatNode) setChatOpen(false) }, [chatNode])
  // The editor's run lives in state, never in the draft.
  const itemsRun = useItemsRun(workflowId, useCallback(() => graphRef.current, []))
  const badges = useMemo(() => (itemsMode ? nodeBadges(itemsRun.runData) : null), [itemsMode, itemsRun.runData])
  const itemCounts = useMemo(() => (itemsMode && itemsRun.runData ? edgeCounts(graph, itemsRun.runData) : null), [itemsMode, itemsRun.runData, graph])
  const rev = useRef(0)
  // The draft revision this tab last saw; PATCH sends it so a newer one elsewhere is a conflict, not an overwrite.
  const draftRev = useRef(0)
  const forceSave = useRef(false)
  const pendingSelect = useRef<Set<string> | null>(null)
  const staleBase = useRef<WorkflowGraph | null>(null)
  const added = useRef(0)

  const wf = detail?.workflow
  useEffect(() => {
    if (wf) draftRev.current = revOf(wf)
  }, [wf])

  const loaded = useRef(false)
  const load = useCallback(async () => {
    const { ok, data } = await api<WorkflowDetail>(`${WF_API}/${workflowId}`)
    // A reload that fails (after a publish or a restore) leaves the editor as it is.
    if (!ok) return loaded.current ? toast.error(data.error || tw('editor.loadFailed')) : setError(data.error || tw('editor.loadFailed'))
    loaded.current = true
    setError(null)
    setDetail(data)
    draftRev.current = revOf(data.workflow)
    setName(data.workflow.name)
    if (rev.current === 0) {
      // A graph taken from the server is a fresh start: no undo into the old one, nothing stale.
      history.clear()
      staleBase.current = null
      setStale(new Set())
    }
    // A fresh draft is nudged apart where nodes or boxes overlap; the nudge is saved like an edit.
    // A blank draft is a new workflow and runs on the items engine; a draft with content keeps the engine it has.
    const draft = data.workflow.draft_graph ?? EMPTY_GRAPH
    const blank = !draft.engine && !draft.nodes.length && !draft.edges.length && !draft.notes?.length && !draft.groups?.length
    const fresh = rev.current === 0 ? resolveOverlaps(blank ? { ...draft, engine: 'items' } : draft) : null
    if (fresh && fresh !== data.workflow.draft_graph && canWrite) {
      rev.current += 1
      graphRef.current = fresh
      setSave('dirty')
    }
    setGraph(cur => fresh ?? cur)
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  const validation = useMemo(() => validateGraph(graph, optionsLoaded ? { toolNames: options.tools.map(t => t.name), templates: options.templateSlots, approvals: options.waApprovals } : undefined), [graph, options.tools, options.templateSlots, options.waApprovals, optionsLoaded])
  const invalidIds = useMemo(() => new Set(validation.errors.map(i => i.nodeId).filter((x): x is string => !!x)), [validation])
  const names = useMemo(
    () => ({
      agents: Object.fromEntries(options.agents.map(a => [a.id, a.title])),
      lists: Object.fromEntries(options.lists.map(l => [l.id, l.name])),
      workflows: Object.fromEntries((options.workflows ?? []).map(w => [w.id, w.name])),
    }),
    [options]
  )

  // ---- issues per node, run overlay, stale ----
  const issueMap = useMemo(() => {
    const m = new Map<string, { errors: string[]; warnings: string[] }>()
    const put = (id: string | null, k: 'errors' | 'warnings', msg: string) => {
      if (!id) return
      const e = m.get(id) ?? { errors: [], warnings: [] }
      e[k].push(msg)
      m.set(id, e)
    }
    for (const i of validation.errors) put(i.nodeId, 'errors', i.message)
    for (const i of validation.warnings) put(i.nodeId, 'warnings', i.message)
    return m
  }, [validation])
  const overlay = useRunOverlay(workflowId, selectedRunId, graph, showCounts)
  const nodeRuns = useMemo(() => (overlay.detail ? nodeRunsFrom(overlay.detail.steps) : null), [overlay.detail])
  const takenEdges = useMemo(() => (overlay.detail ? runHighlights(graph, overlay.detail.steps, null).taken : null), [overlay.detail, graph])
  // A newly picked run is the new baseline: nothing on screen predates an edit yet.
  useEffect(() => {
    setStale(new Set())
  }, [selectedRunId])
  useEffect(() => {
    const prev = staleBase.current
    staleBase.current = graph
    if (!prev) return
    const ids = changedNodeIds(prev, graph)
    if (ids.size) setStale(cur => new Set([...cur, ...ids]))
  }, [graph])

  // ---- graph <-> canvas ----
  const typeById = useMemo(() => Object.fromEntries(graph.nodes.map(n => [n.id, n.type])), [graph.nodes])
  const edit = useCallback((fn: (g: WorkflowGraph) => WorkflowGraph, key?: string) => {
    const prev = graphRef.current
    const next = fn(prev)
    if (next === prev) return
    history.record(prev, key)
    graphRef.current = next
    rev.current += 1
    setGraph(next)
    setSave('dirty')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const noteChange = useCallback(
    (id: string, patch: Partial<Pick<StickyNote, 'text' | 'color' | 'size'>>) => edit(g => ({ ...g, notes: (g.notes ?? []).map(n => (n.id === id ? { ...n, ...patch } : n)) }), `${NOTE_PREFIX}${id}`),
    [edit]
  )
  const noteRemove = useCallback((id: string) => edit(g => ({ ...g, notes: (g.notes ?? []).filter(n => n.id !== id) })), [edit])
  // One history step per field being typed in.
  const groupPatch = useCallback((id: string, patch: GroupPatch) => edit(g => patchGroup(g, id, patch), `${GROUP_PREFIX}${id}:${Object.keys(patch).join()}`), [edit])
  const groupRename = useCallback((id: string, label: string) => groupPatch(id, { label: label.trim().slice(0, MAX_GROUP_LABEL) }), [groupPatch])
  const groupUngroup = useCallback((id: string) => edit(g => ungroup(g, id)), [edit])
  const groupToggle = useCallback((id: string) => setCollapsed(cur => {
    const next = new Set(cur)
    if (!next.delete(id)) next.add(id)
    return next
  }), [])
  /** Asks keep or delete for the nodes inside; keeping ungroups, deleting removes box and nodes. */
  const groupDelete = useCallback(
    (id: string) => {
      new Promise<'keep' | 'delete' | 'cancel'>(resolve => setDeleteAsk({ ids: [id], resolve })).then(answer => {
        if (answer === 'keep') edit(g => ungroup(g, id))
        else if (answer === 'delete') edit(g => (g.groups ?? []).find(x => x.id === id)?.nodes.reduce(removeNode, g) ?? g)
      })
    },
    [edit]
  )
  /** The "+" under a connector: search for what that connector takes. */
  const onAddSub = useCallback((parentId: string, kind: SubNodeKind) => setSearch({ parent: parentId, kind }), [])
  const boxErrors = useMemo(() => Object.fromEntries((graph.groups ?? []).map(g => [g.id, g.nodes.filter(id => issueMap.get(id)?.errors.length).length])), [graph.groups, issueMap])

  useEffect(() => {
    const pending = pendingSelect.current
    setRfNodes(cur => {
      const notes: Node[] = (graph.notes ?? []).map(n => {
        const id = `${NOTE_PREFIX}${n.id}`
        const prev = cur.find(c => c.id === id)
        const size = n.size ?? DEFAULT_NOTE_SIZE
        return { ...prev, id, type: 'note', position: n.position, zIndex: -1, selected: pending?.has(id) ? true : pending ? false : prev?.selected, style: { width: size.width, height: size.height }, data: { note: n, readOnly: !canWrite, onChange: noteChange, onRemove: noteRemove } satisfies StickyNoteData }
      })
      const hidden = collapsedMembers(graph, collapsed)
      // What hangs under what: the kind a node hangs under, and how many of each kind hang under a parent.
      const under = new Map<string, SubNodeKind>()
      const attached = new Map<string, Partial<Record<SubNodeKind, number>>>()
      for (const e of graph.edges) {
        if (isMainEdge(e)) continue
        const kind = e.kind as SubNodeKind
        under.set(e.from, kind)
        attached.set(e.to, { ...attached.get(e.to), [kind]: (attached.get(e.to)?.[kind] ?? 0) + 1 })
      }
      const nodes: Node[] = graph.nodes.map(n => {
        const prev = cur.find(c => c.id === n.id)
        const issues = issueMap.get(n.id)
        const run = nodeRuns?.[n.id]
        return {
          ...prev, id: n.id, type: 'wf', position: n.position, hidden: hidden.has(n.id), selected: pending?.has(n.id) ? true : pending ? false : prev?.selected,
          data: { node: n, invalid: invalidIds.has(n.id), summary: nodeSummary(n, names), errors: issues?.errors, warnings: issues?.warnings, run, stale: stale.has(n.id) && !!(n.pinned || run), itemsRun: badges?.[n.id], itemsPinned: !!graph.pinData?.[n.id], wired: graph.edges.flatMap(e => (e.from === n.id && isMainEdge(e) ? [e.fromPort] : [])), under: under.get(n.id), attached: attached.get(n.id), onAddSub: canWrite ? onAddSub : undefined } satisfies WfNodeData,
        }
      })
      // Builders under everything; only their header takes the pointer.
      const boxes: Node[] = (graph.groups ?? []).flatMap(g => {
        const box = builderNode(graph, g, { collapsed, readOnly: !canWrite, draggable: canWrite, runs: nodeRuns, errors: boxErrors, onRename: groupRename, onUngroup: groupUngroup, onToggle: groupToggle, onDelete: groupDelete })
        if (!box) return []
        const prev = cur.find(c => c.id === box.id)
        return [{ ...prev, ...box, selected: pending?.has(box.id) ? true : pending ? false : prev?.selected }]
      })
      return [...boxes, ...notes, ...nodes]
    })
    pendingSelect.current = null
  }, [graph, invalidIds, names, issueMap, nodeRuns, badges, stale, canWrite, collapsed, boxErrors, onAddSub, noteChange, noteRemove, groupRename, groupUngroup, groupToggle, groupDelete])
  useEffect(() => {
    const hidden = collapsedMembers(graph, collapsed)
    setRfEdges(cur =>
      graph.edges.flatMap((e): Edge[] => {
        const ends = collapseEdge(e, hidden)
        if (!ends) return []
        const selected = cur.find(c => c.id === e.id)?.selected
        if (!isMainEdge(e)) return [{ ...subEdgeProps(e), selected }]
        const taken = takenEdges?.has(e.id)
        const count = itemCounts?.[e.id]
        const label = [e.fromPort === 'out' ? '' : portName(graphRef.current.nodes.find(n => n.id === e.from), e.fromPort, tw), count !== undefined ? IT.items(count) : showCounts && overlay.counts ? `${overlay.counts[e.id] ?? 0}×` : ''].filter(Boolean).join(' · ')
        // A node with several inputs (Merge) has a handle per slot; the edge lands on the one it names.
        const target = graphRef.current.nodes.find(n => n.id === e.to)
        const slots = target && multiInputs(target)
        return [{
          id: e.id, source: e.from, sourceHandle: e.fromPort, target: e.to, targetHandle: slots ? slotOf(slots, e.toPort) : 'in',
          label: label || undefined, markerEnd: { type: MarkerType.ArrowClosed },
          selected: cur.find(c => c.id === e.id)?.selected,
          ...(takenEdges ? { style: taken ? { stroke: '#22c55e', strokeWidth: 2.5 } : { opacity: 0.4 }, animated: !!taken } : {}),
          ...ends,
        }]
      })
    )
  }, [graph, collapsed, overlay.counts, takenEdges, showCounts, tw, itemCounts])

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
        // A builder's box moved: its nodes move with it (those dragged along in the selection already have their own position).
        const shift = new Map<string, { x: number; y: number }>()
        for (const [id, p] of moved) {
          if (!id.startsWith(GROUP_PREFIX)) continue
          const grp = (g.groups ?? []).find(x => x.id === id.slice(GROUP_PREFIX.length))
          const b = grp && groupBox(g, grp)
          if (!grp || !b || (p.x === b.x && p.y === b.y)) continue
          for (const m of grp.nodes) if (!moved.has(m)) shift.set(m, { x: p.x - b.x, y: p.y - b.y })
        }
        let next: WorkflowGraph = {
          ...g,
          nodes: g.nodes.map(n => (moved.has(n.id) ? { ...n, position: moved.get(n.id)! } : shift.has(n.id) ? { ...n, position: { x: n.position.x + shift.get(n.id)!.x, y: n.position.y + shift.get(n.id)!.y } } : n)),
          ...(g.notes ? { notes: g.notes.map(n => (moved.has(`${NOTE_PREFIX}${n.id}`) ? { ...n, position: moved.get(`${NOTE_PREFIX}${n.id}`)! } : n)) } : {}),
        }
        for (const id of gone) {
          if (id.startsWith(GROUP_PREFIX)) {
            // Deleting a builder deletes what is in it; Ungroup keeps the nodes.
            const grp = (next.groups ?? []).find(x => x.id === id.slice(GROUP_PREFIX.length))
            for (const m of grp?.nodes ?? []) next = removeNode(next, m)
            continue
          }
          const noteId = id.startsWith(NOTE_PREFIX) ? id.slice(NOTE_PREFIX.length) : null
          next = noteId ? { ...next, notes: (next.notes ?? []).filter(n => n.id !== noteId) } : removeNode(next, id)
        }
        return next
      }, moved.size && !gone.size ? 'move' : undefined)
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
      if (c.sourceHandle?.startsWith(SUB_PREFIX) || c.targetHandle?.startsWith(SLOT_PREFIX)) {
        const kind = (c.sourceHandle?.startsWith(SUB_PREFIX) ? c.sourceHandle.slice(SUB_PREFIX.length) : c.targetHandle?.slice(SLOT_PREFIX.length)) as SubNodeKind | undefined
        if (!kind || connectRefusal(graphRef.current, c)) return
        return edit(g => joinParentGroup({ ...g, edges: connectSubEdge(g.edges, c.source!, kind, c.target!) }, c.target!))
      }
      if (isItemsGraph(graphRef.current)) {
        const toPort = c.targetHandle && c.targetHandle !== 'in' ? c.targetHandle : undefined
        return edit(g => ({ ...g, edges: connectItems(g.edges, c.source!, c.sourceHandle || 'out', c.target!, toPort) }))
      }
      edit(g => ({ ...g, edges: connectEdge(g.edges, c.source!, c.sourceHandle || 'out', c.target!) }))
    },
    [edit]
  )
  // A refused drop onto a handle says why; dropping on empty canvas stays silent.
  const onConnectEnd = useCallback(
    (_: unknown, st: { isValid: boolean | null; fromHandle: { id?: string | null } | null; toHandle: { id?: string | null } | null; fromNode: { id: string } | null; toNode: { id: string } | null }) => {
      if (st.isValid !== false || !st.toNode || !st.fromNode) return
      const why = connectRefusal(graphRef.current, { source: st.fromNode.id, target: st.toNode.id, sourceHandle: st.fromHandle?.id, targetHandle: st.toHandle?.id })
      // i18n-keys: controller.workflows.canvas.connect.*
      if (why) toast.error(tw(`canvas.connect.${why}`))
    },
    [toast, tw]
  )

  const viewCentre = () => {
    const r = wrapRef.current?.getBoundingClientRect()
    return r ? flow.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 }) : { x: 80, y: 80 }
  }

  function addNode(input: PaletteDrop | string, at?: { x: number; y: number }, via?: { edgeId?: string; after?: string; parent?: string; kind?: SubNodeKind }) {
    if (!canWrite) return
    const drop: PaletteDrop = typeof input === 'string' ? { type: input } : input
    if (drop.block) return addBlock(drop.block, at, via)
    const type = drop.type
    if (!type) return
    if (isTrigger({ type }) && triggerOf(graph) && !itemsMode) return toast.error(tw('editor.oneTrigger'))
    let pos = at
    const after = via?.after ? graph.nodes.find(n => n.id === via.after) : null
    if (!pos && after) pos = { x: after.position.x + NODE_WIDTH + COL_GAP, y: after.position.y }
    if (!pos) {
      const centre = viewCentre()
      const k = added.current++ % 6
      pos = { x: centre.x - 112 + k * GRID, y: centre.y - 40 + k * GRID }
    }
    const node = makeNode(type, graph.nodes.map(n => n.id), pos, presetOf(drop))
    pendingSelect.current = new Set([node.id])
    // Dropped inside a builder's box: the node joins that builder.
    const box = at ? groupAt(graph, at) : undefined
    const spec = nodeSpec(type)
    const addMain = () => {
      if (via?.edgeId) {
        if (isTrigger(node)) return toast.error(tw('editor.triggerMiddle'))
        return edit(g => insertOnEdge(g, via.edgeId!, node))
      }
      const port = after && !isTrigger(node) ? freePort(graph, after.id) : null
      edit(g => intoBox({ ...g, nodes: [...g.nodes, node], edges: after && port ? connectEdge(g.edges, after.id, port, node.id) : g.edges }, node.id, box?.id))
    }
    // A pure sub-node (a chat model, a tool) only exists under a parent; any other node is a sub-node only when added from a connector.
    const pureSub = !!spec?.subNode && nodePorts(node).length === 0
    const subKind = via?.edgeId ? undefined : via?.kind ?? (pureSub ? spec?.subNode : undefined)
    if (!subKind) return addMain()
    // From a connector: under that parent. Otherwise under the picked parent with a free matching slot (or one in the builder it was dropped on).
    const withNode = { ...graph, nodes: [...graph.nodes, node] }
    const linkTo = (id?: string) => ({ source: node.id, target: id, sourceHandle: `${SUB_PREFIX}${subKind}`, targetHandle: `${SLOT_PREFIX}${subKind}` })
    const chosen = graph.nodes.find(n => n.id === (via?.parent ?? via?.after ?? selectedId))
    const parent = chosen && !connectRefusal(withNode, linkTo(chosen.id)) ? chosen : box ? graph.nodes.find(n => box.nodes.includes(n.id) && !connectRefusal(withNode, linkTo(n.id))) : undefined
    if (!parent) return edit(g => intoBox({ ...g, nodes: [...g.nodes, node] }, node.id, box?.id))
    const siblings = graph.edges.filter(e => e.kind === subKind && e.to === parent.id).length
    const below = at ?? { x: parent.position.x + siblings * (SUB_WIDTH + GRID), y: parent.position.y + cardHeight(parent, graph.edges) + GRID * 3 }
    edit(g => joinParentGroup({ ...g, nodes: [...g.nodes, { ...node, position: { x: snap(below.x), y: snap(below.y) } }], edges: connectSubEdge(g.edges, node.id, subKind, parent.id) }, parent.id))
  }

  /** A block from the palette: its nodes, attached to one another, in one frame. */
  function addBlock(id: string, at?: { x: number; y: number }, via?: { edgeId?: string; after?: string }) {
    const preset = blockPresets().find(b => b.id === id)
    if (!preset) return
    const after = via?.after ? graph.nodes.find(n => n.id === via.after) : null
    let pos = at
    if (!pos && after) pos = { x: after.position.x + NODE_WIDTH + COL_GAP, y: after.position.y }
    if (!pos) {
      const c = viewCentre()
      pos = { x: c.x - NODE_WIDTH / 2, y: c.y - 120 }
    }
    const b = instantiateBlock(preset, graph, { x: snap(pos.x), y: snap(pos.y) }, { agents: agentsBySlug() })
    if (!b) return
    const [main, ...rest] = b.nodes
    if (isTrigger(main) && triggerOf(graph) && !itemsMode) return toast.error(tw('editor.oneTrigger'))
    pendingSelect.current = new Set([`${GROUP_PREFIX}${b.group.id}`])
    edit(g => {
      let next: WorkflowGraph = via?.edgeId ? insertOnEdge(g, via.edgeId, main) : { ...g, nodes: [...g.nodes, main] }
      const port = !via?.edgeId && after && !isTrigger(main) ? freePort(next, after.id) : null
      next = { ...next, nodes: [...next.nodes, ...rest], edges: [...(port && after ? connectEdge(next.edges, after.id, port, main.id) : next.edges), ...b.edges], groups: [...(next.groups ?? []), b.group] }
      return next
    })
  }

  // A recipe names its agent skill by slug; the draft stores the id.
  const agentsBySlug = () => Object.fromEntries(options.agents.flatMap(a => (a.slug ? [[a.slug, a.id]] : [])))

  function addNote() {
    if (!canWrite) return
    if ((graph.notes?.length ?? 0) >= MAX_NOTES) return toast.error(tw('editor.tooManyNotes', { count: MAX_NOTES }))
    const c = viewCentre()
    const n = newNote((graph.notes ?? []).map(x => x.id), { x: snap(c.x - DEFAULT_NOTE_SIZE.width / 2), y: snap(c.y - DEFAULT_NOTE_SIZE.height / 2) })
    pendingSelect.current = new Set([`${NOTE_PREFIX}${n.id}`])
    edit(g => ({ ...g, notes: [...(g.notes ?? []), n] }))
  }

  const selectedId = rfNodes.find(n => n.selected && n.type === 'wf')?.id ?? null
  const selected: WorkflowNode | null = graph.nodes.find(n => n.id === selectedId) ?? null
  // A picked node wins over a picked builder, so a box selection of both opens the node.
  const selectedBoxId = selectedId ? null : (rfNodes.find(n => n.selected && n.type === 'builder')?.id.slice(GROUP_PREFIX.length) ?? null)
  const selectedBox = graph.groups?.find(g => g.id === selectedBoxId) ?? null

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
  // Picking a node or a builder shows its form, so a settings or versions panel makes way.
  useEffect(() => {
    if (selectedId || selectedBoxId) setSide(null)
  }, [selectedId, selectedBoxId])

  function selectBuilder(id: string) {
    setRfNodes(cur => cur.map(n => ({ ...n, selected: n.id === `${GROUP_PREFIX}${id}` })))
    setSide(null)
  }
  /** A click inside a frame picks its builder: the frame itself lets the pointer through, so the canvas can be dragged. */
  function onPaneClick(e: { clientX: number; clientY: number }) {
    const box = groupAt({ ...graph, groups: graph.groups?.filter(g => !collapsed.has(g.id)) }, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }))
    // After React Flow has cleared the selection for this click.
    if (box) setTimeout(() => selectBuilder(box.id), 0)
  }

  function focusNode(id: string) {
    setRfNodes(cur => cur.map(n => ({ ...n, selected: n.id === id })))
    // A node inside a collapsed builder opens it first.
    const gid = groupOf(graphRef.current, id)?.id
    const wasShut = !!gid && collapsed.has(gid)
    if (wasShut) setCollapsed(cur => new Set([...cur].filter(x => x !== gid)))
    const go = () => flow.fitView({ nodes: [{ id }], duration: 300, maxZoom: 1.2 })
    if (wasShut) setTimeout(go, 80)
    else go()
  }

  // ---- undo, clipboard, layout, shortcuts ----
  const selectedNodeIds = () => rfNodes.filter(n => n.selected && n.type === 'wf').map(n => n.id)
  const selectedNoteIds = () => rfNodes.filter(n => n.selected && n.type === 'note').map(n => n.id.slice(NOTE_PREFIX.length))
  const selectedGroupIds = () => rfNodes.filter(n => n.selected && n.type === 'builder').map(n => n.id.slice(GROUP_PREFIX.length))
  /** The picked nodes, with everything in a picked builder. */
  const pickedNodeIds = () => {
    const boxes = new Set(selectedGroupIds())
    return [...new Set([...selectedNodeIds(), ...(graphRef.current.groups ?? []).filter(g => boxes.has(g.id)).flatMap(g => g.nodes)])]
  }
  const selectedEdgeId = rfEdges.find(e => e.selected && graph.edges.some(x => x.id === e.id && isMainEdge(x)))?.id ?? null

  // History steps are applied whole: the graph comes back as it was, selection stays by id.
  function applyGraph(g: WorkflowGraph) {
    graphRef.current = g
    rev.current += 1
    setGraph(g)
    setSave('dirty')
  }
  function undo() {
    if (!canWrite) return
    const g = history.undo(graphRef.current)
    if (g) applyGraph(g)
  }
  function redo() {
    if (!canWrite) return
    const g = history.redo(graphRef.current)
    if (g) applyGraph(g)
  }

  function pasteFrag(frag: GraphFragment, offset?: { x: number; y: number }) {
    if (!canWrite) return
    let off = offset
    if (!off) {
      // From the clipboard: the pasted block's top-left lands at the middle of the view.
      const xs = [...frag.nodes.map(n => n.position?.x ?? 0), ...(frag.notes ?? []).map(n => n.position?.x ?? 0)]
      const ys = [...frag.nodes.map(n => n.position?.y ?? 0), ...(frag.notes ?? []).map(n => n.position?.y ?? 0)]
      const c = viewCentre()
      off = { x: c.x - Math.min(...xs) - NODE_WIDTH / 2, y: c.y - Math.min(...ys) - 40 }
    }
    const r = pasteFragment(graphRef.current, frag, off)
    if (!r.nodeIds.length && !r.noteIds.length) return toast.error(tw('editor.nothingToPaste'))
    if ((r.graph.notes?.length ?? 0) > MAX_NOTES) return toast.error(tw('editor.tooManyNotes', { count: MAX_NOTES }))
    pendingSelect.current = new Set([...r.nodeIds, ...r.noteIds.map(i => `${NOTE_PREFIX}${i}`)])
    edit(() => r.graph)
  }
  // n8n JSON (a pasted selection or an imported file) lands on the canvas like a paste; the warnings say what did not carry over.
  async function importN8n(json: unknown) {
    if (!canWrite) return
    const r = await importN8nJson(json)
    if (!r.ok) return toast.error(r.error)
    const g = r.data.graph
    pasteFrag({ nodes: g.nodes, edges: g.edges, ...(g.notes?.length ? { notes: g.notes } : {}) })
    if (r.data.warnings.length) toast.error(`Imported with ${r.data.warnings.length} note${r.data.warnings.length === 1 ? '' : 's'}: ${r.data.warnings.slice(0, 3).join('; ')}${r.data.warnings.length > 3 ? '…' : ''}`)
    else toast.success(`Imported ${g.nodes.length} node${g.nodes.length === 1 ? '' : 's'} from n8n`)
  }
  async function importFile(file: File | undefined) {
    if (!file) return
    if (n8nFile.current) n8nFile.current.value = ''
    const json = looksLikeN8n(await file.text())
    if (!json) return toast.error('That file is not an n8n workflow')
    await importN8n(json)
  }
  async function exportN8n() {
    await saveNow()
    const r = await exportN8nJson(workflowId)
    if (!r.ok) return toast.error(r.error)
    const blob = new Blob([JSON.stringify(r.data.json, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${(wf?.name || 'workflow').replace(/[^\w.-]+/g, '_')}.n8n.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    if (r.data.warnings.length) toast.error(`Exported; not carried over: ${r.data.warnings.slice(0, 3).join('; ')}`)
  }
  function selectionFragment(): GraphFragment | null {
    const ids = pickedNodeIds()
    const noteIds = selectedNoteIds()
    if (!ids.length && !noteIds.length) return null
    return fragmentOf(graphRef.current, ids, noteIds)
  }
  function duplicate() {
    const f = selectionFragment()
    if (f) pasteFrag(f, { x: GRID * 2, y: GRID * 2 })
  }
  function toggleDisabled() {
    if (!canWrite) return
    const ids = new Set(pickedNodeIds().filter(id => !isTrigger({ type: graphRef.current.nodes.find(n => n.id === id)?.type ?? '' })))
    if (!ids.size) return
    const allOff = graphRef.current.nodes.filter(n => ids.has(n.id)).every(n => n.disabled)
    edit(g => ({
      ...g,
      nodes: g.nodes.map(n => {
        if (!ids.has(n.id)) return n
        const { disabled: _d, ...rest } = n
        return allOff ? rest : { ...rest, disabled: true }
      }),
    }))
  }
  function tidy() {
    if (!canWrite || !graph.nodes.length) return
    const origin = { x: Math.min(...graph.nodes.map(n => n.position.x)), y: Math.min(...graph.nodes.map(n => n.position.y)) }
    // Main flow first, leaving sub-nodes out; then each parent's sub-nodes go in a row under it.
    const sub = subEdges(graph.edges)
    const main = graph.nodes.filter(n => !isSubCard(n, graph.edges))
    const mainEdges = graph.edges.filter(isMainEdge).map(e => ({ from: e.from, to: e.to }))
    const heights = Object.fromEntries(main.map(n => [n.id, cardHeight(n, graph.edges)]))
    const pos = tidyLayout(main.map(n => ({ id: n.id, height: heights[n.id] + subExtra(n.id, sub) })), mainEdges, origin)
    Object.assign(pos, placeSubNodes(Object.fromEntries(main.filter(n => pos[n.id]).map(n => [n.id, pos[n.id]])), heights, sub))
    edit(g => ({ ...g, nodes: g.nodes.map(n => (pos[n.id] ? { ...n, position: { x: snap(pos[n.id].x), y: snap(pos[n.id].y) } } : n)) }))
    setTimeout(() => flow.fitView({ duration: 300, maxZoom: 1 }), 60)
  }
  const fit = () => flow.fitView({ duration: 300, maxZoom: 1 })
  function groupSelection() {
    if (!canWrite) return
    const ids = pickedNodeIds()
    if (!ids.length) return
    const r = groupNodes(graphRef.current, ids)
    if (!r.groupId) return
    pendingSelect.current = new Set([`${GROUP_PREFIX}${r.groupId}`])
    edit(() => r.graph)
  }
  /** Ungroups the picked builders, else the builders the picked nodes are in. */
  function ungroupSelection() {
    if (!canWrite) return
    const g0 = graphRef.current
    const ids = new Set([...selectedGroupIds(), ...selectedNodeIds().map(id => groupOf(g0, id)?.id).filter((x): x is string => !!x)])
    if (ids.size) edit(g => [...ids].reduce(ungroup, g))
  }
  /** What the right-click menu offers for what was clicked: group, ungroup, collapse or expand, delete a builder. */
  function openMenu(e: { preventDefault: () => void; clientX: number; clientY: number }, node?: Node) {
    e.preventDefault()
    if (!canWrite) return
    const g0 = graphRef.current
    const gid = node?.type === 'builder' ? node.id.slice(GROUP_PREFIX.length) : node?.type === 'wf' ? groupOf(g0, node.id)?.id : undefined
    if (node && !node.selected) setRfNodes(cur => cur.map(n => ({ ...n, selected: n.id === node.id })))
    const x = act.current
    const items: MenuItem[] = []
    if (node && node.type !== 'note') items.push({ id: 'group', label: tw('editor.group'), icon: <Group size={14} />, onSelect: () => x.groupSelection() })
    if (gid) {
      items.push({ id: 'ungroup', label: tw('editor.ungroup'), icon: <Ungroup size={14} />, onSelect: () => ungroupById(gid) })
      items.push(collapsed.has(gid)
        ? { id: 'expand', label: tw('canvas.builder.expand'), icon: <ChevronRight size={14} />, onSelect: () => groupToggle(gid) }
        : { id: 'collapse', label: tw('canvas.builder.collapse'), icon: <ChevronDown size={14} />, onSelect: () => groupToggle(gid) })
      items.push({ id: 'delete', label: tw('canvas.builder.delete'), icon: <Trash2 size={14} />, danger: true, onSelect: () => groupDelete(gid) })
    }
    if (items.length) setMenu({ x: e.clientX, y: e.clientY, items })
  }
  const ungroupById = (id: string) => edit(g => ungroup(g, id))
  // Delete key on a picked builder: ask first whether its nodes go too.
  const beforeDelete = useCallback(
    async ({ nodes, edges }: { nodes: Node[]; edges: Edge[] }) => {
      const ids = nodes.filter(n => n.type === 'builder').map(n => n.id.slice(GROUP_PREFIX.length))
      if (!ids.length) return { nodes, edges }
      const answer = await new Promise<'keep' | 'delete' | 'cancel'>(resolve => setDeleteAsk({ ids, resolve }))
      if (answer === 'cancel') return false
      if (answer === 'delete') return { nodes, edges }
      edit(g => ids.reduce(ungroup, g))
      const rest = nodes.filter(n => n.type !== 'builder')
      return rest.length || edges.length ? { nodes: rest, edges } : false
    },
    [edit]
  )

  function selectAll() {
    setRfNodes(cur => cur.map(n => ({ ...n, selected: true })))
  }
  /** Items engine: pins (or with null unpins) a node's output in graph.pinData. */
  function pinItems(nodeId: string, items: { json: Record<string, unknown> }[] | null) {
    edit(g => {
      const pins = { ...(g.pinData ?? {}) }
      if (items) pins[nodeId] = items
      else delete pins[nodeId]
      const { pinData: _drop, ...rest } = g
      return Object.keys(pins).length ? { ...rest, pinData: pins } : rest
    })
  }
  /** Items engine: runs the whole workflow or one node, then keeps the response's run data for the canvas and the node view. */
  const runItems = (mode: 'workflow' | 'step', nodeId?: string | null) => void itemsRun.execute(mode, nodeId)
  const failure = itemsRun.failure
  const failedNode = failure?.nodeId ? graph.nodes.find(n => n.id === failure.nodeId) : undefined
  const failedName = failedNode ? words.title(failedNode) : null
  const toastError = toast.error
  useEffect(() => {
    if (failure) toastError(IT.failedAt(failedName ?? IT.ranFailed, failure.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failure])
  // C7: the node data panel's Test step pins its output on the draft through the same save path.
  function pinOutput(nodeId: string, output: Record<string, unknown>, port: string | undefined, runId: string | null) {
    edit(g => ({ ...g, nodes: g.nodes.map(n => (n.id === nodeId ? { ...n, pinned: { port: port ?? nodePorts(n)[0] ?? 'out', output, ...(runId ? { runId } : {}) } } : n)) }))
  }
  function pinFromRun(): { pinned: number; skipped: number } {
    if (!overlay.detail) return { pinned: 0, skipped: 0 }
    const r = pinsFromSteps(graphRef.current, overlay.detail.steps, overlay.detail.run.id)
    if (r.pinned.length) {
      edit(() => r.graph)
      setStale(cur => {
        const next = new Set(cur)
        r.pinned.forEach(id => next.delete(id))
        return next
      })
    }
    return { pinned: r.pinned.length, skipped: r.skipped }
  }

  // The handlers are read through a ref so the listeners below are added once and always see the current graph.
  const act = useRef({ undo, redo, duplicate, toggleDisabled, tidy, fit, selectAll, groupSelection, ungroupSelection, paste: pasteFrag, fragment: selectionFragment, openSearch: () => setSearch({ edgeId: selectedEdgeId ?? undefined }), itemsMode, importN8n })
  act.current = { undo, redo, duplicate, toggleDisabled, tidy, fit, selectAll, groupSelection, ungroupSelection, paste: pasteFrag, fragment: selectionFragment, openSearch: () => setSearch({ edgeId: selectedEdgeId ?? undefined }), itemsMode, importN8n }
  useEffect(() => {
    if (isMobile) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTextTarget(e.target)) return
      const a = matchShortcut(e)
      if (!a || a === 'delete') return // Delete is React Flow's own
      // Single keys act only on the canvas or the page itself; with a modifier they work anywhere, the inspector included.
      const t = e.target as HTMLElement | null
      const onCanvas = t === document.body || !!(t && wrapRef.current?.contains(t))
      if (!e.ctrlKey && !e.metaKey && !onCanvas) return
      e.preventDefault()
      const x = act.current
      if (a === 'undo') x.undo()
      else if (a === 'redo') x.redo()
      else if (a === 'duplicate') x.duplicate()
      else if (a === 'disable') x.toggleDisabled()
      else if (a === 'fit') x.fit()
      else if (a === 'tidy') x.tidy()
      else if (a === 'selectAll') x.selectAll()
      else if (a === 'search') x.openSearch()
      else if (a === 'group') x.groupSelection()
      else if (a === 'ungroup') x.ungroupSelection()
    }
    const selecting = () => !!window.getSelection()?.toString()
    const onCopy = (e: ClipboardEvent) => {
      if (isTextTarget(e.target) || selecting()) return
      const f = act.current.fragment()
      if (!f) return
      e.clipboardData?.setData('text/plain', fragmentText(f))
      e.preventDefault()
    }
    const onPaste = (e: ClipboardEvent) => {
      if (isTextTarget(e.target)) return
      const text = e.clipboardData?.getData('text/plain') ?? ''
      const f = parseFragment(text)
      if (!f) {
        // n8n nodes copied from n8n (or a workflow file's text) paste in as items nodes.
        const n8n = act.current.itemsMode ? looksLikeN8n(text) : null
        if (!n8n) return
        e.preventDefault()
        void act.current.importN8n(n8n)
        return
      }
      e.preventDefault()
      act.current.paste(f)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('copy', onCopy)
    document.addEventListener('paste', onPaste)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('copy', onCopy)
      document.removeEventListener('paste', onPaste)
    }
  }, [isMobile])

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
      if (failures.current++ === 0) toast.error(data.error || tw('editor.draftSaveFailed'))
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
  // A test runs the saved draft, so opening the test panel saves pending edits first.
  useEffect(() => {
    if (panel === 'test' && canWrite && save === 'dirty') void saveNow()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel])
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
    if (!ok) return toast.error(data.error || tw('editor.saveFailed'))
    if (data.workflow) draftRev.current = revOf(data.workflow)
    if (data.workflow) setDetail(d => (d ? { ...d, workflow: { ...d.workflow, ...data.workflow! } } : d))
  }

  async function publish() {
    setBusy('publish')
    if (save !== 'saved' && !(await saveNow())) return setBusy(null)
    const { ok, data } = await api<{ unchanged?: boolean; version?: { version: number } }>(`${WF_API}/${workflowId}/publish`, { method: 'POST', json: note.trim() ? { note: note.trim() } : {} })
    setBusy(null)
    if (!ok) return toast.error(data.error || tw('editor.publishFailed'))
    setNote('')
    toast.success(data.unchanged ? tw('editor.nothingNew', { version: data.version?.version ?? '' }) : tw('editor.published'))
    await load()
  }

  async function setStatus(status: 'active' | 'paused') {
    setBusy('status')
    const { ok, data } = await api(`${WF_API}/${workflowId}/status`, { method: 'POST', json: { status } })
    setBusy(null)
    if (!ok) return toast.error(data.error || (status === 'active' ? tw('editor.activateFailed') : tw('editor.pauseFailed')))
    toast.success(status === 'active' ? tw('editor.activated') : tw('editor.paused'))
    await load()
  }

  async function rotate() {
    setBusy('webhook')
    const { ok, data } = await api<{ token: string; url: string }>(`${WF_API}/${workflowId}/webhook`, { method: 'POST' })
    setBusy(null)
    if (!ok) return toast.error(data.error || tw('editor.webhook.rotateFailed'))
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
    toast.success(tw('editor.restored'))
  }

  async function reloadAfterTakeOver() {
    rev.current = 0
    await load()
    setSave('saved')
    toast.success(tw('takeOver.made'))
  }

  // The test form's pinned data lives on the trigger's config.sample and goes out through the draft's own save.
  const triggerNode = triggerOf(graph)
  const testSample = Array.isArray(triggerNode?.config?.sample) ? (triggerNode!.config!.sample as Record<string, unknown>[]) : undefined
  function saveSample(rows: Record<string, unknown>[]) {
    const t = triggerOf(graphRef.current)
    if (!t || !canWrite) return
    patchNode(t.id, { config: { ...t.config, sample: rows } })
    void saveNow()
  }

  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => toast.success(tw('editor.webhook.copied')), () => toast.error(tw('editor.webhook.copyFailed')))

  const closeRun = () => {
    setSelectedRunId(null)
    router.replace(pathname)
  }
  const graphFor = useCallback((versionId: string) => detail?.versions.find(v => v.id === versionId)?.graph ?? graphRef.current, [detail])

  if (error) return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!detail || !wf) return <div className="h-[480px] animate-pulse rounded-xl border border-border-default bg-surface-elevated" />

  const current = detail.versions.find(v => v.id === wf.current_version_id)
  const published = !!current
  // The saved draft against the published version (both as the server stores them); an unsaved edit is a change too.
  const changed = published && (save !== 'saved' || stableJson(wf.draft_graph) !== stableJson(current!.graph))
  const state = workflowState(wf.status, published)
  // i18n-keys: controller.workflows.editor.state.*
  const stateLabel = tw(`editor.state.${STATE_KEYS[state.label]}`)
  const hasWebhook = graph.nodes.some(n => isWebhookTrigger(n.type))
  const issues = [...validation.errors.map(i => ({ ...i, level: 'error' as const })), ...validation.warnings.map(i => ({ ...i, level: 'warning' as const }))]
  const saveText = !canWrite ? tw('editor.save.readOnly') : save === 'saving' ? tw('editor.save.saving') : save === 'dirty' ? tw('editor.save.unsaved') : save === 'error' ? tw('editor.save.failed') : tw('editor.save.saved')
  const dis = !canWrite

  const activeToggle = (
    <Toggle
      label={tw('editor.active')}
      checked={wf.status === 'active'}
      disabled={dis || !!busy || (!published && wf.status !== 'active')}
      onChange={on => setStatus(on ? 'active' : 'paused')}
    />
  )
  const publishedBadge = published && <Badge tone={changed ? 'amber' : 'green'}>{changed ? tw('editor.publishedChanged', { version: current!.version }) : tw('editor.publishedVersion', { version: current!.version })}</Badge>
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
          <Badge tone={state.tone}>{stateLabel}</Badge>
          {publishedBadge}
          <div className="ms-auto">{activeToggle}</div>
        </div>
        <DesktopOnlyNotice title={tw('editor.mobileTitle')} message={tw('editor.mobileMessage')} />
        {runs}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* TextInput always carries w-full, so widths go on a wrapper; groups wrap whole, never mid-group. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="editor-header">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <div className="w-64 max-w-full shrink-0">
            <TextInput aria-label={tw('editor.name')} disabled={dis} value={name} onChange={e => setName(e.target.value)} onBlur={() => name.trim() && name.trim() !== wf.name && patchMeta({ name: name.trim() })} />
          </div>
          <Badge tone={state.tone}>{stateLabel}</Badge>
          {publishedBadge}
          <span className={`whitespace-nowrap text-xs ${save === 'error' ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`} aria-live="polite">
            {saveText}
            {save === 'error' && canWrite && (
              <button type="button" className="ms-1.5 underline" onClick={() => void saveNow()}>
                {tw('editor.retry')}
              </button>
            )}
          </span>
        </div>
        <div className="ms-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
          <div className="flex items-center gap-2">
            {activeToggle}
            <IconButton icon={Save} label={tw('editor.saveDraft')} disabled={dis || save === 'saved' || save === 'saving'} onClick={() => void saveNow()} />
          </div>
          <div className="flex items-center gap-2">
            <div className="w-52 shrink-0">
              <TextInput aria-label={tw('editor.versionNote')} disabled={dis} maxLength={200} value={note} onChange={e => setNote(e.target.value)} placeholder={tw('editor.versionNotePlaceholder')} />
            </div>
            <button type="button" className={btnPrimary} disabled={dis || !!busy || !validation.ok} onClick={publish}>
              <Upload size={14} aria-hidden /> {tw('editor.publish')}
            </button>
          </div>
          <div className="flex items-center gap-1">
            <IconButton icon={Settings} label={tw('workflowSettings.title')} onClick={() => setSide(p => (p === 'settings' ? null : 'settings'))} />
            <IconButton icon={History} label={tw('versions.title')} onClick={() => setSide(p => (p === 'versions' ? null : 'versions'))} />
            <TakeOverButton workflowId={workflowId} disabled={dis} draftRev={revOf(wf)} onDone={reloadAfterTakeOver} />
            <IconButton icon={BarChart3} label={tw('kpis.open')} href={`/workflows/${workflowId}/kpis`} />
            <IconButton icon={Sparkles} label={tw('assistant.title')} onClick={() => setSide(p => (p === 'assistant' ? null : 'assistant'))} />
            <IconButton icon={FlaskConical} label={tw('editor.testRun')} onClick={() => setPanel(p => (p === 'test' ? null : 'test'))} />
            {hasWebhook && <IconButton icon={Webhook} label={tw('editor.webhook.title')} onClick={() => setPanel(p => (p === 'webhook' ? null : 'webhook'))} />}
          </div>
        </div>
      </div>

      {conflict && canWrite && (
        <div role="alert" data-testid="draft-conflict" className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
          <span className="min-w-0 break-words">
            {tw('editor.conflict.savedElsewhere', { name: conflict.saved_by ?? tw('editor.conflict.someone'), time: fmt.date(conflict.saved_at, { hour: 'numeric', minute: '2-digit', second: '2-digit' }) })}
          </span>
          <span className="ms-auto flex gap-2">
            <button type="button" className={btnGhost} onClick={() => void reloadTheirs()}>
              {tw('editor.conflict.reload')}
            </button>
            <button type="button" className={btnPrimary} onClick={keepMine}>
              {tw('editor.conflict.keep')}
            </button>
          </span>
        </div>
      )}

      {panel === 'test' && (
        <TestRunForm workflowId={workflowId} disabled={dis} inputs={workflowInputs(graph)} subject={subjectInput(graph)} sample={testSample} onSaveSample={saveSample} onStarted={() => setRunsKey(k => k + 1)} />
      )}
      {panel === 'webhook' && hasWebhook && (
        <Card
          title={tw('editor.webhook.title')}
          hint={tw('editor.webhook.hint')}
          action={<IconButton icon={KeyRound} label={hook ? tw('editor.webhook.rotateAgain') : tw('editor.webhook.rotate')} disabled={dis || busy === 'webhook'} onClick={rotate} />}
        >
          {hook ? (
            <div className="space-y-2 text-sm">
              <p className="text-xs text-amber-700 dark:text-amber-400">{tw('editor.webhook.shownOnce')}</p>
              {([[tw('editor.webhook.url'), tw('editor.webhook.copyUrl'), hook.url], [tw('editor.webhook.secret'), tw('editor.webhook.copySecret'), hook.token]] as const).map(([k, copyLabel, v]) => (
                <div key={k} className="flex items-center gap-2">
                  <span className="w-14 shrink-0 break-words text-xs text-foreground-muted">{k}</span>
                  <code dir="ltr" className="min-w-0 flex-1 truncate rounded bg-surface-secondary px-2 py-1 text-xs" title={v}>{v}</code>
                  <IconButton icon={Copy} label={copyLabel} onClick={() => copy(v)} />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-foreground-muted">{tw('editor.webhook.hidden')}</p>
          )}
        </Card>
      )}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[208px_minmax(0,1fr)_288px]">
        <aside className="max-h-[calc(100vh-16rem)] min-h-[520px] overflow-y-auto rounded-xl border border-border-default bg-surface-elevated p-3 lg:order-1">
          <Palette itemsMode={itemsMode} onAdd={drop => addNode(drop)} onAddBlock={id => addNode({ block: id })} onAddNote={addNote} disabled={dis} />
        </aside>
        <div
          ref={wrapRef}
          className="relative h-[calc(100vh-16rem)] min-h-[520px] min-w-0 overflow-hidden rounded-xl border border-border-default bg-surface lg:order-2"
          data-testid="wf-canvas"
          onDragOver={e => {
            if (canWrite && e.dataTransfer.types.includes(DRAG_TYPE)) {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
            }
          }}
          onDrop={e => {
            const drop = decodeDrop(e.dataTransfer.getData(DRAG_TYPE))
            if (!drop || !canWrite) return
            e.preventDefault()
            const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY })
            addNode(drop, { x: p.x - 112, y: p.y - 20 })
          }}
        >
          <ReactFlow
            dir="ltr"
            nodes={rfNodes}
            edges={rfEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onConnectEnd={onConnectEnd}
            onEdgeDoubleClick={(_, edge) => canWrite && graph.edges.some(e => e.id === edge.id && isMainEdge(e)) && setSearch({ edgeId: edge.id })}
            isValidConnection={c => !!c.source && !!c.target && !connectRefusal(graph, c)}
            snapToGrid
            snapGrid={[GRID, GRID]}
            nodesDraggable={canWrite}
            nodesConnectable={canWrite}
            deleteKeyCode={canWrite ? ['Backspace', 'Delete'] : null}
            onBeforeDelete={beforeDelete}
            onNodeDoubleClick={(_, node) => itemsMode && node.type === 'wf' && setNdvId(node.id)}
            onNodeContextMenu={(e, node) => openMenu(e, node)}
            onSelectionContextMenu={(e, nodes) => openMenu(e, nodes[0])}
            onPaneContextMenu={e => openMenu(e)}
            onPaneClick={onPaneClick}
            fitView={viewport.fitView}
            fitViewOptions={{ maxZoom: 1 }}
            defaultViewport={viewport.defaultViewport}
            onMoveEnd={viewport.onMoveEnd}
            minZoom={0.2}
            proOptions={{ hideAttribution: true }}
            ariaLabelConfig={flowLabels}
          >
            <Background gap={GRID} />
            <Controls showInteractive={false} />
            <MiniMap pannable zoomable nodeColor={n => (n.type === 'note' ? '#fde047' : n.type === 'builder' ? groupStyle((n.data as BuilderGroupData).group).tint : 'var(--color-border-secondary)')} />
          </ReactFlow>
          {/* One column over the canvas: toolbar and run strip wrap, the executions list takes what height is left. */}
          <div className="pointer-events-none absolute bottom-28 start-3 end-3 top-3 z-10 flex flex-col gap-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="nodrag pointer-events-auto flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-border-default bg-surface-elevated p-1 shadow-sm" role="toolbar" aria-label={tw('editor.canvasTools')}>
                {itemsMode && (
                  <button type="button" className={btnPrimary} disabled={dis || !!itemsRun.running || !graph.nodes.length} onClick={() => (onlyChatTrigger(graph.nodes) ? setChatOpen(true) : runItems('workflow'))}>
                    {itemsRun.running === 'workflow' ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Play size={14} aria-hidden />} {itemsRun.running === 'workflow' ? IT.running : IT.executeWorkflow}
                  </button>
                )}
                {chatNode && (
                  <button type="button" data-testid="open-chat" className={btnGhost} aria-pressed={chatOpen} onClick={() => setChatOpen(o => !o)}>
                    <MessageCircle size={14} aria-hidden /> {IT.openChat}
                  </button>
                )}
                <IconButton icon={Plus} label={tw('editor.addNode')} tooltipPosition="bottom" disabled={dis} onClick={() => setSearch({})} />
                <IconButton icon={StickyNoteIcon} label={tw('editor.addNote')} tooltipPosition="bottom" disabled={dis} onClick={addNote} />
                <IconButton icon={Undo2} label={tw('editor.undo')} tooltipPosition="bottom" disabled={dis || !history.canUndo} onClick={undo} />
                <IconButton icon={Redo2} label={tw('editor.redo')} tooltipPosition="bottom" disabled={dis || !history.canRedo} onClick={redo} />
                <IconButton icon={LayoutGrid} label={tw('editor.tidy')} tooltipPosition="bottom" disabled={dis || !graph.nodes.length} onClick={tidy} />
                <IconButton icon={Group} label={tw('editor.group')} tooltipPosition="bottom" disabled={dis || !rfNodes.some(n => n.selected && (n.type === 'wf' || n.type === 'builder'))} onClick={groupSelection} />
                {(graph.groups?.length ?? 0) > 0 && <IconButton icon={Ungroup} label={tw('editor.ungroup')} tooltipPosition="bottom" disabled={dis || !rfNodes.some(n => n.selected && (n.type === 'builder' || (n.type === 'wf' && !!groupOf(graph, n.id))))} onClick={ungroupSelection} />}
                <IconButton icon={Maximize} label={tw('editor.fit')} tooltipPosition="bottom" onClick={fit} />
                <IconButton icon={Activity} label={tw('canvas.executions.title')} tooltipPosition="bottom" onClick={() => setExecOpen(o => !o)} />
                {itemsMode && (
                  <>
                    <IconButton icon={Download} label="Download as n8n file" tooltipPosition="bottom" onClick={() => void exportN8n()} />
                    <IconButton icon={Upload} label="Import from n8n file" tooltipPosition="bottom" disabled={dis} onClick={() => n8nFile.current?.click()} />
                    <span className="hidden"><FileButton ref={n8nFile} aria-label="n8n file" accept=".json,application/json" disabled={dis} onFile={f => void importFile(f)} /></span>
                  </>
                )}
                {selectedEdgeId && !dis && (
                  <button type="button" className={btnGhost} onClick={() => setSearch({ edgeId: selectedEdgeId })}>
                    {tw('editor.insertHere')}
                  </button>
                )}
              </div>
              {selectedRunId && (
                <RunOverlay detail={overlay.detail} error={overlay.error} showCounts={showCounts} countsReady={!!overlay.counts} onToggleCounts={setShowCounts} onDebug={pinFromRun} onClose={() => setSelectedRunId(null)} canWrite={canWrite} />
              )}
            </div>
            {failure && (
              <div role="alert" data-testid="items-run-error" className="nodrag pointer-events-auto flex max-w-xl items-start gap-2 rounded-lg border border-red-500 bg-surface-elevated px-3 py-2 text-xs shadow-sm">
                <TriangleAlert size={14} className="mt-0.5 shrink-0 text-red-600 dark:text-red-400" aria-hidden />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="break-words font-medium text-foreground">{IT.failedAt(failedName ?? IT.ranFailed, failure.message)}</p>
                  {failure.description && <p className="break-words text-foreground-muted">{failure.description}</p>}
                  {failedNode && <button type="button" className="underline" onClick={() => setNdvId(failedNode.id)}>{IT.openNode}</button>}
                </div>
                <button type="button" className="shrink-0 underline" onClick={itemsRun.clearFailure}>{IT.dismiss}</button>
              </div>
            )}
            {execOpen && <ExecutionsSidebar workflowId={workflowId} selectedRunId={selectedRunId} onSelect={setSelectedRunId} onClose={() => setExecOpen(false)} refreshKey={runsKey} />}
          </div>
          {chatNode && chatOpen && (
            <div className="nodrag pointer-events-auto absolute bottom-3 end-3 z-20 h-[360px] w-[420px] max-w-[calc(100%-1.5rem)]">
              <ChatPanel onSend={chat => itemsRun.execute('workflow', chatNode.id, chat)} running={!!itemsRun.running} onClose={() => setChatOpen(false)} />
            </div>
          )}
          {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} label={tw('canvas.menu.label')} onClose={() => setMenu(null)} />}
          {search && (
            <NodeSearch
              // i18n-keys: controller.workflows.canvas.slot.*
              where={search.kind ? tw('canvas.search.addTo', { kind: tw(`canvas.slot.${search.kind}`) }) : search.edgeId ? tw('editor.insertOnConnection') : tw('canvas.search.addNode')}
              slot={search.kind}
              itemsMode={itemsMode}
              // n8n allows several triggers; the older engine has exactly one.
              skip={search.edgeId || (!itemsMode && triggerOf(graph)) ? item => isTrigger({ type: item.type }) : undefined}
              onClose={() => setSearch(null)}
              onPick={drop => {
                const via = search.parent && search.kind ? { parent: search.parent, kind: search.kind } : search.edgeId ? { edgeId: search.edgeId } : selectedId && !isTrigger({ type: drop.type ?? '' }) ? { after: selectedId } : undefined
                setSearch(null)
                addNode(drop, undefined, via)
              }}
            />
          )}
        </div>
        <aside className="max-h-[calc(100vh-16rem)] min-h-[520px] overflow-y-auto rounded-xl border border-border-default bg-surface-elevated p-4 lg:order-3" aria-label={tw('editor.inspector')}>
          {side === 'settings' ? (
            <WorkflowSettingsPanel workflowId={workflowId} settings={wf.settings} workflows={options.workflows ?? []} disabled={dis} onSaved={w => setDetail(d => (d ? { ...d, workflow: { ...d.workflow, ...w } } : d))} onClose={() => setSide(null)} />
          ) : side === 'versions' ? (
            <VersionsPanel workflowId={workflowId} versions={detail.versions} currentVersionId={wf.current_version_id} draft={graph} disabled={dis} onRestored={reloadAfterRestore} onClose={() => setSide(null)} />
          ) : side === 'assistant' ? (
            <AssistantPanel workflowId={workflowId} graph={graph} selected={selected} disabled={dis} onApply={g => edit(() => g, 'assistant')} onClose={() => setSide(null)} />
          ) : selected ? (
            <Inspector key={selected.id} onAskAi={() => setSide('assistant')} onSelectNode={focusNode} workflowId={workflowId} node={selected} nodeIds={graph.nodes.map(n => n.id)} options={options} graph={graph} disabled={dis} onChange={p => patchNode(selected.id, p)} onDelete={() => edit(g => removeNode(g, selected.id))} builder={groupOf(graph, selected.id)} onSelectBuilder={() => selectBuilder(groupOf(graph, selected.id)!.id)} onLeaveBuilder={() => edit(g => removeFromGroups(g, withAttached(g, [selected.id])))} runId={selectedRunId} onRunChange={setSelectedRunId} nodeTypes={typeById} itemsRun={itemsMode ? { runData: itemsRun.runData, onOpen: () => setNdvId(selected.id) } : undefined} ndvActions={(n, runId) => <TestStep workflowId={workflowId} node={n} runId={runId} input={pinnedInput(graph)} disabled={dis} onPin={(output, port) => pinOutput(n.id, output, port, runId)} />} />
          ) : selectedBox ? (
            <BuilderPanel key={selectedBox.id} group={selectedBox} graph={graph} options={options} disabled={dis} collapsed={collapsed.has(selectedBox.id)} invalid={invalidIds} onChange={p => groupPatch(selectedBox.id, p)} onNodeChange={(id, config) => patchNode(id, { config })} onSelectNode={focusNode} onToggle={() => groupToggle(selectedBox.id)} onUngroup={() => groupUngroup(selectedBox.id)} onDelete={() => groupDelete(selectedBox.id)} />
          ) : (
            <p className="text-sm text-foreground-muted">{tw('editor.emptyInspector')}</p>
          )}
        </aside>
      </div>

      {itemsMode && ndvId && graph.nodes.find(n => n.id === ndvId) && (
        <NodeView
          key={ndvId}
          workflowId={workflowId}
          node={graph.nodes.find(n => n.id === ndvId)!}
          graph={graph}
          runData={itemsRun.runData}
          options={options}
          running={itemsRun.running}
          readOnly={!canWrite}
          onClose={() => setNdvId(null)}
          onChange={p => patchNode(ndvId, p)}
          onExecute={runItems}
          onPin={pinItems}
          onSave={saveNow}
        />
      )}

      {deleteAsk && (() => {
        const members = (graph.groups ?? []).filter(g => deleteAsk.ids.includes(g.id)).reduce((t, g) => t + g.nodes.length, 0)
        const answer = (a: 'keep' | 'delete' | 'cancel') => {
          deleteAsk.resolve(a)
          setDeleteAsk(null)
        }
        return (
          <Dialog
            open
            onClose={() => answer('cancel')}
            size="sm"
            title={tw('canvas.builder.deleteAsk.title', { count: deleteAsk.ids.length })}
            description={tw('canvas.builder.deleteAsk.message', { count: members })}
            footer={
              <>
                <button type="button" className={btnGhost} onClick={() => answer('cancel')}>{tw('canvas.builder.deleteAsk.cancel')}</button>
                <button type="button" className={btnGhost} autoFocus onClick={() => answer('keep')}>{tw('canvas.builder.deleteAsk.keep')}</button>
                <button type="button" className={btnPrimary} onClick={() => answer('delete')}>{tw('canvas.builder.deleteAsk.delete')}</button>
              </>
            }
          />
        )
      })()}

      {issues.length > 0 && (
        <Card title={tw('editor.issues', { errors: validation.errors.length, warnings: validation.warnings.length })} hint={tw('editor.issuesHint')}>
          <ul className="space-y-1.5" data-testid="issues">
            {issues.map((i, n) => {
              const node = graph.nodes.find(x => x.id === i.nodeId)
              const label = node ? (node.label?.trim() || nodeSpec(node.type) ? words.name(node.type, node.label) : node.id) : null
              return (
                <li key={n} className="flex items-start gap-2 text-sm">
                  <TriangleAlert size={14} className={`mt-0.5 shrink-0 ${i.level === 'error' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`} aria-hidden />
                  {i.nodeId && node ? (
                    <button type="button" className="min-w-0 break-words text-start text-foreground hover:underline" onClick={() => focusNode(i.nodeId!)}>
                      <span className="font-medium">{label}</span>: {i.message}
                    </button>
                  ) : (
                    <span className="min-w-0 break-words text-foreground">{i.message}</span>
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
