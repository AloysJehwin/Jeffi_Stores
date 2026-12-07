import * as build from '../../build'
import { readBrief } from '../../build/brief'
import { contactFacts, readFacts } from '../../build/facts'
import { readBuild, isRunning } from '../../build/state'
import { getContact } from '../../contacts'
import { InvalidTransitionError, transition } from '../../state'
import { currentRunLog } from '../run-log'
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

const str = (v: unknown, max: number): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '')

/** The node's rendered business details as the build's seed (each overrides the contact's column). */
function seedOf(config: Record<string, unknown>): build.BuildSeed {
  const highlights = str(config.highlights, 1000).split(/\r?\n/).map(h => h.trim()).filter(Boolean)
  const seed: build.BuildSeed = {
    businessName: str(config.businessName, 200),
    whatTheyDo: str(config.whatTheyDo, 600),
    city: str(config.city, 100),
    address: str(config.address, 300),
    hours: str(config.hours, 160),
    language: str(config.language, 20),
    ...(highlights.length ? { highlights } : {}),
  }
  return seed
}

/** Items joined as sentences, each once: one that another already contains (any case) is dropped. At most `max` characters. */
export function composeAbout(items: unknown[], max = 600): string {
  const clean = items.map(i => (typeof i === 'string' ? i.replace(/\s+/g, ' ').trim() : '')).filter(Boolean)
  const kept = clean.filter((t, i) => !clean.some((o, j) => j !== i && o.toLowerCase().includes(t.toLowerCase()) && (o.length > t.length || j < i)))
  const out = kept.map(t => (/[.!?]$/.test(t) ? t : `${t}.`)).join(' ')
  return out.length > max ? out.slice(0, max).replace(/\s+\S*$/, '').trim() : out
}

/** No pictures never stops the link (the image providers may be down): the site goes out without them, with a warning. */
async function pictureCheck(siteId: unknown): Promise<Record<string, unknown>> {
  if (typeof siteId !== 'string' || !siteId) return {}
  let n: number | null = null
  try {
    n = await build.sitePictures(siteId)
  } catch {
    return {}
  }
  if (typeof n !== 'number') return {}
  if (n > 0) return { pictures: n }
  currentRunLog()?.add({ level: 'warn', kind: 'log', message: 'The site has no pictures (no image provider gave any); it goes out without them', data: { siteId } })
  return { pictures: 0, warning: 'no_pictures' }
}

/** The listing's numbers from the run's trigger data (google_rating, review_count, years_running), as the build's seed takes them. */
const triggerFacts = (data: unknown): build.BuildSeed => {
  const r = readFacts(data && typeof data === 'object' ? data : {})
  return { ...(r.rating !== undefined ? { rating: r.rating } : {}), ...(r.reviewCount !== undefined ? { reviewCount: r.reviewCount } : {}), ...(r.yearsRunning !== undefined ? { yearsRunning: r.yearsRunning } : {}) }
}

/** Starts the preview from the node's business details (else what is on the contact) and waits for the build to end. */
export const showcaseBuild: NodeExecutor = {
  async execute(ctx) {
    const actor = `workflow:${ctx.workflow.id}`
    try {
      await engage(ctx.contact.id, ctx.contact.status, actor)
      const seed = { ...seedOf(ctx.config), ...triggerFacts(ctx.run.context?.trigger?.data) }
      // The category, the lead's notes and what the call learned, as one account of the business (the planner reads it all).
      // seed.whatTheyDo stays the short kind of business: it is the draft's profession line.
      const kind = seed.whatTheyDo || ctx.contact.category || ''
      const learned = readBrief(ctx.contact.extra).whatTheyDo
      const whatTheyDo = composeAbout([kind, seed.notes || contactFacts(ctx.contact).notes, learned]) || undefined
      if (kind) seed.whatTheyDo = kind.slice(0, 120)
      else delete seed.whatTheyDo
      const r = await build.mergeBrief(ctx.contact.id, whatTheyDo ? { whatTheyDo } : {}, seed, { unlimited: !!ctx.testRecipient })
      const fresh = await getContact(ctx.contact.id)
      const state = readBuild(fresh?.extra)
      if (!r.building && !isRunning(state)) {
        if (state.builtAt) return { kind: 'next', port: 'ready', output: { siteId: fresh?.showcase_site_id ?? null, alreadyBuilt: true, ...(await pictureCheck(fresh?.showcase_site_id)) } }
        // No full design is coming (it failed, the site AI is down, or the budget is spent): the sketch is a complete site.
        if (!r.missing.length && fresh?.showcase_site_id && build.sketchWillDo(state, ctx.testRecipient ? Infinity : undefined)) return { kind: 'next', port: 'ready', output: { siteId: fresh.showcase_site_id, design: 'sketch', ...(await pictureCheck(fresh.showcase_site_id)) } }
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
  async resume(ctx, event) {
    if (event !== 'timeout' && event.data.ok !== false) {
      const siteId = event.data.siteId ?? null
      return { port: 'ready', output: { siteId, ...(await pictureCheck(siteId)) } }
    }
    // The full design did not land: the sketch is a complete site, so the link can still go out.
    const error = event === 'timeout' ? 'timeout' : 'build_failed'
    const siteId = (await getContact(ctx.contact.id).catch(() => null))?.showcase_site_id ?? null
    if (!siteId) return { port: 'failed', output: { error } }
    currentRunLog()?.add({ level: 'warn', kind: 'log', message: `The full design did not finish (${error}); the sketch goes out instead`, data: { siteId, error } })
    return { port: 'ready', output: { siteId, design: 'sketch', ...(await pictureCheck(siteId)), warning: error } }
  },
}

/** A fresh preview link of the contact's draft, started when there is none (build.startDraft is idempotent). */
export const showcasePreview: NodeExecutor = {
  async execute(ctx) {
    try {
      await engage(ctx.contact.id, ctx.contact.status, `workflow:${ctx.workflow.id}`)
      const r = await build.startDraft(ctx.contact.id, { businessName: str(ctx.config.businessName, 200) || ctx.contact.business_name, language: str(ctx.config.language, 20) || ctx.contact.language || 'en' })
      return { kind: 'next', port: 'ok', output: { siteId: r.siteId, previewUrl: r.previewUrl } }
    } catch (e) {
      return { kind: 'next', port: 'error', output: { error: e instanceof build.OutreachBuildError ? e.code : errText(e) } }
    }
  },
}

/** One change to the contact's site (build.requestChange): into the design while it runs, else applied to the page. */
export const showcaseChange: NodeExecutor = {
  async execute(ctx) {
    const instruction = str(ctx.config.instruction, 300)
    if (instruction.length < 3) return { kind: 'next', port: 'failed', output: { ok: false, error: 'no_instruction' } }
    try {
      const r = await build.requestChange(ctx.contact.id, instruction, { unlimited: !!ctx.testRecipient })
      return { kind: 'next', port: r.ok ? 'done' : 'failed', output: { ok: r.ok, summary: r.summary } }
    } catch (e) {
      return { kind: 'next', port: 'failed', output: { ok: false, error: errText(e) } }
    }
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
