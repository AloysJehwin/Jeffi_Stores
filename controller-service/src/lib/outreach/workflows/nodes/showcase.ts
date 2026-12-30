import * as build from '../../build'
import { readBrief } from '../../build/brief'
import { contactFacts, readFacts, servicesIn } from '../../build/facts'
import { readBuild, isRunning } from '../../build/state'
import * as steps from '../../build/steps'
import { getContact } from '../../contacts'
import { nameOf, personSaid, tradeOf } from '../../lead-facts'
import { InvalidTransitionError, transition } from '../../state'
import { wishOnly } from '../../agent/wish'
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

/** The node's rendered business details as the build's seed: inputs, so they only fill what the lead does not have. */
function seedOf(config: Record<string, unknown>): build.BuildSeed {
  const highlights = str(config.highlights, 1000).split(/\r?\n/).map(h => h.trim()).filter(Boolean)
  const seed: build.BuildSeed = {
    businessName: str(config.businessName, 200),
    whatTheyDo: str(config.whatTheyDo, 600),
    city: str(config.city, 100),
    address: str(config.address, 300),
    hours: str(config.hours, 160),
    language: str(config.language, 20),
    mapsUrl: str(config.google_maps_url, 500),
    ...(highlights.length ? { highlights } : {}),
    ...pasted(config.reviews),
    ...ratedOn(config),
  }
  return seed
}

/** Reviews pasted on the start form, as typed: the build reads them (build/facts.ts). A spread, so the seed takes it before and after BuildSeed names it. */
const pasted = (v: unknown): { reviews?: string } => {
  const reviews = str(v, 20000)
  return reviews ? { reviews } : {}
}

/** Where the rating is from (the start form's rating_source; none: Google). A spread, as pasted. */
const ratedOn = (src: Record<string, unknown>): { ratingSource?: string } => {
  const ratingSource = str(src.rating_source ?? src.ratingSource, 60)
  return ratingSource ? { ratingSource } : {}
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

/** The listing's facts from the run's trigger data (google_rating, review_count, years_running, address, hours, google_maps_url, reviews), as the build's seed takes them: field by field, as the build reads facts in its own shapes. */
const triggerFacts = (data: unknown): build.BuildSeed => {
  const src = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  const f = readFacts(src)
  const hours = str(src.hours ?? src.opening_hours, 160)
  return {
    ...(f.rating !== undefined ? { rating: f.rating } : {}),
    ...(f.reviewCount !== undefined ? { reviewCount: f.reviewCount } : {}),
    ...(f.yearsRunning !== undefined ? { yearsRunning: f.yearsRunning } : {}),
    ...(f.address ? { address: f.address } : {}),
    ...(f.mapsUrl ? { mapsUrl: f.mapsUrl } : {}),
    ...(hours ? { hours } : {}),
    ...(f.services?.length ? { services: f.services } : {}),
    ...pasted(src.reviews),
    ...ratedOn(src),
  }
}

/** The brief and seed a node's details make: the category, the lead's notes and what is stored as one account of the business (the planner reads it all); seed.whatTheyDo stays the short kind of business, the draft's profession line. Once they have said what they do, that account stands as it is. */
function briefOf(ctx: Parameters<NodeExecutor['execute']>[0]): { seed: build.BuildSeed; whatTheyDo: string | undefined } {
  const own = seedOf(ctx.config)
  const seed: build.BuildSeed = { ...own, ...triggerFacts(ctx.run.context?.trigger?.data), ...(own.address ? { address: own.address } : {}), ...(own.hours ? { hours: own.hours } : {}), ...(own.mapsUrl ? { mapsUrl: own.mapsUrl } : {}), ...pasted(ctx.config.reviews), ...ratedOn(ctx.config) }
  // What they sell (the start form's services, else the lead's) leads the site's services and, with no highlights given, stands as them.
  const given = servicesIn(seed.services)
  const services = given.length ? given : (contactFacts(ctx.contact).services ?? [])
  if (services.length) {
    seed.services = services
    if (!seed.highlights?.length && !readBrief(ctx.contact.extra).highlights?.length) seed.highlights = services
  }
  const kind = tradeOf(ctx.contact, seed.whatTheyDo) ?? ''
  const learned = readBrief(ctx.contact.extra).whatTheyDo
  const whatTheyDo = personSaid(ctx.contact, 'whatTheyDo') ? undefined : composeAbout([kind, seed.notes || contactFacts(ctx.contact).notes, learned]) || undefined
  if (kind) seed.whatTheyDo = kind.slice(0, 120)
  else delete seed.whatTheyDo
  return { seed, whatTheyDo }
}

const codeOf = (e: unknown) => (e instanceof build.OutreachBuildError ? e.code : errText(e))

/** The alias of the whole build for graphs saved before the steps: one call that does every step (infra/docs/plans/WORKFLOW_BUILDER_NODES.md §7). Starts the preview from the node's business details (else what is on the contact) and waits for the build to end. */
export const showcaseBuild: NodeExecutor = {
  async execute(ctx) {
    const actor = `workflow:${ctx.workflow.id}`
    try {
      await engage(ctx.contact.id, ctx.contact.status, actor)
      const { seed, whatTheyDo } = briefOf(ctx)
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
      return { kind: 'next', port: 'failed', output: { error: codeOf(e) } }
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

/** Business facts: the draft, and the brief and listing numbers it is built from (node details, else the contact), saved without starting the design. */
export const showcaseFacts: NodeExecutor = {
  async execute(ctx) {
    try {
      await engage(ctx.contact.id, ctx.contact.status, `workflow:${ctx.workflow.id}`)
      const { seed, whatTheyDo } = briefOf(ctx)
      const r = await steps.runFacts(ctx.contact.id, whatTheyDo ? { whatTheyDo } : {}, seed)
      const output = { siteId: r.siteId, kind: seed.whatTheyDo ?? '', whatTheyDo: r.brief.whatTheyDo ?? '', language: r.brief.language ?? seed.language ?? '', ready: r.ready, missing: r.missing }
      // Without a name there is no site yet (build.mergeBrief).
      const error = !r.siteId ? 'no_business_name' : r.ready ? null : 'brief_incomplete'
      if (error) {
        await steps.recordStep(ctx.contact.id, 'facts', false, { error, missing: r.missing })
        return { kind: 'next', port: 'failed', output: { ...output, error } }
      }
      await steps.recordStep(ctx.contact.id, 'facts', true, { siteId: r.siteId, missing: r.missing })
      return { kind: 'next', port: 'ok', output }
    } catch (e) {
      return { kind: 'next', port: 'failed', output: { error: codeOf(e) } }
    }
  },
}

/** Write copy: tagline, story, services and numbers for the site from the saved brief. The kind of business and language come from the node (by default the previous step's output). */
export const showcaseCopy: NodeExecutor = {
  async execute(ctx) {
    try {
      const seed: build.BuildSeed = { whatTheyDo: str(ctx.config.whatTheyDo, 120), language: str(ctx.config.language, 20) }
      const r = await steps.runCopy(ctx.contact.id, seed)
      await steps.recordStep(ctx.contact.id, 'copy', true, { siteId: r.siteId, tagline: r.tagline, services: r.services })
      return { kind: 'next', port: 'ok', output: r }
    } catch (e) {
      await recordFailure(ctx.contact.id, 'copy', codeOf(e))
      return { kind: 'next', port: 'failed', output: { error: codeOf(e) } }
    }
  },
}

/** Find pictures. No pictures never stops the link: the step still exits ok, with a warning (only a missing site fails). */
export const showcasePictures: NodeExecutor = {
  async execute(ctx) {
    try {
      const r = await steps.runPictures(ctx.contact.id)
      const none = r.pictures === 0 && !r.coming
      if (none) currentRunLog()?.add({ level: 'warn', kind: 'log', message: 'The site has no pictures (no image provider gave any); it goes out without them', data: { siteId: r.siteId } })
      else if (r.coming) currentRunLog()?.add({ level: 'info', kind: 'log', message: 'More pictures are being made; they show on the site as they are ready', data: { siteId: r.siteId, coming: r.coming } })
      const output = { siteId: r.siteId, pictures: r.pictures, ...(none ? { warning: 'no_pictures' } : {}) }
      await steps.recordStep(ctx.contact.id, 'pictures', true, output)
      return { kind: 'next', port: 'ok', output }
    } catch (e) {
      await recordFailure(ctx.contact.id, 'pictures', codeOf(e))
      return { kind: 'next', port: 'failed', output: { error: codeOf(e) } }
    }
  },
}

/** The site's pictures, sketch ones included: a warning only when it has none. */
async function pictureWarning(siteId: unknown): Promise<Record<string, unknown>> {
  if (typeof siteId !== 'string' || !siteId) return {}
  const n = await build.sitePictures(siteId, true).catch(() => null)
  if (typeof n !== 'number') return {}
  return n > 0 ? { pictures: n } : { pictures: 0, warning: 'no_pictures' }
}

// The failed exit still goes out when recording the failure fails too.
async function recordFailure(contactId: string, step: steps.StepName, error: string) {
  try {
    await steps.recordStep(contactId, step, false, { error })
  } catch {}
}

async function composed(contactId: string, output: Record<string, unknown>) {
  await steps.recordStep(contactId, 'compose', true, output)
  return output
}

/** Compose the site: the sections and the design, one background run that this step waits for. A design that does not land still exits ok with the sketch (the link can go out), as Build Showcase site does. */
export const showcaseCompose: NodeExecutor = {
  async execute(ctx) {
    const id = ctx.contact.id
    try {
      await engage(id, ctx.contact.status, `workflow:${ctx.workflow.id}`)
      const style = str(ctx.config.style, 200)
      const r = await build.mergeBrief(id, style ? { style } : {}, undefined, { unlimited: !!ctx.testRecipient })
      const fresh = await getContact(id)
      const state = readBuild(fresh?.extra)
      const siteId = fresh?.showcase_site_id ?? null
      if (!r.building && !isRunning(state)) {
        if (state.builtAt) return { kind: 'next', port: 'ok', output: await composed(id, { siteId, design: 'design', alreadyBuilt: true, ...(await pictureWarning(siteId)) }) }
        if (r.missing.includes('whatTheyDo')) {
          await steps.recordStep(id, 'compose', false, { error: 'brief_incomplete' })
          return { kind: 'next', port: 'failed', output: { error: 'brief_incomplete', missing: r.missing } }
        }
        if (siteId && build.sketchWillDo(state, ctx.testRecipient ? Infinity : undefined)) return { kind: 'next', port: 'ok', output: await composed(id, { siteId, design: 'sketch', ...(await pictureWarning(siteId)) }) }
        await steps.recordStep(id, 'compose', false, { error: 'not_started' })
        return { kind: 'next', port: 'failed', output: { error: 'not_started', missing: r.missing } }
      }
      return { kind: 'wait', wait: { event: 'site.ready', match: {}, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 30)).toISOString() }, output: { siteId, building: true } }
    } catch (e) {
      await recordFailure(id, 'compose', codeOf(e))
      return { kind: 'next', port: 'failed', output: { error: codeOf(e) } }
    }
  },
  async resume(ctx, event) {
    const id = ctx.contact.id
    if (event !== 'timeout' && event.data.ok !== false) {
      const siteId = event.data.siteId ?? null
      return { port: 'ok', output: await composed(id, { siteId, design: 'design', ...(await pictureWarning(siteId)) }) }
    }
    const error = event === 'timeout' ? 'timeout' : 'build_failed'
    const siteId = (await getContact(id).catch(() => null))?.showcase_site_id ?? null
    if (!siteId) {
      await steps.recordStep(id, 'compose', false, { error })
      return { port: 'failed', output: { error } }
    }
    currentRunLog()?.add({ level: 'warn', kind: 'log', message: `The full design did not finish (${error}); the sketch goes out instead`, data: { siteId, error } })
    return { port: 'ok', output: await composed(id, { siteId, design: 'sketch', ...(await pictureWarning(siteId)), warning: error }) }
  },
}

/** Design QA: the no-AI checks on the built page, fixing what is safe. Findings never stop the link; only a missing site fails. */
export const showcaseQa: NodeExecutor = {
  async execute(ctx) {
    try {
      const r = await steps.runQa(ctx.contact.id)
      await steps.recordStep(ctx.contact.id, 'qa', true, { checked: r.checked, found: r.found, fixed: r.fixed })
      return { kind: 'next', port: 'ok', output: { siteId: r.siteId, checked: r.checked, found: r.found, fixed: r.fixed, left: r.left } }
    } catch (e) {
      await recordFailure(ctx.contact.id, 'qa', codeOf(e))
      return { kind: 'next', port: 'failed', output: { error: codeOf(e) } }
    }
  },
}

/** A fresh preview link of the contact's draft, started when there is none (build.startDraft is idempotent). Its pictures start with it only when the step finds them (`findPictures`): reading a link costs nothing. */
export const showcasePreview: NodeExecutor = {
  async execute(ctx) {
    try {
      await engage(ctx.contact.id, ctx.contact.status, `workflow:${ctx.workflow.id}`)
      const c = ctx.contact
      const language = (personSaid(c, 'language') && c.language) || str(ctx.config.language, 20) || c.language || 'en'
      const businessName = nameOf(c) || str(ctx.config.businessName, 200)
      if (!businessName && !c.showcase_site_id) return { kind: 'next', port: 'error', output: { error: 'no_business_name' } }
      const r = await build.startDraft(c.id, { businessName, language }, undefined, { photos: ctx.config.findPictures === true })
      return { kind: 'next', port: 'ok', output: { siteId: r.siteId, previewUrl: r.previewUrl } }
    } catch (e) {
      return { kind: 'next', port: 'error', output: { error: e instanceof build.OutreachBuildError ? e.code : errText(e) } }
    }
  },
}

/** One change to the contact's site (build.requestChange): into the design while it runs, else applied to the page. */
export const showcaseChange: NodeExecutor = {
  async execute(ctx) {
    // The order alone reaches the site; an agent's remark ("the owner approved the preview…") stays in the output as a note.
    const { wish: instruction, note } = wishOnly(str(ctx.config.instruction, 300))
    const noted = note ? { note } : {}
    if (instruction.length < 3) return { kind: 'next', port: 'failed', output: { ok: false, error: 'no_instruction', ...noted } }
    try {
      const r = await build.requestChange(ctx.contact.id, instruction, { unlimited: !!ctx.testRecipient })
      return { kind: 'next', port: r.ok ? 'done' : 'failed', output: { ok: r.ok, summary: r.summary, ...(r.error ? { error: r.error } : {}), ...noted } }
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
