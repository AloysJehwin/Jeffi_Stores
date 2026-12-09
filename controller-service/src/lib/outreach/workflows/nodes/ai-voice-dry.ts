import { attachedAgent } from '../attach'
import type { DryFn } from '../library/contract'
import { renderTemplate } from '../template'
import { callContext } from './shared'
import type { NodeContext } from './types'

// What this family's channel nodes would do in a dry run (library/dry.ts spreads AI_VOICE_DRY): a call says whom it would ring,
// with which agent, and what it would be told; a hand-over says which agents.

const str = (v: unknown, max = 2000) => String(v ?? '').slice(0, max)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const masked = (p: string | null | undefined): string | null => (p ? `${'•'.repeat(Math.max(0, p.length - 4))}${p.slice(-4)}` : null)

/** The call, as on a live one: the attached AI Agent's own fields, templates rendered with the run's data. */
const phoneCall: DryFn = ctx => {
  const node = ctx.graph ? attachedAgent(ctx.graph, ctx.node.id) : null
  const a = node ? renderTemplate(obj(node.config), ctx.scope) : {}
  const facts = obj(a.knowledge ?? a.context)
  return {
    channel: 'voice',
    to: masked(ctx.contact.phone || str(ctx.config.to, 40)),
    agent: str(a.skillId, 200) || ctx.config.skillId || null,
    context: callContext(Object.keys(facts).length ? ({ ...ctx, config: { ...ctx.config, context: facts } } as NodeContext) : ctx).facts,
    instruction: str(a.instruction, 1000) || ctx.config.instruction || undefined,
    language: str(a.language, 10) || ctx.config.language || undefined,
  }
}

const handover: DryFn = ctx => ({ channel: 'agent', to: masked(ctx.contact.phone || str(ctx.config.to, 40)), agent: ctx.config.skillId ?? ctx.config.agents ?? null, instruction: str(ctx.config.instruction), inputs: obj(ctx.config.inputs) })

export const AI_VOICE_DRY: Record<string, DryFn> = {
  phone_call: phoneCall,
  agent_handover: handover,
}
