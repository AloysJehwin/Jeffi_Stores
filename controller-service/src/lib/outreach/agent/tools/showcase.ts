import { z } from 'zod'
import { normalizeOwnerPhone } from '@/lib/tenant-registry'
import * as build from '../../build'
import { missingOf, readBrief } from '../../build/brief'
import { readBuild } from '../../build/state'
import { LINES } from '../../prompt'
import { LANGUAGES } from '../../types'
import { sendOutreachTemplate } from '../../whatsapp'
import { sendQuota } from '../guards'
import type { ToolDef } from '../types'
import { advance, ALL, isPublished, nv, s, setCall, siteOf, str } from './common'

const getSiteStatusArgs = z.object({})
export const getSiteStatus: ToolDef<typeof getSiteStatusArgs> = {
  name: 'getSiteStatus',
  description: "Read where their website stands: not started, being designed, ready to preview, live or claimed, and which details are still missing.",
  channels: ALL,
  effect: 'read',
  args: getSiteStatusArgs,
  inputSchema: { type: 'object', properties: {} },
  async run({ contact }) {
    const b = readBuild(contact.extra)
    const site = await siteOf(contact)
    const published = isPublished(contact)
    return {
      ok: true,
      data: {
        started: !!contact.showcase_site_id,
        siteStatus: site?.status ?? null,
        published,
        claimed: contact.status === 'claimed',
        previewAvailable: !!contact.showcase_site_id && !published,
        build: { state: b.state, builds: b.builds, designed: !!b.builtAt, ...(b.error ? { error: b.error.slice(0, 200) } : {}) },
        missing: missingOf(readBrief(contact.extra)),
      },
    }
  },
}

const startPreviewArgs = z.object({ business_name: s(120) })
export const startPreview: ToolDef<typeof startPreviewArgs> = {
  name: 'startPreview',
  description: 'Start their website draft and, with WhatsApp consent, send the preview link. Call once, after confirming the business name.',
  channels: ['voice', 'whatsapp', 'follow_up'],
  effect: 'send',
  args: startPreviewArgs,
  inputSchema: { type: 'object', properties: { business_name: str('the business name as they confirmed it', 120) }, required: ['business_name'] },
  async run({ call, contact, language, actor, channel, limits, now }, a) {
    const L = LINES[language]
    if (!contact.consent_whatsapp_at) return { ok: false, say: L.consentNeeded, error: 'no_whatsapp_consent', detail: { reason: 'no_whatsapp_consent' } }
    const q = await sendQuota(contact.id, 'template', limits, now)
    if (q) return { ok: false, say: L.failedSoft, error: q, detail: { reason: q } }
    // build.startDraft is idempotent, moves the contact to building and mints a fresh preview link each time.
    const draft = await build.startDraft(contact.id, { businessName: a.business_name, language })
    const sent = await sendOutreachTemplate(contact.id, { template: 'preview_ready', url: draft.previewUrl, actor, callId: call?.id ?? null })
    if (!sent.ok) return { ok: false, say: L.failedSoft, error: sent.reason, detail: { siteId: draft.siteId, whatsapp: sent.reason } }
    await advance(contact.id, 'preview_sent', call?.id ?? null, { siteId: draft.siteId }, actor)
    return { ok: true, say: L.previewSent, ...nv({ channel }, { sent: true, kind: 'preview', mode: sent.mode }), detail: { siteId: draft.siteId, messageId: sent.messageId, mode: sent.mode } }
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

const addDetailsArgs = z.object({
  what_they_do: s(500).optional(),
  audience: s(500).optional(),
  highlights: z.array(s(200)).max(6).optional(),
  // A spoken number comes spaced or with a country code, so these take more than a number's length and are cleaned below.
  contact: z.object({ phone: s(60).optional(), email: s(120).optional(), whatsapp: s(60).optional() }).optional(),
  hours: s(200).optional(),
  address: s(300).optional(),
  style: s(200).optional(),
  language: z.enum(LANGUAGES).optional(),
})
export const addDetails: ToolDef<typeof addDetailsArgs> = {
  name: 'addDetails',
  description: 'Save details for their website as they give them. Pass only what they just said; leave out anything unknown.',
  channels: ['voice', 'whatsapp'],
  effect: 'write',
  args: addDetailsArgs,
  inputSchema: {
    type: 'object',
    properties: {
      what_they_do: str('what the business does or sells'),
      audience: str('who their customers are'),
      highlights: { type: 'array', items: str('one highlight', 200), maxItems: 6 },
      contact: {
        type: 'object',
        properties: { phone: str('phone to show on the site', 60), email: str('email to show on the site', 120), whatsapp: str('WhatsApp number to show', 60) },
      },
      hours: str('opening hours', 200),
      address: str('address or area', 300),
      style: str('a look or style they like', 200),
      language: { type: 'string', enum: [...LANGUAGES], description: "the website's language, if they asked for one" },
    },
  },
  async run({ contact, channel }, a) {
    // A number that is no number is dropped with a note; the rest of the details are still saved.
    const dropped: string[] = []
    const contactIn = a.contact && { ...a.contact }
    for (const k of ['phone', 'whatsapp'] as const) {
      const raw = contactIn?.[k]
      if (raw === undefined) continue
      const clean = cleanNumber(raw)
      if (clean) contactIn![k] = clean
      else {
        delete contactIn![k]
        dropped.push(k)
      }
    }
    const brief: build.OutreachBrief = {
      whatTheyDo: a.what_they_do,
      audience: a.audience,
      highlights: a.highlights,
      contact: contactIn && Object.keys(contactIn).length ? contactIn : undefined,
      hours: a.hours,
      address: a.address,
      style: a.style,
      language: a.language,
    }
    const given = Object.fromEntries(Object.entries(brief).filter(([, v]) => v !== undefined)) as build.OutreachBrief
    if (!Object.keys(given).length) return { ok: true, ...(dropped.length ? nv({ channel }, { note: `The ${dropped.join(' and ')} number was not a valid number, so it was not saved. Ask them to say it again.` }) : {}), detail: { empty: true, dropped } }
    const r = await build.mergeBrief(contact.id, given)
    const note = dropped.length ? { note: `The ${dropped.join(' and ')} number was not a valid number, so it was not saved. Ask them to say it again.` } : {}
    return { ok: true, ...nv({ channel }, { building: r.building, missing: r.missing, ...note }), detail: { building: r.building, missing: r.missing, ...(dropped.length ? { dropped } : {}) } }
  },
}

const setAccountEmailArgs = z.object({ email: s(120) })
export const setAccountEmail: ToolDef<typeof setAccountEmailArgs> = {
  name: 'setAccountEmail',
  description: 'Save the email they want their Jeffi Stores account under, so the website shows in their account when they sign in. Optional: only when they offer one; never press for it. Pass it as they spelled it.',
  channels: ['voice', 'whatsapp'],
  effect: 'write',
  args: setAccountEmailArgs,
  inputSchema: { type: 'object', properties: { email: str('their email address, as they spelled it', 120) }, required: ['email'] },
  async run({ contact, channel }, a) {
    const r = await build.linkOwner(contact.id, a.email)
    if (!r.ok) return { ok: false, error: r.code, ...nv({ channel }, { note: r.code === 'invalid_email' ? 'That does not look like an email address. Ask them to spell it again, or skip it.' : 'The email could not be saved. Carry on without it.' }), detail: { code: r.code } }
    return { ok: true, ...nv({ channel }, { linked: true }), detail: { created: r.created, siteId: r.siteId } }
  },
}

const requestChangeArgs = z.object({ instruction: s(500) })
export const requestChange: ToolDef<typeof requestChangeArgs> = {
  name: 'requestChange',
  description: 'Change something on their preview site, in their words.',
  channels: ['voice', 'whatsapp'],
  effect: 'write',
  args: requestChangeArgs,
  inputSchema: { type: 'object', properties: { instruction: str('the change they asked for') }, required: ['instruction'] },
  async run({ contact, language, channel }, a) {
    const r = await build.requestChange(contact.id, a.instruction)
    if (r.ok) return { ok: true, say: LINES[language].changeDone, ...nv({ channel }, { changed: true, summary: r.summary }), detail: { summary: r.summary } }
    // build.ts words its refusals in English: spoken as they are on an English call.
    return { ok: false, say: language === 'en' && r.summary ? r.summary : LINES[language].changeFailed, error: 'change_failed', ...nv({ channel }, { summary: r.summary }), detail: { summary: r.summary } }
  },
}

const publishSiteArgs = z.object({})
export const publishSite: ToolDef<typeof publishSiteArgs> = {
  name: 'publishSite',
  description: 'Make their website live. Only after they say yes to making it live. If it is still being designed it goes live the moment it is ready and the links come on WhatsApp.',
  channels: ['voice', 'whatsapp'],
  effect: 'send',
  args: publishSiteArgs,
  inputSchema: { type: 'object', properties: {} },
  async run({ call, contact, language, actor, channel, limits, now }) {
    const L = LINES[language]
    if (!contact.consent_whatsapp_at) return { ok: false, say: L.publishNeedsConsent, error: 'no_whatsapp_consent', detail: { reason: 'no_whatsapp_consent' } }
    // Over the template limit the site still goes live; the links wait for the team (publishedNoLinks).
    const quota = await sendQuota(contact.id, 'template', limits, now)
    // build.publish moves the contact to published. The claim link is a bearer credential: it goes only into the
    // outreach/claim template, never into this reply or its audit row.
    const r = await build.publishOrQueue(contact.id)
    // Still being designed: it goes live when the build ends, and the links come on WhatsApp then (build/auto-publish.ts).
    if (r.queued) return { ok: true, say: `${L.buildBusy} ${L.publishLater}`, ...nv({ channel }, { publishQueued: true }), detail: { queued: true, started: r.started } }
    if (call) await setCall(call.id, { outcome: 'published' })
    const live = quota ? null : await sendOutreachTemplate(contact.id, { template: 'site_live', url: r.liveUrl, actor, callId: call?.id ?? null })
    const claim = quota ? null : r.claimUrl ? await sendOutreachTemplate(contact.id, { template: 'claim', url: r.claimUrl, actor, callId: call?.id ?? null }) : { ok: true as const }
    const linksSent = !!live?.ok && !!claim?.ok
    return { ok: true, say: linksSent ? L.published : L.publishedNoLinks, ...nv({ channel }, { published: true, linksSent }), detail: { liveUrl: r.liveUrl, linksSent } }
  },
}
