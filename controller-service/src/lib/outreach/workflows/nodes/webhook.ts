import { isPlainObject, newResumeToken, resumeUrl } from '../webhooks'
import { at, minutesOf } from './shared'
import type { NodeExecutor } from './types'

/** Parks on a random single-use token kept in the wait's match; the resume route finds the run by it and delivers through the inbox. */
export const waitWebhook: NodeExecutor = {
  async execute(ctx) {
    const token = newResumeToken()
    return {
      kind: 'wait',
      wait: { event: 'webhook', match: { token }, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 1440)).toISOString() },
      output: { resumeUrl: resumeUrl(token), token },
    }
  },
  resume(_ctx, event) {
    if (event === 'timeout') return { port: 'timeout', output: { timedOut: true } }
    const body = event.data.body
    return { port: 'out', output: { ...(isPlainObject(body) ? body : {}), body: body ?? null, headers: isPlainObject(event.data.headers) ? event.data.headers : {} } }
  },
}

const parseBody = (v: unknown): unknown => {
  if (typeof v !== 'string') return v ?? null
  const t = v.trim()
  if (!t) return null
  try {
    return JSON.parse(t)
  } catch {
    return v
  }
}

/** Records the answer on the run's context; the webhook route (response mode "when finished") reads it from there, and the run goes on. */
export const webhookRespond: NodeExecutor = {
  async execute(ctx) {
    const code = Math.floor(Number(ctx.config.status ?? 200))
    const status = Number.isFinite(code) && code >= 200 && code <= 599 ? code : 200
    return { kind: 'next', port: 'out', output: { responded: true, status, headers: isPlainObject(ctx.config.headers) ? ctx.config.headers : {}, body: parseBody(ctx.config.body) } }
  },
}
