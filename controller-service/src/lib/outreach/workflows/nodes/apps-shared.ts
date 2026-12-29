import { TOOL_ARGS_KEY } from '../expr'
import type { InvokeOutcome } from '../../agent/invoke'
import { settingsProgram } from '../../agent/runtime'
import type { AgentChannel } from '../../agent/types'
import { getProgramState } from '../../program-state'
import { mayReach } from '../../reach'
import { recipientRefusal } from '../recipient'
import type { NodeResult } from '../types'
import { callTool, errText } from './shared'
import type { NodeContext, NodeExecutor } from './types'

// Helpers of the service nodes for our own apps (Showcase, Contacts, Jeffi Stores, Team). Each node runs one operation of one
// resource; the operation's work is the old node's executor or the same agent tool, called with the operation's own fields.

export const isDry = (ctx: Pick<NodeContext, 'dry' | 'run'>): boolean => !!(ctx.dry ?? ctx.run.is_dry)

/** True while the node runs as an agent's tool (node-tool.ts): it must not park the run or end it. */
export const inToolMode = (ctx: Pick<NodeContext, 'scope'>): boolean => !!(ctx.scope as Record<string, unknown> | undefined)?.[TOOL_ARGS_KEY]

export const out = (output: Record<string, unknown>, vars?: Record<string, unknown>): NodeResult => ({ kind: 'next', port: 'out', output, ...(vars ? { vars } : {}) })
export const failWith = (error: string): NodeResult => ({ kind: 'fail', error })

/** An operation that throws (a boundary is down) fails the step with the reason, as the engine would; the node's own exits stay honest. */
export const safely =
  (run: (ctx: NodeContext) => Promise<NodeResult>) =>
  async (ctx: NodeContext): Promise<NodeResult> => {
    try {
      return await run(ctx)
    } catch (e) {
      return failWith(errText(e))
    }
  }

/** They opted out on the way to this step: the run ends, as at a send, and the team is told of no failure. An agent's tool still says why. */
export const endedByOptOut =
  (run: (ctx: NodeContext) => Promise<NodeResult>) =>
  async (ctx: NodeContext): Promise<NodeResult> => {
    const r = await run(ctx)
    return r.kind === 'fail' && ['opted_out', 'suppressed'].includes(r.error) && !inToolMode(ctx) ? { kind: 'end', outcome: 'opted_out' } : r
  }

/** What a dry run returns for a write or a send: nothing was done, and this is what would have been. */
export const dryOut = (operation: string, wouldDo: Record<string, unknown>): NodeResult => out({ dry: true, ok: true, applied: false, operation, wouldDo })

export const text = (v: unknown, max: number): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '')

export const lines = (v: unknown, max: number, each = 200): string[] =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\r?\n/) : [])
    .map(x => (typeof x === 'string' ? x.trim().slice(0, each) : ''))
    .filter(Boolean)
    .slice(0, max)

export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/**
 * One agent tool for an operation. The graph's allow-list only knows the tools of the old nodes, so the operation names the one
 * tool it runs; the contact gate, quotas, argument check and audit row are the tool's own.
 */
export function runTool(ctx: NodeContext, tool: string, args: unknown, channel?: AgentChannel, as?: string): Promise<InvokeOutcome> {
  return callTool({ ...ctx, allowedTools: [...ctx.allowedTools, tool] }, tool, args, channel, as)
}

/** A tool's outcome as the node's one exit: its data on success, the refusal code as a failed step (the node's "on error" setting decides what follows). */
export const toolResult = (res: InvokeOutcome, extra: Record<string, unknown> = {}): NodeResult =>
  res.ok ? out({ ok: true, ...(res.data ?? {}), ...extra }) : failWith(res.error ?? 'failed')

/** The same context with the config an old executor reads, and the tools it calls added to the allow-list (the graph only lists those of the old nodes). */
export const subCtx = (ctx: NodeContext, config: Record<string, unknown>, tools: string[] = []): NodeContext => ({ ...ctx, config: { ...config }, allowedTools: tools.length ? [...ctx.allowedTools, ...tools] : ctx.allowedTools })

/** An old executor run for this operation: same context, the config the operation builds, and its exits folded into `out`. */
export async function viaExecutor(
  ctx: NodeContext,
  exec: NodeExecutor,
  config: Record<string, unknown>,
  shape?: (port: string, output: Record<string, unknown>) => Record<string, unknown>,
  tools: string[] = [],
): Promise<NodeResult> {
  const r = await exec.execute(subCtx(ctx, config, tools))
  if (r.kind !== 'next') return r
  const output = (r.output ?? {}) as Record<string, unknown>
  return { ...r, port: 'out', output: shape ? shape(r.port, output) : output }
}

const PROGRAM_RETRY_MIN = 30
const TAKEOVER_RETRY_MIN = 15

/**
 * A team member has the lead (Team WhatsApp): every step that reaches them waits, a hand-off's included, until it is
 * handed back, which wakes the run. Never for store owners or shoppers.
 */
export async function takeoverHold(c: { kind?: string | null; phone?: string | null }, now: Date = new Date()): Promise<NodeResult | null> {
  if (c.kind === 'owner' || c.kind === 'shopper' || !c.phone) return null
  const held = await import('@controller/lib/team-whatsapp/timeline').then(t => t.takenOver(c.phone), () => false)
  return held ? { kind: 'delay', until: new Date(now.getTime() + TAKEOVER_RETRY_MIN * 60_000).toISOString(), blocked: true, reason: 'taken_over' } : null
}

/**
 * What the engine's channel gate does for a node flagged `channel`, for the send operations of a node that is not (its reads and
 * writes must not be held back): an opted-out or handed-off contact ends the run, a program that is off or a lead taken over holds it. Not applied
 * when the node is an agent's tool, which runs inside the conversation that holds the number.
 */
export async function sendGate(ctx: NodeContext): Promise<NodeResult | null> {
  if (inToolMode(ctx)) return null
  const c = ctx.contact
  if (!c.phone) return failWith('no_recipient')
  if (c.opted_out_at || c.status === 'opted_out' || c.status === 'suppressed' || (await recipientRefusal(c.phone))) return { kind: 'end', outcome: 'opted_out' }
  const held = await takeoverHold(c, ctx.now)
  if (held) return held
  if (c.handoff_at) return { kind: 'end', outcome: 'handed_off' }
  const state = await getProgramState(settingsProgram(c)).catch(() => null)
  if (!mayReach(state, c.phone)) return { kind: 'delay', until: new Date(ctx.now.getTime() + PROGRAM_RETRY_MIN * 60_000).toISOString(), blocked: true, reason: 'program_disabled' }
  return null
}
