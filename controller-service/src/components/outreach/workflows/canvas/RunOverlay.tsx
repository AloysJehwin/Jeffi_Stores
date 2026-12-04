'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Bug, X } from 'lucide-react'
import { api, Badge, btnGhost, btnPrimary, when } from '@/components/admin/kit/core'
import type { PinnedOutput, WorkflowGraph, WorkflowStepRow } from '@controller/lib/outreach/workflows/types'
import { runHighlights } from '../RunsPanel'
import { RUN_STATUS_TONE, WF_API, type RunDetail, type RunListRow } from '../types'

type Step = Pick<WorkflowStepRow, 'node_id' | 'status' | 'port' | 'output' | 'error' | 'started_at' | 'finished_at' | 'attempt'>

/** What a run did at one node: its last step's status, how many attempts, how long all of them took. */
export interface NodeRun {
  status: string
  attempts: number
  ms: number | null
  port: string | null
  error: string | null
}

/** The most recent runs whose steps are read for the per-edge counts. */
export const COUNT_RUNS = 20
const MAX_PIN_BYTES = 32_000

export function nodeRunsFrom(steps: Step[]): Record<string, NodeRun> {
  const by = new Map<string, Step[]>()
  for (const s of steps) by.set(s.node_id, [...(by.get(s.node_id) ?? []), s])
  const out: Record<string, NodeRun> = {}
  for (const [id, list] of by) {
    const last = list[list.length - 1]
    const done = list.every(s => s.finished_at)
    const ms = done ? list.reduce((t, s) => t + Math.max(0, new Date(s.finished_at!).getTime() - new Date(s.started_at).getTime()), 0) : null
    out[id] = { status: last.status, attempts: Math.max(...list.map(s => s.attempt || 1)), ms, port: last.port, error: last.error }
  }
  return out
}

/** How many of the runs took each edge. */
export function edgeCountsFrom(graph: WorkflowGraph, runs: Step[][]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const steps of runs) for (const id of runHighlights(graph, steps, null).taken) out[id] = (out[id] ?? 0) + 1
  return out
}

/** "Debug in editor": each node's last good output from the run, as a pin on the draft. Outputs too big to pin are counted, not pinned. */
export function pinsFromSteps(graph: WorkflowGraph, steps: Step[], runId: string, now = new Date().toISOString()): { graph: WorkflowGraph; pinned: string[]; skipped: number } {
  const last = new Map<string, Step>()
  for (const s of steps) if (s.status === 'ok' && s.output && typeof s.output === 'object') last.set(s.node_id, s)
  const pinned: string[] = []
  let skipped = 0
  const nodes = graph.nodes.map(n => {
    const s = last.get(n.id)
    if (!s) return n
    if (JSON.stringify(s.output).length > MAX_PIN_BYTES) {
      skipped++
      return n
    }
    pinned.push(n.id)
    const pin: PinnedOutput = { port: s.port ?? 'out', output: s.output as Record<string, unknown>, runId, pinnedAt: now }
    return { ...n, pinned: pin }
  })
  return { graph: pinned.length ? { ...graph, nodes } : graph, pinned, skipped }
}

export interface RunOverlayState {
  detail: RunDetail | null
  error: string | null
  counts: Record<string, number> | null
}

/** Loads the picked run and, for the counts, the steps of the workflow's recent runs (kept between picks). */
export function useRunOverlay(workflowId: string, runId: string | null, graph: WorkflowGraph, withCounts: boolean): RunOverlayState {
  const [detail, setDetail] = useState<RunDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [recent, setRecent] = useState<Step[][] | null>(null)
  const cache = useRef(new Map<string, Step[]>())

  useEffect(() => {
    setDetail(null)
    setError(null)
    if (!runId) return
    let live = true
    api<RunDetail>(`${WF_API}/runs/${runId}`).then(({ ok, data }) => {
      if (!live) return
      if (ok) setDetail(data)
      else setError(data.error || 'Could not load the run')
    })
    return () => {
      live = false
    }
  }, [runId])

  useEffect(() => {
    if (!runId || !withCounts) return setRecent(null)
    let live = true
    ;(async () => {
      const list = await api<{ runs: RunListRow[] }>(`${WF_API}/runs?workflowId=${workflowId}&limit=${COUNT_RUNS}`)
      if (!live || !list.ok) return
      const ids = list.data.runs.map(r => r.id)
      const all: Step[][] = []
      for (let i = 0; i < ids.length && live; i += 4) {
        const batch = await Promise.all(
          ids.slice(i, i + 4).map(async id => {
            const hit = cache.current.get(id)
            if (hit) return hit
            const r = await api<RunDetail>(`${WF_API}/runs/${id}`)
            if (!r.ok) return null
            cache.current.set(id, r.data.steps)
            return r.data.steps
          })
        )
        for (const b of batch) if (b) all.push(b)
      }
      if (live) setRecent(all)
    })()
    return () => {
      live = false
    }
  }, [workflowId, runId, withCounts])

  const counts = useMemo(() => (recent ? edgeCountsFrom(graph, recent) : null), [recent, graph])
  return { detail, error, counts }
}

const fmtMs = (ms: number | null) => (ms == null ? 'running' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`)
export const runLabel = (r: NodeRun) => `${r.status}${r.attempts > 1 ? ` · ${r.attempts} tries` : ''} · ${fmtMs(r.ms)}`

/** The strip on the canvas while a run is picked: what it is, the counts switch, Debug in editor and a way out. */
export default function RunOverlay({
  detail, error, showCounts, countsReady, onToggleCounts, onDebug, onClose, canWrite,
}: {
  detail: RunDetail | null
  error: string | null
  showCounts: boolean
  countsReady: boolean
  onToggleCounts: (on: boolean) => void
  /** Pins the run's outputs on the draft; returns what it did for the message. */
  onDebug: () => { pinned: number; skipped: number }
  onClose: () => void
  canWrite: boolean
}) {
  const [confirm, setConfirm] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const steps = detail?.steps.length ?? 0
  return (
    <div data-testid="run-overlay" className="nodrag absolute right-3 top-3 z-10 flex max-w-[60%] flex-wrap items-center gap-2 rounded-lg border border-border-default bg-surface-elevated px-3 py-2 text-xs shadow-lg">
      {error ? (
        <span className="text-red-600 dark:text-red-400">{error}</span>
      ) : !detail ? (
        <span className="text-foreground-muted">Loading the run…</span>
      ) : (
        <>
          <Badge tone={RUN_STATUS_TONE[detail.run.status] ?? 'muted'}>{detail.run.status}</Badge>
          <span className="text-foreground-muted">
            started {when(detail.run.started_at)} · {steps} steps{detail.workflow ? ` · v${detail.workflow.version}` : ''}
          </span>
        </>
      )}
      <label className="flex items-center gap-1 text-foreground-muted">
        <input type="checkbox" checked={showCounts} onChange={e => onToggleCounts(e.target.checked)} />
        Runs per connection{showCounts && !countsReady ? '…' : ''}
      </label>
      {canWrite && detail && steps > 0 &&
        (confirm ? (
          <>
            <span className="text-foreground-muted">Pin this run&apos;s outputs on the draft?</span>
            <button
              type="button"
              className={`${btnPrimary} !h-7 text-xs`}
              onClick={() => {
                const r = onDebug()
                setConfirm(false)
                setDone(`${r.pinned} pinned${r.skipped ? `, ${r.skipped} too large` : ''}`)
              }}
            >
              Pin
            </button>
            <button type="button" className={`${btnGhost} !h-7 text-xs`} onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className={`${btnGhost} !h-7 text-xs`} onClick={() => { setDone(null); setConfirm(true) }}>
            <Bug size={12} aria-hidden /> Debug in editor
          </button>
        ))}
      {done && <span className="text-foreground-muted" role="status">{done}</span>}
      <button type="button" aria-label="Close run overlay" onClick={onClose} className="rounded p-1 text-foreground-muted hover:bg-surface-secondary">
        <X size={14} aria-hidden />
      </button>
    </div>
  )
}
