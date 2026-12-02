import { callTool, fromTool } from './shared'
import type { NodeExecutor } from './types'

const FIELDS: Record<string, string> = { name: 'owner_name', owner_name: 'owner_name', language: 'language', category: 'category', city: 'city', note: 'note' }

export const contactUpdate: NodeExecutor = {
  async execute(ctx) {
    const fields = (ctx.config.fields && typeof ctx.config.fields === 'object' ? ctx.config.fields : {}) as Record<string, unknown>
    const args: Record<string, string> = {}
    for (const [k, v] of Object.entries(fields)) {
      const key = FIELDS[k.trim().toLowerCase()]
      const val = typeof v === 'string' ? v.trim() : ''
      if (key && val) args[key] = val
    }
    if (!Object.keys(args).length) return { kind: 'next', port: 'error', output: { ok: false, error: 'nothing_to_update' } }
    return fromTool(await callTool(ctx, 'updateLead', args))
  },
}

export const contactHandoff: NodeExecutor = {
  async execute(ctx) {
    const reason = String(ctx.config.reason || 'Workflow hand-off').slice(0, 300)
    const out = await callTool(ctx, 'handOff', { reason })
    return out.ok ? { kind: 'next', port: 'out', output: { reason } } : { kind: 'fail', error: out.error ?? 'handoff_failed' }
  },
}

export const contactOptout: NodeExecutor = {
  async execute(ctx) {
    const out = await callTool(ctx, 'optOut', {})
    return out.ok ? { kind: 'end', outcome: 'opted_out' } : { kind: 'fail', error: out.error ?? 'optout_failed' }
  },
}

/** Any outreach tool the graph lists, with its templated args. Call-only tools are refused at validation. */
export const toolNode: NodeExecutor = {
  async execute(ctx) {
    const name = String(ctx.config.tool ?? '')
    if (!name) return { kind: 'next', port: 'error', output: { ok: false, error: 'no_tool' } }
    const args = ctx.config.args && typeof ctx.config.args === 'object' ? ctx.config.args : {}
    return fromTool(await callTool(ctx, name, args))
  },
}
