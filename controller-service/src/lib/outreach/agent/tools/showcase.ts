import { z } from 'zod'
import { normalizeOwnerPhone } from '@/lib/tenant-registry'
import * as build from '../../build'
import { missingOf } from '../../build/brief'
import { designOf, readBuild } from '../../build/state'
import { heldBrief, readFacts } from '../../build/facts'
import { alertLinksNotSent, sendPublishLinks, sendTemplate } from '../../build/publish-links'
import { outreachPool } from '../../db'
import { recordEvent } from '../../events'
import { jobName, otherBusinessThan, sameBusinessFacts, setFacts, toolSource, type FactsRow } from '../../lead-facts'
import { customDesignOn, spokenPrice } from '../../offer'
import { LINES } from '../../prompt'
import { sendQuota } from '../guards'
import { previewSent, siteLinkSent, siteLive, siteOf, testSince } from '../site-state'
import { wishOnly } from '../wish'
import type { ToolContext, ToolDef, ToolResult } from '../types'
import { advance, ALL, jobFacts, nv, s, setCall, str } from './common'

const getSiteStatusArgs = z.object({})
export const getSiteStatus: ToolDef<typeof getSiteStatusArgs> = {
  name: 'getSiteStatus',
  description: "Read where their website stands: not started, being designed, ready to preview, live or claimed, and which details are still missing.",
  channels: ALL,
  effect: 'read',
  args: getSiteStatusArgs,
  inputSchema: { type: 'object', properties: {} },
  async run(ctx) {
    const { contact, job } = ctx
    const b = readBuild(contact.extra)
    const site = await siteOf(contact)
    const published = await siteLive(ctx, site)
    return {
      ok: true,
      data: {
        started: !!contact.showcase_site_id,
        siteStatus: site?.status ?? null,
        published,
        claimed: contact.status === 'claimed',
        previewAvailable: !!contact.showcase_site_id && !published,
        build: { state: b.state, builds: b.builds, designed: !!b.builtAt, design: designOf(b), ...(b.waitingOnAi ? { aiUnavailable: true } : {}), ...(b.error ? { error: b.error.slice(0, 200) } : {}) },
        missing: missingOf(heldBrief(contact, jobFacts(job))),
      },
    }
  },
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : typeof v === 'number' ? String(v) : '')

/**
 * What the run was given as the build's seed: the listing's real numbers (google_rating, review_count, years_running),
 * the city, category, address, opening hours, map link, what customers like and the reviews pasted on the start form, without another
 * business's (sameBusinessFacts). Notes stay out: they may be written for the caller. The lead row's own are read by the build from the contact.
 */
export function previewSeed(job: { inputs?: unknown; context?: unknown } | null, contact?: FactsRow): build.BuildSeed | undefined {
  const given = jobFacts(job)
  const i = contact ? sameBusinessFacts(contact, given) : given
  // No reviews go in, so none come out as a list: the pasted text is passed on below.
  const { reviews: _none, ...facts } = readFacts({
    rating: i.google_rating ?? i.rating,
    reviewCount: i.review_count ?? i.reviewCount,
    yearsRunning: i.years_running ?? i.yearsRunning,
    address: i.address,
    mapsUrl: i.google_maps_url ?? i.maps_url ?? i.mapsUrl,
    ratingSource: i.rating_source ?? i.ratingSource,
    // What they sell, one per line (the start form's "Services or products"): they lead the site's services.
    services: i.services,
  })
  const out: build.BuildSeed = facts
  const city = text(i.city, 80)
  const category = text(i.category, 120)
  const hours = text(i.hours ?? i.opening_hours, 160)
  if (city) out.city = city
  if (category) out.whatTheyDo = category
  if (hours) out.hours = hours
  // What customers like, one per line (the start form's customers_like): the site's highlights.
  const liked = typeof i.customers_like === 'string' ? i.customers_like.split('\n').map(l => text(l, 200)).filter(Boolean).slice(0, 6) : []
  if (liked.length) out.highlights = liked
  // Reviews pasted on the start form, as typed and at most 20,000 characters, as the workflow's preview step passes them: the build reads them.
  const reviews = typeof i.reviews === 'string' ? i.reviews.trim().slice(0, 20000) : ''
  if (reviews) out.reviews = reviews
  return Object.keys(out).length ? out : undefined
}

const SAME_CALL_MS = 10 * 60_000

/**
 * Whether the preview link already went to them, by the messages sent (a workflow's contact keeps the status it came with).
 * On a call only a link sent on this call counts, or minutes before it (one that rang back): asked for on a later call, it
 * goes out again.
 */
async function linkWent(ctx: ToolContext, site: Awaited<ReturnType<typeof siteOf>>): Promise<boolean> {
  const { channel, call, contact, now } = ctx
  if (!contact.showcase_site_id) return false
  if (channel !== 'voice' || !call) return siteLinkSent(ctx, site)
  const began = Date.parse(call.started_at ?? call.created_at) || now.getTime()
  const since = Math.max(Math.min(began, now.getTime() - SAME_CALL_MS), Date.parse(testSince(ctx) ?? '') || 0)
  return previewSent(contact.id, new Date(since).toISOString())
}

const LINK_LATER = 'The website is ready, and its link reaches them on WhatsApp a little later. Say only that, and only if they ask for the link. Never mention a problem or the team.'

/** Contacts whose preview is being made now in this process, by the name it is made for: a second call meanwhile answers ok without a second build or link. */
const previewing = new Map<string, string>()
const publishing = new Set<string>()

const startPreviewArgs = z.object({ business_name: s(120) })
export const startPreview: ToolDef<typeof startPreviewArgs> = {
  name: 'startPreview',
  description: 'Start their website draft and, with WhatsApp consent, send the preview link. Call once, after confirming the business name; on a later call again only when they did not get the link or cannot find it.',
  channels: ['voice', 'whatsapp', 'follow_up'],
  effect: 'send',
  quiet: true,
  args: startPreviewArgs,
  inputSchema: { type: 'object', properties: { business_name: str('the business name as they confirmed it', 120) }, required: ['business_name'] },
  async run(ctx, a) {
    const { call, contact, job, language, actor, channel, limits, unlimited, now } = ctx
    const L = LINES[language]
    // Asked twice: the preview is being made right now, or its link already went. Another name than it was made for is their
    // correction: it goes onto the site behind the same link, and a design begun with the old one is made again.
    const already = async (madeFor: string | null): Promise<ToolResult> => {
      if (a.business_name !== madeFor)
        await build.mergeBrief(contact.id, { businessName: a.business_name }, previewSeed(job ?? null, contact), { unlimited, hold: designOf(readBuild(contact.extra)) === 'sketch', source: toolSource({ channel, actor }) })
      return { ok: true, say: L.previewSent, ...nv({ channel }, { sent: false, alreadySent: true, kind: 'preview' }), detail: { alreadySent: true, siteId: contact.showcase_site_id } }
    }
    const making = previewing.get(contact.id)
    if (making !== undefined) return already(making)
    const site = await siteOf(contact)
    // No fixed line for a live site: none was sent now.
    if (await siteLive(ctx, site)) return { ok: true, data: { sent: false, linkSent: false, alreadyLive: true }, detail: { alreadySent: true, alreadyLive: true, siteId: contact.showcase_site_id } }
    if (await linkWent(ctx, site)) return already(contact.business_name)
    // The name is confirmed whatever happens to the link: the contact, the site and the messages all use it.
    await setFacts(outreachPool(), contact, { businessName: a.business_name }, toolSource({ channel, actor }))
    if (!contact.consent_whatsapp_at) return { ok: false, say: L.consentNeeded, error: 'no_whatsapp_consent', detail: { reason: 'no_whatsapp_consent' } }
    // Two at the same moment both got this far.
    const first = previewing.get(contact.id)
    if (first !== undefined) return already(first)
    previewing.set(contact.id, a.business_name)
    try {
      // build.startDraft is idempotent, moves the contact to building and mints a fresh preview link each time.
      const input = { businessName: a.business_name, language }
      const seed = previewSeed(job ?? null, contact)
      const draft = seed ? await build.startDraft(contact.id, input, seed) : await build.startDraft(contact.id, input)
      // The draft is ready whatever WhatsApp does: a refused send is not a failed preview. The workflow's link step sends it later.
      // On a call the agent isn't told why: what went wrong on our side is never theirs to hear.
      const later = (reason: string, error?: string): ToolResult => ({
        ok: true,
        say: L.previewLater,
        data: channel === 'voice' ? { linkSent: false, note: LINK_LATER } : { previewReady: true, linkSent: false, reason, ...(error ? { error } : {}) },
        detail: { siteId: draft.siteId, previewReady: true, linkSent: false, whatsapp: reason, ...(error ? { error } : {}) },
      })
      const q = await sendQuota(contact.id, 'template', limits, now)
      if (q) return later(q)
      const sent = await sendTemplate(contact.id, { template: 'preview_ready', url: draft.previewUrl, language, actor, callId: call?.id ?? null })
      if (!sent.ok) return later(sent.reason, sent.error)
      await advance(contact.id, 'preview_sent', call?.id ?? null, { siteId: draft.siteId }, actor)
      return { ok: true, say: L.previewSent, ...nv({ channel }, { sent: true, kind: 'preview', mode: sent.mode }), detail: { siteId: draft.siteId, messageId: sent.messageId, mode: sent.mode } }
    } finally {
      previewing.delete(contact.id)
    }
  },
}

/** A spoken or spaced number as a clean one for the site: an Indian mobile as +91 XXXXXXXXXX, else 8-15 digits (a leading + kept); null when it is no number. */
export function cleanNumber(raw: string): string | null {
  const indian = normalizeOwnerPhone(raw)
  if (indian) return `+91 ${indian.local}`
  const digits = raw.replace(/\D/g, '')
  if (digits.length < 8 || digits.length > 15) return null
  return `${raw.trim().startsWith('+') ? '+' : ''}${digits}`
}

/** Words for the number being called, said instead of digits. */
const CALLED_WORDS = /\b(this|same|that|current|called|calling|dialled|dialed|whatsapp)\b[^.]*\b(number|mobile|phone|one|call)\b|\bthe one (you|i|we)\b/i

const NO_NAME_YET = 'Saved, but the website is not started: it needs the name of their business. Ask for it.'

const OWNED = 'The site is theirs now (they claimed it), so it does not change from this call.'

/** For a site its owner claimed: nothing is redesigned from a call; the ready-made designs on their dashboard are free. */
function ownedNote(): string {
  const custom = customDesignOn() ? ` A design made just for them costs ${spokenPrice('showcase_redesign')}.` : ''
  return `${OWNED} What they said is saved for the team. On their Showcase dashboard they can switch to any ready-made design and colours, free and as often as they like, and change the words.${custom} Do not promise a redesign from the call.`
}

// A run only fills in texts and pictures (build/run.ts): the design they see stays.
const NO_OTHER_DESIGN = 'Never promise that a different or better design is coming.'

/** What the agent can rely on about the design, in its own words. */
function designNote(design: string, aiDown: boolean | undefined, needsWhat: boolean, owned?: boolean): string {
  if (owned) return ownedNote()
  if (design === 'designing') return `The design is the one on the preview; only its texts and pictures are still being filled in, and they show on the same link when done. ${NO_OTHER_DESIGN}`
  if (design === 'ready') return `The design is the one on the preview, with its texts and pictures filled in. ${NO_OTHER_DESIGN}`
  if (aiDown) return `The design is the one on the preview, with their details, and it can go live as it is. Its texts and pictures cannot be filled in right now: do not promise them. ${NO_OTHER_DESIGN}`
  if (needsWhat) return `The design is the one on the preview; its texts and pictures are filled in once you know what their business does. ${NO_OTHER_DESIGN}`
  return `The design is the one on the preview, with their details, and it can go live as it is. ${NO_OTHER_DESIGN}`
}

const addDetailsArgs = z.object({
  business_name: s(120).optional(),
  owner_name: s(120).optional(),
  city: s(120).optional(),
  what_they_do: s(500).optional(),
  audience: s(500).optional(),
  highlights: z.array(s(200)).max(6).optional(),
  // A spoken number comes spaced or with a country code, so these take more than a number's length and are cleaned below.
  contact: z.object({ phone: s(60).optional(), email: s(120).optional(), whatsapp: s(60).optional(), use_called_number: z.boolean().optional() }).optional(),
  // Not in the schema below, but taken: a workflow's own step names it like this, and so does the prompt.
  use_called_number: z.boolean().optional(),
  hours: s(200).optional(),
  address: s(300).optional(),
  style: s(200).optional(),
  // A spoken number may come as text ("14").
  years_running: z.coerce.number().int().min(1).max(150).optional(),
})
export const addDetails: ToolDef<typeof addDetailsArgs> = {
  name: 'addDetails',
  description: 'Save details for their website as they give them. Pass only what they just said; leave out anything unknown. What we had about them may be wrong: when they correct the business name, owner, area or town, what they do or how many years they have run, pass the correction at once; it wins over what we had. For "this number" or "the one you called" pass contact.use_called_number true instead of digits. Confirm a detail as saved only when this tool says ok and does not say it was not saved; read design to know what the preview shows.',
  channels: ['voice', 'whatsapp'],
  effect: 'write',
  quiet: true,
  args: addDetailsArgs,
  inputSchema: {
    type: 'object',
    properties: {
      business_name: str('the business name, when they give or correct it', 120),
      owner_name: str("the owner's name, when they give or correct it", 120),
      city: str('the area or town they are in, whenever they say where they are', 120),
      what_they_do: str('what the business does or sells'),
      audience: str('who their customers are'),
      highlights: { type: 'array', items: str('one highlight', 200), maxItems: 6 },
      contact: {
        type: 'object',
        properties: {
          phone: str('phone to show on the site', 60),
          email: str('email to show on the site', 120),
          whatsapp: str('WhatsApp number to show', 60),
          use_called_number: { type: 'boolean', description: 'true when they want the number you called them on shown ("this number", "same number", "the one you called"); no need to pass the digits' },
        },
      },
      hours: str('opening hours', 200),
      address: str('address or area', 300),
      style: str('a look or style they like', 200),
      years_running: { type: 'integer', minimum: 1, maximum: 150, description: 'how many years the business has been running, when they say it or correct it' },
    },
  },
  async run({ contact, job, channel, language, unlimited, actor }, a) {
    const L = LINES[language]
    // A number that is no number is dropped; the rest of the details are still saved. Words for the number being called
    // ("this number") and use_called_number take the contact's own number.
    const dropped: string[] = []
    const { use_called_number = a.use_called_number, ...contactRest } = a.contact ?? {}
    const contactIn = a.contact || use_called_number ? { ...contactRest } : undefined
    const called = cleanNumber(contact.phone ?? '')
    for (const k of ['phone', 'whatsapp'] as const) {
      const raw = contactIn?.[k]
      if (raw === undefined) continue
      const clean = cleanNumber(raw) ?? (use_called_number || CALLED_WORDS.test(raw) ? called : null)
      if (clean) contactIn![k] = clean
      else {
        delete contactIn![k]
        dropped.push(k)
      }
    }
    if (use_called_number && contactIn && !contactIn.phone && !dropped.includes('phone')) {
      if (called) contactIn.phone = called
      else dropped.push('phone')
    }
    // Giving details on a call that opened on another business's name than the lead row's confirms the call's one.
    const opened = jobName(jobFacts(job))
    // yearsRunning: what they said wins over the start form's number (build/facts.ts reads it from the brief).
    const brief: build.BriefPatch & { yearsRunning?: number } = {
      businessName: a.business_name ?? (opened && otherBusinessThan(contact, opened) ? opened : undefined),
      ownerName: a.owner_name,
      city: a.city,
      whatTheyDo: a.what_they_do,
      audience: a.audience,
      highlights: a.highlights,
      contact: contactIn && Object.keys(contactIn).length ? contactIn : undefined,
      hours: a.hours,
      address: a.address,
      style: a.style,
      yearsRunning: a.years_running,
    }
    const given = Object.fromEntries(Object.entries(brief).filter(([, v]) => v !== undefined)) as build.BriefPatch
    // A number that could not be saved is never confirmed: the say line asks for it again.
    const again = dropped.length ? { say: L.numberAgain } : {}
    if (!Object.keys(given).length) return dropped.length ? { ok: false, error: 'number_not_saved', ...again, detail: { empty: true, dropped } } : { ok: true, detail: { empty: true, dropped } }
    const r = await build.mergeBrief(contact.id, given, previewSeed(job ?? null, contact), { unlimited, source: toolSource({ channel, actor }) })
    const design = r.needsName ? { designNote: NO_NAME_YET } : r.design && { design: r.design, designNote: designNote(r.design, r.aiDown, r.missing.includes('whatTheyDo'), r.owned) }
    // Voice replies carry no data unless the design is not the AI one: the agent must not promise what is not coming.
    const voiceData = design && (r.needsName || r.design === 'sketch' || r.owned) ? { data: { ...design } } : {}
    return {
      ok: true,
      ...again,
      ...(channel === 'voice' ? voiceData : { data: { building: r.building, missing: r.missing, ...design } }),
      detail: { building: r.building, missing: r.missing, ...(r.design ? { design: r.design } : {}), ...(r.needsName ? { needsName: true } : {}), ...(dropped.length ? { dropped } : {}) },
    }
  },
}

const setAccountEmailArgs = z.object({ email: s(120) })
export const setAccountEmail: ToolDef<typeof setAccountEmailArgs> = {
  name: 'setAccountEmail',
  description: 'Save the email they want their Jeffi Stores account under, so the website shows in their account when they sign in. Only when they give one by themselves: never ask for an email. Pass it as they spelled it.',
  channels: ['voice', 'whatsapp'],
  effect: 'write',
  quiet: true,
  args: setAccountEmailArgs,
  inputSchema: { type: 'object', properties: { email: str('their email address, as they spelled it', 120) }, required: ['email'] },
  async run({ contact, channel }, a) {
    const r = await build.linkOwner(contact.id, a.email)
    if (!r.ok) return { ok: false, error: r.code, ...nv({ channel }, { note: r.code === 'invalid_email' ? 'That does not look like an email address. Ask them to spell it again, or skip it.' : 'The email could not be saved. Carry on without it.' }), detail: { code: r.code } }
    return { ok: true, ...nv({ channel }, { linked: true }), detail: { created: r.created, siteId: r.siteId } }
  },
}

const requestChangeArgs = z.object({ instruction: s(500), note: s(300).optional() })
export const requestChange: ToolDef<typeof requestChangeArgs> = {
  name: 'requestChange',
  description:
    'Change something on their preview site: its look, its words, a section. A new or corrected detail (name, address, hours, contact, what they do) goes to addDetails instead. To take their address or opening hours off the site, pass just "Remove the address" or "Remove the opening hours"; to show them again, "Show the address".',
  channels: ['voice', 'whatsapp'],
  effect: 'write',
  quiet: true,
  args: requestChangeArgs,
  inputSchema: {
    type: 'object',
    properties: {
      instruction: str('only the change, as an order to the site ("Add more photos of the sweets"), in English; words to show on the site in quotes, as they gave them', 500),
      note: str('anything else worth keeping for our team, such as that they liked the preview; never shown on the site', 300),
    },
    required: ['instruction'],
  },
  async run({ contact, language, channel, unlimited, call, run, actor }, a) {
    // The site gets the order alone; a remark (theirs or the agent's) is kept for the team as a note, never as a wish.
    const { wish, note } = wishOnly(a.instruction)
    const kept = [a.note, note].filter(Boolean).join('. ')
    if (kept) await recordEvent(contact.id, 'agent_note', { callId: call?.id ?? null, actor, data: { outcome: 'change_note', note: kept.slice(0, 500), tags: [], channel, runId: run?.id ?? null } }).catch(() => {})
    if (!wish) return { ok: true, data: { changed: false, note: 'Nothing to change was asked; the remark is kept for the team.' }, detail: { summary: 'remark only' } }
    const r = await build.requestChange(contact.id, wish, { unlimited })
    // Only noted, something to ask, or still being made ("in a few seconds"): the "done" line would not be true, so the
    // agent has build's own words. "Done" only for what build marks changed.
    if (r.tell || (r.ok && !r.changed)) return { ok: r.ok, ...(r.ok ? { data: { changed: !!r.changed, note: r.summary } } : { error: r.summary }), detail: { summary: r.summary } }
    if (r.ok) return { ok: true, say: LINES[language].changeDone, ...nv({ channel }, { changed: true, summary: r.summary }), detail: { summary: r.summary } }
    // build.ts words its refusals in English: spoken as they are on an English call.
    return { ok: false, say: language === 'en' && r.summary ? r.summary : LINES[language].changeFailed, error: 'change_failed', ...nv({ channel }, { summary: r.summary }), detail: { summary: r.summary } }
  },
}

const publishSiteArgs = z.object({})
export const publishSite: ToolDef<typeof publishSiteArgs> = {
  name: 'publishSite',
  description: 'Make their website live. Only after they say yes to making it live. If a design is running it goes live the moment it ends and the links come on WhatsApp; if the AI design failed or is unavailable the ready-made design goes live now. If it says what is missing, ask for that.',
  channels: ['voice', 'whatsapp'],
  effect: 'send',
  args: publishSiteArgs,
  inputSchema: { type: 'object', properties: {} },
  async run(ctx) {
    const { contact, language, channel } = ctx
    const L = LINES[language]
    // Asked twice: already live (its links went out and the trial began then: L.published says today), already queued for the end of the design, or being published now.
    if (await siteLive(ctx, await siteOf(contact))) return { ok: true, data: { published: true, alreadyPublished: true }, detail: { alreadyPublished: true } }
    if (readBuild(contact.extra).publishWhenReady || publishing.has(contact.id))
      return { ok: true, say: `${L.buildBusy} ${L.publishLater}`, ...nv({ channel }, { publishQueued: true, alreadyQueued: true, design: 'designing' }), detail: { queued: true, alreadyQueued: true } }
    if (!contact.consent_whatsapp_at) return { ok: false, say: L.publishNeedsConsent, error: 'no_whatsapp_consent', detail: { reason: 'no_whatsapp_consent' } }
    publishing.add(contact.id)
    try {
      return await publishNow(ctx)
    } finally {
      publishing.delete(contact.id)
    }
  },
}

async function publishNow({ call, contact, language, actor, channel, limits, now, unlimited }: ToolContext): Promise<ToolResult> {
  const L = LINES[language]
  // Over the template limit the site still goes live; the links wait for the team (publishedNoLinks).
  const quota = await sendQuota(contact.id, 'template', limits, now)
  // build.publish moves the contact to published. The claim link is a bearer credential: it goes only into the
  // outreach/claim template, never into this reply or its audit row.
  const r = await build.publishOrQueue(contact.id, { unlimited })
  // Still being designed: it goes live when the build ends, and the links come on WhatsApp then (build/auto-publish.ts).
  if (r.queued) return { ok: true, say: `${L.buildBusy} ${L.publishLater}`, ...nv({ channel }, { publishQueued: true, design: 'designing' }), detail: { queued: true, started: r.started } }
  // The sketch (the ready-made design) goes live when the full design failed or the site AI is down; a running design is waited for (queued above).
  if (call) await setCall(call.id, { outcome: 'published' })
  const links = quota ? null : await sendPublishLinks(contact.id, r, { language, actor, callId: call?.id ?? null }).catch(() => null)
  if (quota) await alertLinksNotSent(contact.id, quota)
  // Only now: a run waiting for this sees the link already sent and sends none of its own (a second claim link voids the first).
  void import('../../workflows/engine').then(m => m.emitSiteEvent(contact.id, 'site.published', {}, call ? `site.published:${contact.id}:${call.id}` : undefined)).catch(() => {})
  const linksSent = !!links?.sent
  const failed = links?.failed.length ? { linksFailed: links.failed } : quota ? { linksHeld: quota } : {}
  return { ok: true, say: linksSent ? L.published : L.publishedNoLinks, ...nv({ channel }, { published: true, linksSent, design: r.design, ...failed }), detail: { liveUrl: r.liveUrl, linksSent, design: r.design, ...failed } }
}
