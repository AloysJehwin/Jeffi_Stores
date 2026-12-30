import { recordEvent } from '../events'
import { injectToolResult } from '../voice-client'
import { appendCallLog } from '../workflows/call-log'
import { appendTurns } from '../workflows/nodes/memory'

// Background tools (infra/docs/plans/WORKFLOW_ASYNC_TOOLS_AND_CALL_EVENTS.md): the tools route answers "started" at once and the
// tool runs here, in this pod. Its result is logged on the call, kept in the contact's "call" memory and, while the call is
// live, spoken in through voice-service. A pod restart loses a tool still running (the log shows "started" only).

/** A sub-workflow run in the background may take this long, not the seconds a caller waits. */
export const BACKGROUND_TIMEOUT_S = 600
/** workflow_memory key the results are kept under (memory.read with this key sees them). */
export const BACKGROUND_MEMORY_KEY = 'call'
const MEMORY_KEEP = 20
const TEXT_CAP = 500

export interface BackgroundResult {
  ok: boolean
  /** What the agent should hear. */
  text?: string
  error?: string
}

export interface BackgroundJob {
  callId: string
  tool: string
  toolCallId?: string
  contactId: string
  run: () => Promise<BackgroundResult>
}

// One start per tool call id; a retried request does not run the tool twice.
const started = new Map<string, number>()
const prune = (now: number) => {
  for (const [k, t] of started) if (now - t > 2 * BACKGROUND_TIMEOUT_S * 1000) started.delete(k)
}

const clip = (s: string) => (s.length > TEXT_CAP ? `${s.slice(0, TEXT_CAP)}…` : s)

/** The result as one line for the agent. */
export const resultText = (tool: string, r: BackgroundResult): string =>
  r.ok ? `Background task ${tool} finished: ${clip(r.text || 'done')}` : `Background task ${tool} did not work${r.error ? ` (${clip(r.error)})` : ''}${r.text ? `: ${clip(r.text)}` : ''}`

/** Starts the job unless this tool call already started one. Never throws. */
export function startBackground(job: BackgroundJob): boolean {
  const now = Date.now()
  prune(now)
  const key = job.toolCallId ? `${job.callId}:${job.toolCallId}` : null
  if (key && started.has(key)) return false
  if (key) started.set(key, now)
  void finish(job, now).catch(e => console.error(`[outreach] background tool ${job.tool} not finished:`, (e as Error)?.message))
  return true
}

async function finish(job: BackgroundJob, t0: number): Promise<void> {
  let r: BackgroundResult
  try {
    r = await job.run()
  } catch (e) {
    console.error(`[outreach] background tool ${job.tool} failed:`, (e as Error)?.message)
    r = { ok: false, error: 'failed' }
  }
  const text = resultText(job.tool, r)
  // 404 from voice-service: the call is no longer live, so the result is only kept.
  const told = await injectToolResult(job.callId, { tool: job.tool, toolCallId: job.toolCallId, text }).catch(() => false)
  await appendCallLog(job.callId, [
    {
      stage: 'tool',
      key: `tool:${job.callId}:${job.tool}:bg:${job.toolCallId ?? t0}:done`,
      level: r.ok ? 'info' : 'warn',
      message: `Tool ${job.tool} (background): ${r.ok ? 'done' : `failed${r.error ? ` (${r.error})` : ''}`}, ${told ? 'told the caller' : 'the call had ended, kept on the run'}`,
      data: { tool: job.tool, ok: r.ok, ...(r.error ? { error: r.error } : {}), told, durationMs: Date.now() - t0 },
    },
  ])
  // The call node (and call.last) read this back as backgroundResults.
  await recordEvent(job.contactId, 'tool_background', { callId: job.callId, actor: 'voice', data: { tool: job.tool, ok: r.ok, text: clip(r.text || r.error || ''), told } }).catch(() => {})
  await appendTurns({ type: 'contact', id: job.contactId, key: BACKGROUND_MEMORY_KEY }, [{ role: 'assistant', text }], MEMORY_KEEP).catch(e =>
    console.warn(`[outreach] background tool ${job.tool} not kept in memory:`, (e as Error)?.message)
  )
}
