// Durable runs of items workflows: advanceRun hands a run here when its graph has engine 'items'. State and every node run
// live in workflow_run_data (key '__state', and per node id + run index); each node run is also a workflow_steps row so
// the run views keep working. A wait parks the run on workflow_runs.wait like any other run; its event or timeout comes
// back through resumeFor (ITEMS_RESUME) and the engine resumes the parked node.

import { outreachPool } from '../../db'
import { nodeSpec } from '../node-manifest'
import type { ResumeResult } from '../nodes/types'
import type { RunLogger } from '../run-log'
import type { WaitSpec, WorkflowEvent, WorkflowNode, WorkflowRunRow, WorkflowRunStatus } from '../types'
import { finish, HEARTBEAT_MS, recordStep, renewLease, save, type Loaded } from '../engine/state'
import { emptyState, ItemsEngine, type EngineOutcome } from './engine'
import { makeDeps, type RunEnv } from './runtime'
import type { Item, ItemsState, NodeRun, RunData } from './types'

/** The port a resume of an items run carries; its output holds the event. */
export const ITEMS_RESUME = '__items'
/** Node runs per advance; the cron carries on after. */
const NODES_PER_ADVANCE = 200
/** A node run kept in workflow_run_data; a bigger one is cut to its first items. */
const MAX_RUN_BYTES = 4 * 1024 * 1024
const STATE_KEY = '__state'

export const isItemsGraph = (g: { engine?: string } | null | undefined): boolean => g?.engine === 'items'

export const itemsResume = (event: WorkflowEvent | 'timeout'): ResumeResult => ({ port: ITEMS_RESUME, output: { event } as unknown as Record<string, unknown> })

async function loadData(runId: string): Promise<{ state: ItemsState | null; runData: RunData }> {
  const r = await outreachPool().query(`SELECT key, run_index, data FROM workflow_run_data WHERE run_id = $1 ORDER BY key, run_index`, [runId])
  let state: ItemsState | null = null
  const runData: RunData = {}
  for (const row of r.rows) {
    if (row.key === STATE_KEY) state = row.data as ItemsState
    else (runData[row.key] ??= [])[Number(row.run_index)] = row.data as NodeRun
  }
  return { state, runData }
}

async function put(runId: string, key: string, runIndex: number, data: unknown): Promise<void> {
  const json = JSON.stringify(data)
  await outreachPool().query(
    `INSERT INTO workflow_run_data (run_id, key, run_index, data, bytes) VALUES ($1, $2, $3, $4::jsonb, $5)
     ON CONFLICT (run_id, key, run_index) DO UPDATE SET data = EXCLUDED.data, bytes = EXCLUDED.bytes, created_at = now()`,
    [runId, key, runIndex, json, json.length]
  )
}

/** A node run small enough to keep: past the cap, only as many items per output as fit. */
function capped(run: NodeRun): NodeRun {
  const size = JSON.stringify(run).length
  if (size <= MAX_RUN_BYTES) return run
  const ratio = MAX_RUN_BYTES / size
  const cut = (lists: Item[][] | undefined) => lists?.map(l => l.slice(0, Math.max(1, Math.floor(l.length * ratio * 0.9))))
  return { ...run, output: cut(run.output) ?? [], input: cut(run.input), truncated: true }
}

const preview = (items: Item[][] | undefined) => {
  const first = items?.find(l => l.length)
  return first ? { items: first.length, first: first[0].json } : null
}

/** The trigger node a run starts at: the one its starter named, else the graph's first trigger. */
function startNode(l: Loaded, run: WorkflowRunRow): WorkflowNode | null {
  const named = (run.context.trigger as { node?: string } | undefined)?.node
  const byId = named ? l.graph.nodes.find(n => n.id === named) : null
  // startRun sets current_node_id to where the run starts (a trigger, or a re-run's node).
  const current = run.current_node_id ? l.graph.nodes.find(n => n.id === run.current_node_id) : null
  return byId ?? current ?? l.graph.nodes.find(n => nodeSpec(n.type)?.trigger && !n.disabled) ?? null
}

/** What the trigger hands on: `items` when the starter gave several, else the trigger data as one item. */
function triggerItems(run: WorkflowRunRow): Item[] {
  const data = run.context.trigger?.data ?? {}
  const list = (data as { items?: unknown }).items
  if (Array.isArray(list) && list.length && list.every(x => x && typeof x === 'object')) return list.map(x => ({ json: { ...(x as Record<string, unknown>) } }))
  return [{ json: { ...data } }]
}

export async function driveItems(run: WorkflowRunRow, l: Loaded, lg: RunLogger, resume: ResumeResult | undefined, startedAt: Date): Promise<{ status: WorkflowRunStatus }> {
  const { state: saved, runData } = await loadData(run.id)
  const state = saved ?? emptyState()
  let lastBeat = Date.now()
  const env: RunEnv = {
    run,
    graph: l.graph,
    workflow: { id: l.wf.id, name: l.wf.name, slug: l.wf.slug, active: l.wf.status === 'active', timezone: l.wf.settings?.timezone || 'Asia/Kolkata', testNumbers: l.wf.settings?.testNumbers ?? [] },
    test: !!run.is_test,
    dry: !!run.is_dry,
    vars: l.wf.settings?.variables ?? {},
    usePins: !!run.is_test,
    heartbeat: async () => {
      if (Date.now() - lastBeat < HEARTBEAT_MS) return
      lastBeat = Date.now()
      if (!(await renewLease(run))) throw new Error('lease_lost')
    },
    respond: async (node, res) => {
      const answer = { responded: true, status: res.status, headers: res.headers ?? {}, body: res.body ?? null }
      run.context.nodes = { ...(run.context.nodes ?? {}), [node.id]: answer }
      await outreachPool().query(`UPDATE workflow_runs SET context = jsonb_set(context, ARRAY['nodes', $2::text], $3::jsonb, true) WHERE id = $1`, [run.id, node.id, JSON.stringify(answer)])
    },
    executeWorkflow: async (workflowId, items, o) => {
      const { runChild } = await import('./child')
      return runChild(run, workflowId, items, o.wait)
    },
  }
  const deps = makeDeps(env)
  const engine = new ItemsEngine(l.graph, state, runData, {
    ...deps,
    onNodeRun: async (node: WorkflowNode, nr: NodeRun, runIndex: number) => {
      const kept = capped(nr)
      runData[node.id][runIndex] = kept
      await put(run.id, node.id, runIndex, kept)
      const status = nr.status === 'error' ? 'error' : nr.status === 'waiting' ? 'waiting' : nr.status === 'disabled' ? 'skipped' : 'ok'
      const io = deps.io(node)
      const port = io.outputs.find((_, i) => nr.output[i]?.length) ?? null
      await recordStep(run, node, status, port, preview(nr.input), { ...(preview(nr.output) ?? {}), outputs: nr.output.map(o => o.length) }, nr.error?.message ?? null, new Date(nr.startTime), 1)
      run.steps++
      lg.add({ level: status === 'error' ? 'error' : 'info', kind: 'node', message: `${node.label || node.type}: ${nr.status}${nr.output.length ? ` (${nr.output.map(o => o.length).join(' / ')} items)` : ''}${nr.error ? ` — ${nr.error.message}` : ''}`, nodeId: node.id, durationMs: nr.executionTime, data: nr.error ?? null })
    },
  })

  const signal = new AbortController().signal
  let out: EngineOutcome | { status: 'budget' }
  if (resume && resume.port === ITEMS_RESUME) {
    const event = (resume.output as { event?: WorkflowEvent | 'timeout' } | undefined)?.event ?? 'timeout'
    env.waited = run.wait
    run.status = 'running'
    run.wait = null
    run.wake_at = null
    out = await engine.resume(event, signal, NODES_PER_ADVANCE)
  } else if (run.wait) {
    await outreachPool().query(`UPDATE workflow_runs SET lease_until = NULL WHERE id = $1 AND lease_token = $2::uuid`, [run.id, run.lease_token ?? null])
    return { status: 'waiting' }
  } else if (state.pending) {
    // A delay that has passed: the cron woke the run without an event.
    run.status = 'running'
    run.wake_at = null
    out = await engine.resume('timeout', signal, NODES_PER_ADVANCE)
  } else {
    run.status = 'running'
    if (!saved) {
      const start = startNode(l, run)
      if (!start) {
        await finish(run, 'failed', { error: 'no_trigger' })
        return { status: 'failed' }
      }
      engine.start({ start: start.id, items: triggerItems(run) })
    }
    out = await engine.run(signal, NODES_PER_ADVANCE)
  }

  await put(run.id, STATE_KEY, 0, state)
  run.current_node_id = state.lastNode ?? run.current_node_id
  switch (out.status) {
    case 'completed': {
      const last = out.lastNode ? runData[out.lastNode]?.at(-1) : null
      const items = last?.output.find(o => o.length) ?? []
      run.context.result = { items: items.slice(0, 50).map(i => i.json) }
      await finish(run, 'completed', { outcome: 'done' })
      return { status: 'completed' }
    }
    case 'failed':
      run.current_node_id = out.node ?? run.current_node_id
      await finish(run, 'failed', { error: out.error })
      return { status: 'failed' }
    case 'waiting': {
      run.status = 'waiting'
      run.current_node_id = out.node
      if (out.wait) {
        // A node that keeps waiting keeps its start: an event that came meanwhile still counts.
        run.wait = { since: startedAt.toISOString(), ...out.wait, nodeId: out.node } as WaitSpec
        run.wake_at = out.wait.timeoutAt
      } else {
        run.wait = null
        run.wake_at = out.until ?? null
      }
      return { status: (await save(run, false)) ? 'waiting' : 'cancelled' }
    }
    case 'budget':
      run.status = 'running'
      run.wait = null
      run.wake_at = null
      lg.add({ kind: 'run', message: `Paused after ${NODES_PER_ADVANCE} node runs in one turn; the cron carries on`, nodeId: null })
      return { status: (await save(run, false)) ? 'running' : 'cancelled' }
    case 'cancelled':
      return { status: 'cancelled' }
  }
}
