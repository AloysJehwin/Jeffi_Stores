import { voiceAgentContext } from './agent/runtime'
import { getTool } from './agent/catalog'
import { invokeTool } from './agent/invoke'
import { appendCallLog, toolLine } from './workflows/call-log'
import type { OutreachLanguage } from './types'
import { CONSENT_REFUSALS, consentArgs, consentHint, nodeTakesConsent } from './agent/consent'
import { runCustomTool } from './agent/custom-tools'
import { saveWhatsAppConsent } from './agent/tools/lead'
import { BACKGROUND_TIMEOUT_S, startBackground } from './agent/background'
import { recordEvent } from './events'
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

export interface RunToolOptions {
  /** voice-service asks to run it in the background; honoured only when the attached tool node says so. */
  background?: boolean
  toolCallId?: string
  /** The caller's latest words, sent with the call; askTeam checks their words against them. */
  heard?: string
}

/** What a finished tool tells the agent, as one line for a background result. */
const replyText = (b: ToolResponse['body']): string => b.say || (b.data ? JSON.stringify(b.data) : '') || (b.ok ? 'done' : '')

export async function runTool(callId: string, tool: string, rawArgs: unknown, now: Date = new Date(), opts: RunToolOptions = {}): Promise<ToolResponse> {
  const ctx = await voiceAgentContext(callId, now)
  // A tool built on the canvas and attached to this call answers to its name first: a node that replaced a catalog tool keeps that name.
  const attached = (ctx?.job?.context as Partial<JobContext> | undefined)?.agent
  const custom = attached?.custom.find(c => c.name === tool)
  const builtin = !custom && !!getTool(tool)
  if (!builtin && !custom) return { status: 404, body: { ok: false, error: `Unknown tool: ${tool}` } }
  if (!ctx) return { status: 404, body: { ok: false, error: 'Unknown call' } }
  if (ctx.call.ended_at) return { status: 409, body: { ok: false, error: 'The call has ended' } }
  const runLogged = (ctx.call as { workflow_run_id?: string | null }).workflow_run_id
  const background = !!opts.background && !!attached?.meta[tool]?.background && custom?.kind !== 'event'

  const execute = async (timeoutS: number | undefined, at: Date): Promise<ToolResponse> => {
    const startedAt = Date.now()
    if (custom) {
      // Their yes to WhatsApp rides on the send, as for a catalog tool (invoke.ts).
      const consent = nodeTakesConsent(custom) ? consentArgs(rawArgs) : null
      if (consent?.agreed && !ctx.contact.consent_whatsapp_at && !ctx.contact.opted_out_at)
        await saveWhatsAppConsent(
          { call: ctx.call, contact: ctx.contact, language: ctx.language, now: at, channel: 'voice', actor: 'voice', scriptVersion: ctx.skill.ref },
          { whatsapp: true, recordingAck: true, quote: consent.quote, via: tool }
        )
      const r = await runCustomTool({ spec: custom, args: rawArgs, timeoutS, contact: ctx.contact, call: ctx.call })
      const refused = r.error?.split(':')[0] ?? ''
      if (consent && CONSENT_REFUSALS.has(refused)) r.error = consentHint(refused, tool)
      // The same audit row a catalog tool leaves: how the call went is read from it (call-events.ts outcomeFromTools).
      await recordEvent(ctx.contact.id, 'tool_call', {
        callId,
        actor: 'voice',
        data: { tool, channel: 'voice', runId: ctx.run?.id ?? null, args: rawArgs ?? {}, ok: r.ok, ...(r.error ? { error: r.error } : {}), custom: custom.kind },
      }).catch(() => {})
      if (runLogged && !background) await appendCallLog(callId, [toolLine(callId, { tool, args: rawArgs ?? {}, ok: r.ok, error: r.error, durationMs: Date.now() - startedAt }, at)])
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
      now: at,
      limits: ctx.limits,
      ...(ctx.unlimited ? { unlimited: true } : {}),
      scriptVersion: ctx.skill.ref,
      ...(opts.heard ? { heard: opts.heard } : {}),
      name: tool,
      args: rawArgs ?? {},
      // With an agent attached, only its tools are offered (the always-on ones are added by invokeTool).
      allowed: attached ? [...attached.tools, ...(attached.outcomes?.length ? ['setOutcome'] : [])] : ctx.skill.skill.meta.tools.voice,
    })
    const { status, ok, say, end, redialLanguage, data, error } = r
    if (runLogged && !background) {
      await appendCallLog(callId, [toolLine(callId, { tool, args: rawArgs ?? {}, ok, say, end, redialLanguage, error, durationMs: Date.now() - startedAt }, at)])
    }
    // A spoken line is final (the LLM is not run again), so the error code only travels when there is no line; a consent
    // refusal's hint travels anyway, for the turn after their answer.
    const hint = !!error && CONSENT_REFUSALS.has(error.split(':')[0])
    const body = { ok, ...(say ? { say } : {}), ...(end ? { end } : {}), ...(redialLanguage ? { redialLanguage } : {}), ...(data ? { data } : {}), ...(error && (!say || hint) ? { error } : {}) }
    return { status, body }
  }

  if (!background) return execute(attached?.meta[tool]?.timeoutS, now)
  // Answered at once; the result is spoken in later (agent/background.ts). end / redialLanguage of a late result are dropped.
  const first = startBackground({
    callId,
    tool,
    toolCallId: opts.toolCallId,
    contactId: ctx.contact.id,
    run: async () => {
      const r = await execute(custom ? BACKGROUND_TIMEOUT_S : undefined, new Date())
      return { ok: r.body.ok, text: replyText(r.body), ...(r.body.error ? { error: r.body.error } : {}) }
    },
  })
  if (runLogged && first) await appendCallLog(callId, [{ stage: 'tool', key: `tool:${callId}:${tool}:bg:${opts.toolCallId ?? now.getTime()}`, at: now, message: `Tool ${tool}: started in the background`, data: { tool, args: rawArgs ?? {}, background: true } }])
  return { status: 200, body: { ok: true, data: { started: true, ...(first ? {} : { alreadyStarted: true }) } } }
}
