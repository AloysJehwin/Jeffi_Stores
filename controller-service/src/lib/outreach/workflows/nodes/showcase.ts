import * as build from '../../build'
import { readBuild, isRunning } from '../../build/state'
import { getContact } from '../../contacts'
import { InvalidTransitionError, transition } from '../../state'
import { at, callTool, errText, minutesOf } from './shared'
import type { NodeExecutor } from './types'

// A lead the workflow brings to Showcase has to be "engaged" for the build and publish steps to move its status along
// (new → interested → building → preview_sent → published). Workflow contacts start as 'new', so the first Showcase
// step lifts them.
async function engage(contactId: string, status: string, actor: string): Promise<void> {
  if (status !== 'new' && status !== 'queued') return
  try {
    await transition({ id: contactId }, 'interested', { actor, data: { reason: 'workflow_showcase' } })
  } catch (e) {
    if (!(e instanceof InvalidTransitionError)) throw e
  }
}

/** Starts the preview from the brief so far (extra brief text, else the lead's category) and waits for the build to end. */
export const showcaseBuild: NodeExecutor = {
  async execute(ctx) {
    const actor = `workflow:${ctx.workflow.id}`
    try {
      await engage(ctx.contact.id, ctx.contact.status, actor)
      const text = String(ctx.config.brief ?? '').trim().slice(0, 1000)
      const whatTheyDo = text || ctx.contact.category || undefined
      const r = await build.mergeBrief(ctx.contact.id, whatTheyDo ? { whatTheyDo } : {})
      const fresh = await getContact(ctx.contact.id)
      const state = readBuild(fresh?.extra)
      if (!r.building && !isRunning(state)) {
        if (state.builtAt) return { kind: 'next', port: 'ready', output: { siteId: fresh?.showcase_site_id ?? null, alreadyBuilt: true } }
        return { kind: 'next', port: 'failed', output: { error: r.missing.length ? 'brief_incomplete' : 'not_started', missing: r.missing } }
      }
      return {
        kind: 'wait',
        wait: { event: 'site.ready', match: {}, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 30)).toISOString() },
        output: { siteId: fresh?.showcase_site_id ?? null, building: true },
      }
    } catch (e) {
      return { kind: 'next', port: 'failed', output: { error: e instanceof build.OutreachBuildError ? e.code : errText(e) } }
    }
  },
  resume(_ctx, event) {
    if (event === 'timeout') return { port: 'failed', output: { error: 'timeout' } }
    return event.data.ok === false ? { port: 'failed', output: { error: 'build_failed' } } : { port: 'ready', output: { siteId: event.data.siteId ?? null } }
  },
}

/** Takes the site live through the publishSite tool (consent, quotas and the link templates are its own). */
export const showcasePublish: NodeExecutor = {
  async execute(ctx) {
    try {
      await engage(ctx.contact.id, ctx.contact.status, `workflow:${ctx.workflow.id}`)
    } catch (e) {
      return { kind: 'next', port: 'error', output: { ok: false, error: errText(e) } }
    }
    // publishSite exists for voice and WhatsApp only, so it runs as the WhatsApp channel it would use with this contact.
    const out = await callTool(ctx, 'publishSite', {}, 'whatsapp')
    if (!out.ok) return { kind: 'next', port: 'error', output: { ok: false, error: out.error ?? 'failed' } }
    if (out.data?.publishQueued) {
      return { kind: 'wait', wait: { event: 'site.published', match: {}, timeoutAt: at(ctx.now, 120).toISOString() }, output: { queued: true } }
    }
    return { kind: 'next', port: 'ok', output: { ok: true, ...(out.data ?? {}) } }
  },
  resume(_ctx, event) {
    return event === 'timeout' ? { port: 'error', output: { error: 'timeout' } } : { port: 'ok', output: { siteId: event.data.siteId ?? null } }
  },
}
