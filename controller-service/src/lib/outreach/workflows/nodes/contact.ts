import { callTool, fromTool, stopNote } from './shared'
import { isControllerRole } from '@/lib/controller-auth/roles'
import type { NodeContext, NodeExecutor } from './types'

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
    const reason = `${stopNote(ctx)}${ctx.config.reason || 'Workflow hand-off'}`.slice(0, 300)
    // On a live call the tool asks why before it hangs up; this step is the answer.
    const out = await callTool(ctx, 'handOff', { reason, why: 'other' })
    if (!out.ok) return { kind: 'fail', error: out.error ?? 'handoff_failed' }
    const chat = isOn(ctx.config.teamChat) && !ctx.dry ? await teamChat(ctx, reason) : {}
    return { kind: 'next', port: 'out', output: { reason, ...chat } }
  },
}

const isOn = (v: unknown) => v === true || v === 'true'

/** "Open a Team WhatsApp chat": the lead's chat opened and assigned for the team. Sends nothing; never undoes the hand-off. */
async function teamChat(ctx: NodeContext, reason: string): Promise<Record<string, unknown>> {
  try {
    const { BIND_HREF, openHandoffChat } = await import('@controller/lib/team-whatsapp/handoff')
    const memberId = typeof ctx.config.teamMember === 'string' && ctx.config.teamMember ? ctx.config.teamMember : null
    const r = await openHandoffChat({ contact: ctx.contact, reason, runId: ctx.run?.id ?? null, role: isControllerRole(ctx.config.teamRole) ? ctx.config.teamRole : null, memberId })
    if (r.ok) return { teamChat: { id: r.id, url: r.url } }
    return { teamChatError: r.error, ...(r.error === 'no_team_number' ? { teamChatHint: BIND_HREF } : {}) }
  } catch (e) {
    console.error('[workflows] team chat on hand-off failed', (e as Error)?.message ?? e)
    return { teamChatError: 'team_chat_failed' }
  }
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
