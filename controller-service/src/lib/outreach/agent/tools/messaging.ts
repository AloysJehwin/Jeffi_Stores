import { z } from 'zod'
import * as build from '../../build'
import { missingOf } from '../../build/brief'
import { heldBrief } from '../../build/facts'
import { sendPublishLinks } from '../../build/publish-links'
import { dashboardLink } from '../../dashboard-link'
import { outreachPool } from '../../db'
import { nameOf } from '../../lead-facts'
import { LINES } from '../../prompt'
import { sendOutreachTemplate, sendOutreachText } from '../../whatsapp'
import { isShopperTemplate, SHOPPER_SMS_TEMPLATES, SHOPPER_TEMPLATES } from '../store/template-slugs'
import { deniesBeingAi, sendQuota } from '../guards'
import { isPublished, isUp, publishLinkSent, siteLinkSent, siteLive, siteOf } from '../site-state'
import type { ToolDef, ToolResult } from '../types'
import { advance, ALL, jobFacts, lastMessages, linkFor, liveUrlOf, refusal, str } from './common'

// Contacts of the flagship-store program (kind shopper) get the store's templates; leads keep the outreach ones.
const isShopperContact = (c: { program?: string; kind?: string }) => c.program === 'store' || c.kind === 'shopper'
const LEAD_TEMPLATES = ['details_needed', 'callback', 'trial_ending'] as const

const sendLinkArgs = z.object({ kind: z.enum(['preview', 'live', 'claim']), resend: z.boolean().optional() })
export const sendLink: ToolDef<typeof sendLinkArgs> = {
  name: 'sendLink',
  description:
    'Send them a link on WhatsApp: the preview of their draft, the live site, or the link to claim it. The address is added by the system; you never see it. Needs their WhatsApp consent. The preview and live links are sent once per site: asked again it says alreadySent (pass resend true only when they say they cannot find it).',
  channels: ALL,
  effect: 'send',
  args: sendLinkArgs,
  inputSchema: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: ['preview', 'live', 'claim'], description: 'which link to send' },
      resend: { type: 'boolean', description: 'send the preview again although it was sent (they lost it)' },
    },
    required: ['kind'],
  },
  async run(ctx, a) {
    const { contact, language, limits, now, actor, call } = ctx
    if (contact.kind === 'owner') return refusal('not_for_this_contact', ctx)
    const L = LINES[language]
    const q = await sendQuota(contact.id, 'template', limits, now)
    if (q) return refusal(q, ctx, L.failedSoft)
    const site = await siteOf(contact)
    const live = isUp(contact, site)
    let template: 'preview_ready' | 'claim'
    let url: string | null
    if (a.kind === 'preview') {
      if (!contact.showcase_site_id) return refusal('no_draft', ctx)
      // Not by the site alone: a workflow's step may still ask for the preview of a site that went live meanwhile, and that is no failure.
      if (isPublished(contact) && (await siteLive(ctx, site))) return refusal('already_published', ctx)
      // No second message for the same site, unless asked to resend.
      if (!a.resend && (await siteLinkSent(ctx, site)))
        return { ok: true, data: { sent: false, alreadySent: true, kind: 'preview' }, detail: { alreadySent: true } }
      template = 'preview_ready'
      // build.startDraft is idempotent and mints a fresh preview link each time.
      url = (await build.startDraft(contact.id, { businessName: contact.business_name, language })).previewUrl
    } else if (a.kind === 'live') {
      if (!live) return refusal('not_published', ctx)
      // A workflow step after a publish sends it only when the publish's own message did not go.
      if (!a.resend && (await publishLinkSent(ctx, 'site_live'))) return { ok: true, data: { sent: false, alreadySent: true, kind: 'live' }, detail: { alreadySent: true } }
      const liveUrl = liveUrlOf(site)
      if (!liveUrl) return refusal('no_site', ctx)
      // The claim link was held when the live one failed: it follows a minute after this one, as after a publish.
      const claimUrl = contact.status === 'claimed' || (await publishLinkSent(ctx, 'claim')) ? null : await dashboardLink(contact)
      const r = await sendPublishLinks(contact.id, { liveUrl, claimUrl }, { language, actor, callId: call?.id ?? null })
      if (!r.sent) return { ...refusal(r.failed[0]?.reason ?? 'failed', ctx, L.failedSoft), detail: { whatsapp: r.failed[0]?.reason ?? 'failed' } }
      return { ok: true, data: { sent: true, kind: 'live' }, detail: { claimFollows: !!claimUrl } }
    } else {
      if (!live) return refusal('not_published', ctx)
      if (contact.status === 'claimed') return refusal('already_claimed', ctx)
      template = 'claim'
      // The claim link is a bearer credential: straight into the template, never into data, detail or the audit row.
      url = await dashboardLink(contact)
    }
    if (!url) return refusal('no_site', ctx)
    const sent = await sendOutreachTemplate(contact.id, { template, url, language, actor, callId: call?.id ?? null }, now)
    if (!sent.ok) return { ...refusal(sent.reason, ctx, L.failedSoft), detail: { whatsapp: sent.reason } }
    if (a.kind === 'preview') await advance(contact.id, 'preview_sent', call?.id ?? null, undefined, actor)
    return { ok: true, data: { sent: true, kind: a.kind, mode: sent.mode }, detail: { messageId: sent.messageId } }
  },
}

const sendTemplateArgs = z.object({ template: z.enum([...LEAD_TEMPLATES, ...SHOPPER_TEMPLATES]), missing: z.array(z.string().trim().min(1).max(60)).max(8).optional() })
export const sendWhatsAppTemplate: ToolDef<typeof sendTemplateArgs> = {
  name: 'sendWhatsAppTemplate',
  description:
    'Send one of the approved WhatsApp messages. For a business lead: details_needed (what we still need for their site), callback (confirms the call back time we booked), trial_ending (their trial is about to end); the button link is added by the system. For a store customer: order/confirmed, order/shipped, order/out-for-delivery, order/delivered, order/payment-failed, order/cod_confirm (about their order) or cart/abandoned (their cart); every detail is filled in by the system. Needs their WhatsApp consent.',
  channels: ALL,
  effect: 'send',
  group: 'messaging',
  args: sendTemplateArgs,
  inputSchema: {
    type: 'object',
    properties: {
      template: { type: 'string', enum: [...LEAD_TEMPLATES, ...SHOPPER_TEMPLATES], description: 'lead: details_needed | callback | trial_ending; store customer: the order/* and cart/abandoned messages' },
      missing: { type: 'array', items: str('one missing detail', 60), maxItems: 8, description: 'details_needed only: what is still missing; defaults to what the site brief lacks' },
    },
    required: ['template'],
  },
  async run(ctx, a) {
    const { contact, language, limits, now, actor, call } = ctx
    if (contact.kind === 'owner') return refusal('not_for_this_contact', ctx)
    if (isShopperContact(contact)) {
      if (!isShopperTemplate(a.template)) return refusal('unknown_template', ctx)
      const { sendShopperTemplate } = await import('../store/templates')
      return sendShopperTemplate(ctx, a.template)
    }
    if (isShopperTemplate(a.template)) return refusal('unknown_template', ctx)
    const q = await sendQuota(contact.id, 'template', limits, now)
    if (q) return refusal(q, ctx, LINES[language].failedSoft)
    let callbackAt: Date | undefined
    let trialEndsAt: Date | undefined
    if (a.template === 'callback') {
      const r = await outreachPool().query(`SELECT due_at FROM outreach_agent_tasks WHERE contact_id = $1 AND kind = 'call' AND status = 'pending' ORDER BY due_at LIMIT 1`, [contact.id])
      const due = r.rows[0]?.due_at ?? (contact.status === 'callback' ? contact.next_attempt_at : null)
      if (!due) return refusal('no_callback', ctx)
      callbackAt = new Date(due)
    }
    if (a.template === 'trial_ending') {
      const end = (await siteOf(contact))?.trialEndsAt
      if (!end) return refusal('no_trial', ctx)
      trialEndsAt = new Date(end)
    }
    let url = await linkFor(contact, language)
    let draftError: string | null = null
    // details_needed is often the first message to a new lead: start their draft (as the call does) so the button has a link.
    if (!url && a.template === 'details_needed' && !contact.showcase_site_id && nameOf(contact)) {
      url = await build.startDraft(contact.id, { businessName: nameOf(contact), language }).then(
        d => d.previewUrl,
        e => ((draftError = String((e as Error)?.message ?? e).slice(0, 300)), null)
      )
    }
    if (!url) return { ...refusal('no_site', ctx), ...(draftError ? { detail: { draft: draftError } } : {}) }
    const missing = a.template === 'details_needed' ? (a.missing?.length ? a.missing : (missingOf(heldBrief(contact, jobFacts(ctx.job))) as string[])) : undefined
    const sent = await sendOutreachTemplate(contact.id, { template: a.template, url, missing, callbackAt, trialEndsAt, language, actor, callId: call?.id ?? null }, now)
    if (!sent.ok) return { ...refusal(sent.reason, ctx, LINES[language].failedSoft), detail: { whatsapp: sent.reason } }
    return { ok: true, data: { sent: true, template: a.template, mode: sent.mode }, detail: { messageId: sent.messageId } }
  },
}

const sendTextArgs = z.object({ text: z.string().trim().min(1).max(1000) })
export const sendWhatsAppText: ToolDef<typeof sendTextArgs> = {
  name: 'sendWhatsAppText',
  description: 'Send them a WhatsApp message in your own words. Works only while their 24 hour chat window is open and with their consent. Short, plain text; no links.',
  channels: ['whatsapp', 'follow_up'],
  effect: 'send',
  args: sendTextArgs,
  inputSchema: { type: 'object', properties: { text: str('the message to send', 1000) }, required: ['text'] },
  async run(ctx, a) {
    const { contact, limits, now, actor } = ctx
    // Never claim to be human, whatever the skill says.
    if (deniesBeingAi(a.text)) return { ok: false, error: 'denies_ai', data: { note: 'Never say you are a person or not an AI. Rewrite the message.' } }
    const q = await sendQuota(contact.id, 'text', limits, now)
    if (q) return refusal(q, ctx)
    const sent = await sendOutreachText(contact.id, a.text, { actor }, now)
    if (!sent.ok) return refusal(sent.reason, ctx)
    return { ok: true, data: { sent: true, mode: sent.mode }, detail: { messageId: sent.messageId } }
  },
}

const readMessagesArgs = z.object({ limit: z.number().int().min(1).max(20).optional() })
export const readMessages: ToolDef<typeof readMessagesArgs> = {
  name: 'readMessages',
  description: 'Read the latest WhatsApp messages with this lead, oldest first. Claim links are hidden.',
  channels: ALL,
  effect: 'read',
  args: readMessagesArgs,
  inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 20, description: 'how many messages, default 10' } } },
  async run({ contact }, a): Promise<ToolResult> {
    const messages = await lastMessages(contact.id, a.limit ?? 10)
    return { ok: true, data: { messages } }
  },
}

const sendSmsArgs = z.object({ template: z.enum(SHOPPER_SMS_TEMPLATES) })
export const sendSms: ToolDef<typeof sendSmsArgs> = {
  name: 'sendSms',
  description:
    "Send a store customer an SMS from the store's approved messages: order/confirmed, order/shipped, order/out-for-delivery, order/delivered, order/payment-failed (about their order) or cart/abandoned (their cart). Every detail and link is filled in by the system. A promotional agent also needs the customer not to have opted out of marketing and a DND-clear number.",
  channels: ALL,
  effect: 'send',
  group: 'messaging',
  args: sendSmsArgs,
  inputSchema: { type: 'object', properties: { template: { type: 'string', enum: [...SHOPPER_SMS_TEMPLATES], description: 'which approved SMS to send' } }, required: ['template'] },
  async run(ctx, a) {
    if (!isShopperContact(ctx.contact)) return refusal('not_for_this_contact', ctx)
    const { sendShopperSms } = await import('../store/templates')
    return sendShopperSms(ctx, a.template)
  },
}
