import { voiceAgentContext } from './agent/runtime'
import { getTool } from './agent/catalog'
import { invokeTool } from './agent/invoke'
import { appendCallLog, toolLine } from './workflows/call-log'
import type { OutreachLanguage } from './types'
import { CONSENT_REFUSALS } from './agent/consent'
import { runCustomTool } from './agent/custom-tools'
import type { JobContext } from './agent/types'

// POST /api/internal/outreach/calls/{callId}/tools/{tool}: a thin wrapper over agent/invoke.ts for the voice channel.
// voice-service speaks `say` verbatim and does not run the LLM again for that turn, so every claim of success is a
// line from prompt.ts sent only after the action worked. `end` hangs up after the line; `redialLanguage` ends the call
// and rings back in that language; `data` and `error` go to the LLM (read tools, refusals). The handlers and the
// allow-list live in agent/; every call is audited as a `tool_call` outreach event.

export { advance, applyOptOut, callbackTime } from './agent/tools/common'

export interface ToolReply {
  ok: boolean
  say?: string
  end?: boolean
  redialLanguage?: OutreachLanguage
  data?: Record<string, unknown>
}

export interface ToolResponse {
  status: number
  body: ToolReply & { error?: string }
}

export async function runTool(callId: string, tool: string, rawArgs: unknown, now: Date = new Date()): Promise<ToolResponse> {
  const builtin = !!getTool(tool)
  const ctx = await voiceAgentContext(callId, now)
  // A name outside the catalog may be a tool built on the canvas and attached to this call.
  const attached = (ctx?.job?.context as Partial<JobContext> | undefined)?.agent
  const custom = builtin ? undefined : attached?.custom.find(c => c.name === tool)
  if (!builtin && !custom) return { status: 404, body: { ok: false, error: `Unknown tool: ${tool}` } }
  if (!ctx) return { status: 404, body: { ok: false, error: 'Unknown call' } }
  if (ctx.call.ended_at) return { status: 409, body: { ok: false, error: 'The call has ended' } }
  const startedAt = Date.now()
  const runLogged = (ctx.call as { workflow_run_id?: string | null }).workflow_run_id
  if (custom) {
    const r = await runCustomTool({ spec: custom, args: rawArgs, timeoutS: attached?.meta[tool]?.timeoutS, contact: ctx.contact, call: ctx.call })
    if (runLogged) await appendCallLog(callId, [toolLine(callId, { tool, args: rawArgs ?? {}, ok: r.ok, error: r.error, durationMs: Date.now() - startedAt }, now)])
    return { status: 200, body: { ok: r.ok, ...(r.text ? { data: { result: r.text } } : {}), ...(r.error ? { error: r.error } : {}) } }
  }
  const r = await invokeTool({
    channel: 'voice',
    actor: 'voice',
    job: ctx.job,
    contact: ctx.contact,
    call: ctx.call,
    run: ctx.run,
    language: ctx.language,
    now,
    limits: ctx.limits,
    ...(ctx.unlimited ? { unlimited: true } : {}),
    scriptVersion: ctx.skill.ref,
    name: tool,
    args: rawArgs ?? {},
    // With an agent attached, only its tools are offered (the always-on ones are added by invokeTool).
    allowed: attached ? [...attached.tools, ...(attached.outcomes?.length ? ['setOutcome'] : [])] : ctx.skill.skill.meta.tools.voice,
  })
  const { status, ok, say, end, redialLanguage, data, error } = r
  if (runLogged) {
    await appendCallLog(callId, [toolLine(callId, { tool, args: rawArgs ?? {}, ok, say, end, redialLanguage, error, durationMs: Date.now() - startedAt }, now)])
  }
  // A spoken line is final (the LLM is not run again), so the error code only travels when there is no line; a consent
  // refusal's hint travels anyway, for the turn after their answer.
  const hint = !!error && CONSENT_REFUSALS.has(error.split(':')[0])
  const body = { ok, ...(say ? { say } : {}), ...(end ? { end } : {}), ...(redialLanguage ? { redialLanguage } : {}), ...(data ? { data } : {}), ...(error && (!say || hint) ? { error } : {}) }
  return { status, body }
}
