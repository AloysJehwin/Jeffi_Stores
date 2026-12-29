// The items engine (infra/docs/plans/WORKFLOWS_N8N_FULL_PARITY.md): n8n's v1 order. A node runs once per arrival with all its
// input items; its children go to the front of the stack so one branch finishes before the next starts. Nodes with several
// inputs wait for all of them; when nothing else can run they run with what they have. Pure: runs, waits and storage come
// from EngineDeps, so the same code serves test runs in the editor and durable runs.

import { isMainEdge, type WorkflowEdge, type WorkflowGraph, type WorkflowNode, type WaitSpec, type WorkflowEvent } from '../types'
import { NodeError } from './errors'
import type { Item, ItemsResult, ItemsState, NodeRun, RunData, RunSource, StackTask } from './types'

export const MAX_NODE_RUNS = 5000
const MAX_RETRY_SLEEP_MS = 10_000

export interface NodeIO {
  /** Output slot names in order (error output last when the node has one). */
  outputs: string[]
  /** Input slot names in order. */
  inputs: string[]
}

export interface RunNodeArgs {
  node: WorkflowNode
  inputs: Item[][]
  source: (RunSource | null)[]
  runIndex: number
  state: ItemsState
  runData: RunData
  /** Set when resuming a parked node. */
  resume?: { event: WorkflowEvent | 'timeout'; state: unknown }
  signal: AbortSignal
}

export interface EngineDeps {
  io(node: WorkflowNode): NodeIO
  /** Runs (or resumes) one node; throws NodeError on failure. */
  runNode(a: RunNodeArgs): Promise<ItemsResult>
  /** Called after each node run (to store it and log). */
  onNodeRun?(node: WorkflowNode, run: NodeRun, runIndex: number): Promise<void> | void
  onNodeStart?(node: WorkflowNode, runIndex: number): Promise<void> | void
  /** Pinned output for a node per output slot (editor and test runs). */
  pinned?(node: WorkflowNode): Item[][] | null
  sleep?(ms: number): Promise<void>
  now?(): number
  /** Checked between nodes; true stops the run as cancelled. */
  cancelled?(): Promise<boolean> | boolean
}

export interface StartOptions {
  /** The node the run starts at (the trigger, or the first node of a partial run). */
  start: string
  /** Its input: the trigger's request, a partial run's parent output. */
  items?: Item[]
  source?: (RunSource | null)[]
  /** Run only what leads to this node, then stop. */
  destination?: string | null
}

export type EngineOutcome =
  | { status: 'completed'; lastNode: string | null }
  | { status: 'waiting'; node: string; wait?: Omit<WaitSpec, 'nodeId'>; until?: string }
  | { status: 'failed'; node: string | null; error: string; description?: string }
  | { status: 'cancelled' }

export function emptyState(): ItemsState {
  return { stack: [], waiting: {}, pending: null, nodeState: {}, runCount: {}, lastNode: null, executed: 0 }
}

/** Main-edge children of a node's output slot, top to bottom on the canvas (n8n's v1 order). */
function childrenOf(graph: WorkflowGraph, nodes: Map<string, WorkflowNode>, nodeId: string, port: string): WorkflowEdge[] {
  return graph.edges
    .filter(e => isMainEdge(e) && e.from === nodeId && e.fromPort === port && nodes.has(e.to))
    .sort((a, b) => (nodes.get(a.to)!.position.y - nodes.get(b.to)!.position.y) || (nodes.get(a.to)!.position.x - nodes.get(b.to)!.position.x))
}

/** Every node that leads (by main edges) to `target`, the target included. */
export function ancestors(graph: WorkflowGraph, target: string): Set<string> {
  const out = new Set([target])
  const queue = [target]
  while (queue.length) {
    const id = queue.shift()!
    for (const e of graph.edges) if (isMainEdge(e) && e.to === id && !out.has(e.from)) {
      out.add(e.from)
      queue.push(e.from)
    }
  }
  return out
}

const errorItems = (inputs: Item[][], message: string): Item[] => {
  const first = inputs[0] ?? []
  return first.length ? first.map((_, i) => ({ json: { error: message }, pairedItem: { item: i } })) : [{ json: { error: message } }]
}

export class ItemsEngine {
  private nodes: Map<string, WorkflowNode>
  private only: Set<string> | null = null
  private destination: string | null = null

  constructor(private graph: WorkflowGraph, public state: ItemsState, public runData: RunData, private deps: EngineDeps) {
    this.nodes = new Map(graph.nodes.map(n => [n.id, n]))
  }

  /** Puts the start node on the stack. */
  start(o: StartOptions): void {
    if (!this.nodes.has(o.start)) throw new NodeError(`Node ${o.start} is not in the workflow`)
    this.destination = o.destination ?? null
    this.only = o.destination ? ancestors(this.graph, o.destination) : null
    const io = this.deps.io(this.nodes.get(o.start)!)
    const inputs: (Item[] | null)[] = io.inputs.map((_, i) => (i === 0 ? o.items ?? [{ json: {} }] : null))
    this.state.stack.unshift({ node: o.start, inputs, source: o.source ?? io.inputs.map(() => null) })
  }

  /** Re-arms a destination after a resume (it isn't kept in the state). */
  setDestination(d: string | null): void {
    this.destination = d
    this.only = d ? ancestors(this.graph, d) : null
  }

  /** Runs until the stack is empty, a node parks, the run fails or `budget` node runs pass. */
  async run(signal: AbortSignal, budget = MAX_NODE_RUNS): Promise<EngineOutcome | { status: 'budget' }> {
    let left = budget
    while (true) {
      if (this.deps.cancelled && (await this.deps.cancelled())) return { status: 'cancelled' }
      let task = this.state.stack.shift()
      if (!task) {
        const ids = Object.keys(this.state.waiting)
        if (!ids.length) return { status: 'completed', lastNode: this.state.lastNode ?? null }
        // Nothing else can run: the first waiting node runs with the inputs it has (n8n v1).
        task = this.state.waiting[ids[0]]
        delete this.state.waiting[ids[0]]
      }
      if (left-- <= 0) {
        this.state.stack.unshift(task)
        return { status: 'budget' }
      }
      if (this.state.executed >= MAX_NODE_RUNS) return { status: 'failed', node: task.node, error: `The run passed ${MAX_NODE_RUNS} node runs (a loop that never ends?)` }
      const r = await this.step(task, signal)
      if (r) return r
    }
  }

  /** Continues a parked node with the event (or timeout) that ended its wait, then runs on. */
  async resume(event: WorkflowEvent | 'timeout', signal: AbortSignal, budget = MAX_NODE_RUNS): Promise<EngineOutcome | { status: 'budget' }> {
    const p = this.state.pending
    if (!p) return this.run(signal, budget)
    this.state.pending = null
    const node = this.nodes.get(p.node)
    if (!node) return { status: 'failed', node: p.node, error: 'The waiting node was removed from the workflow' }
    const task: StackTask = { node: p.node, inputs: p.inputs, source: p.source }
    const r = await this.step(task, signal, { event, state: p.state, runIndex: p.runIndex })
    if (r) return r
    return this.run(signal, budget)
  }

  private async step(task: StackTask, signal: AbortSignal, resume?: { event: WorkflowEvent | 'timeout'; state: unknown; runIndex: number }): Promise<EngineOutcome | null> {
    const node = this.nodes.get(task.node)!
    const io = this.deps.io(node)
    const inputs = io.inputs.map((_, i) => task.inputs[i] ?? [])
    const runIndex = resume?.runIndex ?? this.state.runCount[node.id] ?? 0
    if (!resume) this.state.runCount[node.id] = runIndex + 1
    this.state.executed++
    this.state.lastNode = node.id
    const startTime = this.deps.now?.() ?? Date.now()
    await this.deps.onNodeStart?.(node, runIndex)
    const record = async (run: Omit<NodeRun, 'startTime' | 'executionTime' | 'source' | 'input'>) => {
      const full: NodeRun = { ...run, startTime, executionTime: (this.deps.now?.() ?? Date.now()) - startTime, source: task.source, input: inputs }
      ;(this.runData[node.id] ??= [])[runIndex] = full
      await this.deps.onNodeRun?.(node, full, runIndex)
      return full
    }

    let outputs: Item[][]
    const pin = !resume ? this.deps.pinned?.(node) : null
    if (node.disabled) {
      // A disabled node passes its first input straight through its first output.
      outputs = io.outputs.map((_, i) => (i === 0 ? inputs[0] ?? [] : []))
      await record({ status: 'disabled', output: outputs })
    } else if (pin) {
      outputs = io.outputs.map((_, i) => pin[i] ?? [])
      await record({ status: 'pinned', output: outputs })
    } else {
      const settings = node.settings ?? {}
      const runInputs = (settings as { executeOnce?: boolean }).executeOnce ? inputs.map(s => s.slice(0, 1)) : inputs
      let result: ItemsResult | null = null
      let failure: NodeError | null = null
      const attempts = Math.max(1, settings.retry?.maxAttempts ?? 1)
      for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
          result = await this.withTimeout(
            this.deps.runNode({ node, inputs: runInputs, source: task.source, runIndex, state: this.state, runData: this.runData, resume: resume ? { event: resume.event, state: resume.state } : undefined, signal }),
            settings.timeoutSeconds
          )
          failure = null
          break
        } catch (e) {
          failure = e instanceof NodeError ? e : new NodeError((e as Error)?.message || String(e))
          if (failure.fatal || attempt === attempts || signal.aborted) break
          await (this.deps.sleep ?? defaultSleep)(Math.min((settings.retry?.delaySeconds ?? 1) * 1000, MAX_RETRY_SLEEP_MS))
        }
      }
      if (failure) {
        const onError = settings.onError ?? 'stop'
        if (failure.fatal || onError === 'stop') {
          await record({ status: 'error', output: [], error: { message: failure.message, description: failure.description, itemIndex: failure.itemIndex } })
          return { status: 'failed', node: node.id, error: failure.message, description: failure.description }
        }
        const errItems = errorItems(runInputs, failure.message)
        const errSlot = io.outputs.indexOf('error')
        outputs = io.outputs.map(() => [])
        if (onError === 'errorOutput' && errSlot >= 0) outputs[errSlot] = errItems
        else outputs[0] = errItems
        await record({ status: 'error', output: outputs, error: { message: failure.message, description: failure.description, itemIndex: failure.itemIndex } })
      } else if (result!.kind === 'wait' || result!.kind === 'delay') {
        this.state.pending = { node: node.id, runIndex, inputs: runInputs, source: task.source, state: result!.state }
        await record({ status: 'waiting', output: [] })
        return result!.kind === 'wait' ? { status: 'waiting', node: node.id, wait: result!.wait } : { status: 'waiting', node: node.id, until: result!.until }
      } else if (result!.kind === 'stop') {
        await record({ status: 'error', output: [], error: { message: result!.error } })
        return { status: 'failed', node: node.id, error: result!.error }
      } else {
        outputs = io.outputs.map((_, i) => result!.kind === 'output' ? result!.outputs[i] ?? [] : [])
        // Items a node let fail one by one (continueOnFail) leave by the error output when the node has one.
        const errSlot = settings.onError === 'errorOutput' ? io.outputs.indexOf('error') : -1
        if (errSlot >= 0) {
          const failed = outputs.flatMap((o, i) => (i === errSlot ? [] : o.filter(it => it.error)))
          if (failed.length) {
            outputs = outputs.map((o, i) => (i === errSlot ? [...o, ...failed] : o.filter(it => !it.error)))
          }
        }
        if ((settings as { alwaysOutputData?: boolean }).alwaysOutputData && outputs.every(o => !o.length)) outputs[0] = [{ json: {} }]
        await record({ status: 'success', output: outputs })
      }
    }

    if (this.destination === node.id) {
      this.state.stack = []
      this.state.waiting = {}
      return { status: 'completed', lastNode: node.id }
    }
    this.pushChildren(node, io, outputs!, runIndex)
    return null
  }

  private pushChildren(node: WorkflowNode, io: NodeIO, outputs: Item[][], runIndex: number): void {
    const ready: StackTask[] = []
    io.outputs.forEach((port, slot) => {
      const items = outputs[slot]
      if (!items?.length) return
      for (const e of childrenOf(this.graph, this.nodes, node.id, port)) {
        if (this.only && !this.only.has(e.to)) continue
        const child = this.nodes.get(e.to)!
        const cio = this.deps.io(child)
        const inSlot = Math.max(0, e.toPort ? cio.inputs.indexOf(e.toPort) : 0)
        const src: RunSource = { node: node.id, output: slot, run: runIndex }
        if (cio.inputs.length <= 1) {
          ready.push({ node: child.id, inputs: [items], source: [src] })
          continue
        }
        const w = (this.state.waiting[child.id] ??= { node: child.id, inputs: cio.inputs.map(() => null), source: cio.inputs.map(() => null) })
        w.inputs[inSlot] = items
        w.source[inSlot] = src
        if (w.inputs.every(x => x !== null)) {
          delete this.state.waiting[child.id]
          ready.push(w)
        }
      }
    })
    this.state.stack.unshift(...ready)
  }

  private withTimeout<T>(p: Promise<T>, seconds?: number): Promise<T> {
    if (!seconds || seconds <= 0) return p
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new NodeError(`The node took longer than ${seconds} s and was stopped`)), seconds * 1000)
      p.then(v => (clearTimeout(t), resolve(v)), e => (clearTimeout(t), reject(e)))
    })
  }
}

const defaultSleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
