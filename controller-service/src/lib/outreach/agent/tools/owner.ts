import { z } from 'zod'
import { sendOutreachText } from '../../whatsapp'
import { OWNER_LINK_PAGES, ownerRefOf, type OwnerLinkPage } from '../../owners/ref'
import { sendQuota } from '../guards'
import type { ToolContext, ToolDef, ToolResult } from '../types'
import { ALL, refusal, s, str } from './common'

// Tools for the platform's store-owner agents (docs/plans/PLATFORM_AGENTS.md). Each runs only for an owner contact
// (kind 'owner', with its store and owner), reads through the control-plane helpers in lib/outreach/owners/state.ts and
// hands the model small, safe facts: no keys, no phone numbers, no full addresses.

// The readers pull in the control plane and the store helpers: loaded on use, so the catalog stays light.
const state = () => import('../../owners/state')

const NONE = { type: 'object', properties: {} }
const noArgs = z.object({})

const own = (ctx: ToolContext) => ownerRefOf(ctx.contact)
const notOwner = (ctx: ToolContext) => refusal('not_owner_contact', ctx)
const unavailable = (ctx: ToolContext) => refusal('unavailable', ctx)

export const getStoreStatus: ToolDef<typeof noArgs> = {
  name: 'getStoreStatus',
  description:
    "Read the owner's store: plan, trial end, store status, live address, how many setup steps are done and what is next, whether WhatsApp is linked and the custom domain state.",
  channels: ALL,
  effect: 'read',
  group: 'owner',
  args: noArgs,
  inputSchema: NONE,
  async run(ctx): Promise<ToolResult> {
    const ref = own(ctx)
    if (!ref) return notOwner(ctx)
    const st = await (await state()).loadStoreStatus(ref.tenantId, ctx.now)
    return st ? { ok: true, data: { ...st } } : unavailable(ctx)
  },
}

export const getSetupChecklist: ToolDef<typeof noArgs> = {
  name: 'getSetupChecklist',
  description: "Read the store's setup guide: how many steps are done and the steps still open (required first), each with its status.",
  channels: ALL,
  effect: 'read',
  group: 'owner',
  args: noArgs,
  inputSchema: NONE,
  async run(ctx): Promise<ToolResult> {
    const ref = own(ctx)
    if (!ref) return notOwner(ctx)
    const c = await (await state()).loadSetupChecklist(ref.tenantId)
    return c ? { ok: true, data: { ...c } } : unavailable(ctx)
  },
}

export const getKybStatus: ToolDef<typeof noArgs> = {
  name: 'getKybStatus',
  description: "Read the store's business verification (KYB): the review status, why it was not accepted, and what is still missing or needs a fix. Never shows document numbers.",
  channels: ALL,
  effect: 'read',
  group: 'owner',
  args: noArgs,
  inputSchema: NONE,
  async run(ctx): Promise<ToolResult> {
    const ref = own(ctx)
    if (!ref) return notOwner(ctx)
    const k = await (await state()).loadKybStatus(ref.tenantId, ref.ownerId)
    return k ? { ok: true, data: { ...k } } : unavailable(ctx)
  },
}

export const getWalletStatus: ToolDef<typeof noArgs> = {
  name: 'getWalletStatus',
  description: "Read the store's wallet: balance, the minimum it must keep and whether it is low (it pays for shipping and messages).",
  channels: ALL,
  effect: 'read',
  group: 'owner',
  args: noArgs,
  inputSchema: NONE,
  async run(ctx): Promise<ToolResult> {
    const ref = own(ctx)
    if (!ref) return notOwner(ctx)
    const w = await (await state()).loadWalletStatus(ref.tenantId)
    return w ? { ok: true, data: { ...w } } : unavailable(ctx)
  },
}

export const getPlanOptions: ToolDef<typeof noArgs> = {
  name: 'getPlanOptions',
  description: 'Read the plans the owner can choose, with their monthly price in rupees, from the plans table. Never quote a price this does not return.',
  channels: ALL,
  effect: 'read',
  group: 'owner',
  args: noArgs,
  inputSchema: NONE,
  async run(ctx): Promise<ToolResult> {
    const ref = own(ctx)
    if (!ref) return notOwner(ctx)
    const plans = await (await state()).loadPlanOptions()
    return plans ? { ok: true, data: { plans } } : unavailable(ctx)
  },
}

const PAGE_LABEL: Record<OwnerLinkPage, string> = {
  dashboard: 'Your Jeffi Stores dashboard',
  setup: 'Your store setup guide',
  kyb: 'Business verification',
  wallet: 'Your wallet (top up here)',
  plans: 'Plans and billing',
  whatsapp: 'Link WhatsApp to your store',
  domains: 'Your domains',
  support: 'Help from the Jeffi Stores team',
}

const linkArgs = z.object({ page: z.enum(OWNER_LINK_PAGES) })
export const sendOwnerLink: ToolDef<typeof linkArgs> = {
  name: 'sendOwnerLink',
  description:
    'Send the owner a link on WhatsApp to one page: dashboard, setup (setup guide), kyb (business verification), wallet (top up), plans, whatsapp (link WhatsApp), domains or support. The address is added by the system; you never see it.',
  channels: ALL,
  effect: 'send',
  group: 'owner',
  args: linkArgs,
  inputSchema: { type: 'object', properties: { page: { type: 'string', enum: [...OWNER_LINK_PAGES], description: 'which page to send' } }, required: ['page'] },
  async run(ctx, a): Promise<ToolResult> {
    const ref = own(ctx)
    if (!ref) return notOwner(ctx)
    const q = await sendQuota(ctx.contact.id, 'text', ctx.limits, ctx.now)
    if (q) return refusal(q, ctx)
    const url = await (await state()).ownerLinkFor(a.page, ref.tenantId)
    if (!url) return refusal('no_store', ctx)
    const sent = await sendOutreachText(ctx.contact.id, `${PAGE_LABEL[a.page]}: ${url}`, { actor: ctx.actor }, ctx.now)
    if (!sent.ok) return { ...refusal(sent.reason, ctx), detail: { whatsapp: sent.reason } }
    return { ok: true, data: { sent: true, page: a.page, mode: sent.mode }, detail: { messageId: sent.messageId } }
  },
}

const ticketArgs = z.object({ summary: s(500) })
export const createOwnerTicket: ToolDef<typeof ticketArgs> = {
  name: 'createOwnerTicket',
  description: "Open (or add to) the owner's support conversation so the Jeffi Stores team sees it and follows up. Give a short summary of what they need. Say a person will reply; never promise a time.",
  channels: ALL,
  effect: 'write',
  group: 'owner',
  args: ticketArgs,
  inputSchema: { type: 'object', properties: { summary: str('what the owner needs, in a sentence or two', 500) }, required: ['summary'] },
  async run(ctx, a): Promise<ToolResult> {
    const ref = own(ctx)
    if (!ref) return notOwner(ctx)
    const t = await (await state()).raiseOwnerTicket({ ...ref, phone: ctx.contact.phone, name: ctx.contact.owner_name, summary: a.summary })
    return { ok: true, data: { ticket: 'raised', status: t.status }, detail: { conversationId: t.conversationId } }
  },
}

export const OWNER_TOOLS: ToolDef<any>[] = [getStoreStatus, getSetupChecklist, getKybStatus, getWalletStatus, getPlanOptions, sendOwnerLink, createOwnerTicket]
