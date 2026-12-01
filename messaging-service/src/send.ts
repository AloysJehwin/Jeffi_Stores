import { randomUUID } from 'node:crypto'
import { planSlots, parseMetaTemplateRef, type SendMessageRequest, type Channel, type WaSlotPlan } from '@jeffi/api-contracts'
import { mediaPriceInr, messagePriceInr, processingFeeInr } from '@jeffi/pricing'
import * as wallet from '@jeffi/wallet'
import { db, one } from './db.js'
import { signLink } from '@jeffi/tenancy'
import * as tpl from './templates-v2.js'
import { poolsForTenant } from './pools.js'
import * as gov from './governance.js'
import { render, missingKeys, type Vars } from './render.js'
import { sendEmail } from './providers/email.js'
import { sendSms, sendWhatsApp } from './providers/twilio.js'
import * as aws from './providers/aws.js'
import * as meta from './providers/meta.js'
import { messagingProvider, type MessagingProvider } from './providers/policy.js'
import { tenantSender, SenderError, type SenderAudience } from './providers/senders.js'
import { ensurePricing } from './pricing-sheet.js'
import { wrapEmail } from './mail-shell.js'
import { hostUrl, MediaError } from './media.js'

export class SendError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message)
  }
}

export interface MessageRow {
  id: string
  tenant_id: string
  api_key_id: string | null
  batch_id: string | null
  channel: Channel
  to_address: string
  from_address: string | null
  template_slug: string | null
  subject: string | null
  body: string
  status: string
  provider: string | null
  provider_ref: string | null
  price_inr: string
  charged_inr: string
  error: string | null
  reference: string | null
  metadata: unknown
  created_at: string
  updated_at: string
}

export const toApi = (m: MessageRow) => ({
  id: m.id,
  channel: m.channel,
  to: m.to_address,
  template: m.template_slug,
  status: m.status,
  provider_ref: m.provider_ref,
  body: m.body,
  price_inr: Number(m.price_inr),
  charged_inr: Number(m.charged_inr),
  error: m.error,
  reference: m.reference,
  created_at: new Date(m.created_at).toISOString(),
  updated_at: new Date(m.updated_at).toISOString(),
})

const PLATFORM_DOMAIN = process.env.PLATFORM_DOMAIN || 'jeffistores.in'

interface Ctx {
  tenantId: string
  tenantSlug?: string
  apiKeyId?: string
  batchId?: string
  internal?: boolean
  space?: tpl.Space
  /** A send as the platform that goes out from this store's numbers (set only for internal platform calls). */
  senderTenant?: string
}

// v2 library only (store space: the standard, else the store's own; api space: tenant copy → platform default). The legacy message_templates fallback was
// removed in Phase 0 — scripts/backfill-legacy-wa-to-v2.ts migrates any legacy WA row into a v2
// template_family first, then every tenant has a v2 copy at every slug it ever used.
// waProvider: the WhatsApp provider that will send; its own ref and approval decide whether the copy is live.
export async function resolveTemplate(tenantId: string, channel: string, slug: string, space: tpl.Space = 'store', waProvider: tpl.WaProvider = 'twilio') {
  const { pools } = await poolsForTenant(tenantId)
  let t = await tpl.findBySlugWithDefaults(pools, tenantId, channel, slug, 'en', space)
  // Jeffi's controls for API customers: only allowed standard templates; reviewed versions only.
  if (t && space === 'api' && tenantId !== tpl.PLATFORM_TENANT_ID) {
    const s = await gov.getSettings(tenantId)
    if (t.family.tenant_id === tpl.PLATFORM_TENANT_ID && !gov.standardAllowed(s, channel, slug))
      throw new SendError(404, 'template_not_available', `The ${channel} template '${slug}' is not enabled for this workspace`)
    const v = t.variant as any
    if (t.family.tenant_id !== tpl.PLATFORM_TENANT_ID && v.review_status !== 'approved') {
      if (!v.approved_version_id) throw new SendError(422, 'template_pending_review', `'${slug}' is waiting for Jeffi's review and has no approved version yet`)
      const approved = await pools.tenant.query(`SELECT * FROM template_version WHERE id=$1`, [v.approved_version_id]).then(r => r.rows[0])
      if (approved) t = { ...t, version: approved }
    }
  }
  // WhatsApp only delivers approved templates: a tenant copy that isn't approved yet falls back to the
  // standard approved one, and an edited-but-unapproved version sends the approved text it replaces.
  if (channel === 'whatsapp' && t && !tpl.refFor(t.variant, waProvider) && tenantId !== tpl.PLATFORM_TENANT_ID)
    t = (await tpl.findBySlug(pools.platform, tpl.PLATFORM_TENANT_ID, channel, slug, 'en', 'store', true)) ?? t
  if (t?.version) {
    const pool = t.family.tenant_id === tpl.PLATFORM_TENANT_ID ? pools.platform : pools.tenant
    const ref = channel === 'whatsapp' ? tpl.refFor(t.variant, waProvider) : null
    const live = ref ? (await tpl.liveVersion(pool, t.variant.id, ref, waProvider)) ?? t.version : t.version
    return { subject: live.subject, preheader: live.preheader ?? null, body: live.body, provider_ref: (channel === 'whatsapp' ? ref : t.variant.provider_ref) ?? undefined, dlt: t.variant.dlt ?? undefined, category: t.family.category ?? undefined, blocks: live.blocks as any, layout: live.layout, meta_category: t.variant.meta_category ?? undefined }
  }
  return null
}

// WhatsApp templates with a header image `<prefix>{{n}}` and/or a URL button `<host>/{{m}}`: callers may
// pass media_url / button_url instead of the raw path and link code. A media_url outside the approved prefix
// (any host, any image format) is re-hosted on our CDN first, which is charged as media.
const PH = /\{\{\s*(\d+)\s*\}\}/
const mediaErr = (e: unknown): never => { throw e instanceof MediaError ? new SendError(e.status, e.code, e.message) : e }
// Values come back keyed by the submitted slot (plan); `variables` may name either that slot or the
// stored one when it isn't a body slot.
// metaDirect: a Meta number takes the header file itself (uploaded per send), never a re-hosted CDN path.
async function actionVars(ctx: Ctx, blocks: any, plan: WaSlotPlan, vars: Vars, req: SendMessageRequest, metaDirect = false): Promise<{ vars: Vars; mediaHosted: boolean }> {
  const out: Vars = {}
  let mediaHosted = false
  const given = (r: { from: string; to: string }) => vars[r.to] ?? (plan.bodySlots.includes(r.from) ? undefined : vars[r.from])
  const media: string = blocks?.types?.['twilio/media']?.media?.[0] ?? ''
  const mediaSlot = metaDirect ? undefined : plan.media?.to
  const mediaGiven = plan.media && !metaDirect ? given(plan.media) : undefined
  if (mediaSlot && mediaGiven) out[mediaSlot] = mediaGiven
  else if (mediaSlot) {
    const prefix = media.slice(0, media.search(PH))
    if (!req.media_url) throw new SendError(422, 'missing_variables', `This template has an image header — pass media_url (an image under ${prefix}) or variables.${mediaSlot}`, { missing: [mediaSlot] })
    let url = req.media_url
    if (!url.startsWith(prefix)) {
      const h = await hostUrl(url, prefix).catch(e => {
        if (e instanceof MediaError) mediaErr(e)
        throw new SendError(422, 'media_host_unsupported', `This template's header must be under ${prefix}, which is not our media CDN — pass a link under it`)
      })
      url = h.url
      mediaHosted = h.fresh
      if (!url.startsWith(prefix)) throw new SendError(500, 'media_host_mismatch', `Re-hosted media is not under ${prefix}`)
    }
    out[mediaSlot] = url.slice(prefix.length)
  }
  const bi = (blocks?.buttons ?? []).findIndex((b: any) => b.type === 'url' && PH.test(b.value ?? ''))
  const link = bi >= 0 ? plan.links[bi] : null
  const linkSlot = link?.to
  const linkGiven = link ? given(link) : undefined
  if (linkSlot && linkGiven) out[linkSlot] = linkGiven
  else if (linkSlot) {
    if (!req.button_url) throw new SendError(422, 'missing_variables', `This template has a link button — pass button_url or variables.${linkSlot}`, { missing: [linkSlot] })
    // Signed links resolve on any environment's redirect host; the row only counts clicks.
    const signed = signLink(req.button_url)
    const code = signed?.id ?? randomUUID().replace(/-/g, '').slice(0, 10)
    await db.query(`INSERT INTO short_link (code, tenant_id, destination_url, kind) VALUES ($1,$2,$3,'page') ON CONFLICT (code) DO NOTHING`, [code, ctx.tenantId, req.button_url])
    out[linkSlot] = signed?.token ?? code
  }
  return { vars: out, mediaHosted }
}

// The insert variables every template can use without the caller passing them: store details, the
// store's custom variables, date/year and recipient fallbacks. The caller's own values always win.
const sysCache = new Map<string, { at: number; vars: Vars }>()
export async function systemVars(tenantId: string): Promise<Vars> {
  const hit = sysCache.get(tenantId)
  if (hit && Date.now() - hit.at < 60_000) return hit.vars
  const found = await poolsForTenant(tenantId).catch(() => null)
  // site_settings / template_variables have no tenant_id: a workspace tenant without its own store DB
  // shares the flagship pool, and reading them there would sign its messages as the platform.
  const own = !!found && (tenantId === tpl.PLATFORM_TENANT_ID || found.pool !== db)
  // Missing tables / DB hiccup: fall back to the defaults rather than failing the send.
  const q = async <T>(sql: string, args: unknown[] = []) => { if (!own) return [] as T[]; try { return (await found!.pools.tenant.query(sql, args)).rows as T[] } catch { return [] as T[] } }
  const [settings, custom, tenant] = await Promise.all([
    q<{ key: string; value: string }>(`SELECT key, value FROM site_settings WHERE key IN ('business_name','business_email','business_phone','business_web')`),
    q<{ key: string; value: string }>(`SELECT key, value FROM template_variables WHERE is_enabled`),
    tenantId === tpl.PLATFORM_TENANT_ID
      ? undefined
      : db.query<{ display_name: string; slug: string }>(`SELECT display_name, slug FROM tenants WHERE id=$1`, [tenantId]).then(r => r.rows[0]).catch(() => undefined),
  ])
  const set = Object.fromEntries(settings.map(r => [r.key, r.value]))
  const name = set.business_name || tenant?.display_name || ''
  const vars: Vars = {
    ...Object.fromEntries(custom.map(c => [c.key, c.value ?? ''])),
    store_name: name,
    brand_name: name,
    store_email: set.business_email || '',
    store_phone: set.business_phone || '',
    store_web: set.business_web || (tenant?.slug && tenantId !== tpl.PLATFORM_TENANT_ID ? `${tenant.slug}.${PLATFORM_DOMAIN}` : ''),
    current_year: String(new Date().getFullYear()),
    date: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }),
    customer_first_name: 'there',
    customer_name: 'there',
    customer_last_name: '',
  }
  sysCache.set(tenantId, { at: Date.now(), vars })
  return vars
}

/** The store's own approved template on its Meta number (wa_meta_templates, submitted by wa-meta.ts), by catalog slug. */
export async function approvedMetaRef(tenantId: string, slug: string, locale = 'en'): Promise<string> {
  const { pools } = await poolsForTenant(tenantId)
  const row = await pools.tenant
    .query<{ ref: string | null }>(`SELECT ref FROM wa_meta_templates WHERE slug=$1 AND locale=$2 AND status='approved'`, [slug, locale])
    .then(r => r.rows[0])
    .catch(() => undefined)
  if (!row?.ref) throw new SendError(422, 'template_not_approved', `'${slug}' is not approved on your WhatsApp number yet`)
  return row.ref
}

/** Resolve template + variables into the final subject/body. */
async function compose(ctx: Ctx, req: SendMessageRequest) {
  const given = (req.variables ?? {}) as Vars
  const vars: Vars = {
    ...(await systemVars(ctx.tenantId)),
    ...(req.channel === 'email' ? { customer_email: req.to } : {}),
    ...(given.customer_first_name && !given.customer_name ? { customer_name: given.customer_first_name } : {}),
    ...(given.customer_name && !given.customer_first_name ? { customer_first_name: String(given.customer_name).trim().split(/\s+/)[0] } : {}),
    ...given,
  }
  let subject = req.subject ?? null
  let body = req.body ?? ''
  let providerRef: string | undefined = req.provider_ref
  let dlt: { templateId?: string; header?: string; messageType: 'TRANSACTIONAL' | 'PROMOTIONAL' } = { templateId: req.dlt_template_id, messageType: 'TRANSACTIONAL' }
  let layout: 'store' | 'none' = req.layout ?? 'store'
  let preheader: string | null = null
  let mediaHosted = false
  let waVars: Record<string, string> | null = null
  let waHeader: string | undefined
  let metaHeader: { url: string; filename?: string } | undefined
  if (req.template) {
    // The provider that will actually send picks the ref: the store's own sender's, else the tenant's policy.
    const waProvider: MessagingProvider = req.channel !== 'whatsapp' ? 'twilio'
      : (await outboundSender(ctx, 'whatsapp', req.audience ?? 'customer').catch(() => null))?.provider ?? await messagingProvider(ctx.tenantId, 'whatsapp')
    // A Meta number resolves the body like Twilio (catalog / tenant copy); its ref comes from the store's wa_meta_templates.
    const t = await resolveTemplate(ctx.tenantId, req.channel, req.template, ctx.space, waProvider === 'meta' ? 'twilio' : waProvider)
    if (!t) throw new SendError(404, 'template_not_found', `No ${req.channel} template '${req.template}'`)
    const missing = missingKeys(t.body + ' ' + (t.subject ?? '') + ' ' + (t.preheader ?? ''), vars)
    if (missing.length) throw new SendError(422, 'missing_variables', `Template needs: ${missing.join(', ')}`, { missing })
    subject = subject ?? t.subject
    body = t.body
    preheader = t.preheader
    providerRef = providerRef ?? t.provider_ref ?? undefined
    if (req.channel === 'whatsapp' && waProvider === 'meta') providerRef = await approvedMetaRef(ctx.tenantId, req.template)
    dlt = { templateId: dlt.templateId ?? t.dlt?.dlt_template_id, header: t.dlt?.dlt_header || undefined, messageType: aws.smsMessageType(t.dlt?.dlt_route, t.category) }
    layout = req.layout ?? ((t as any).layout === 'none' ? 'none' : 'store')
    if (req.channel === 'whatsapp') {
      // Slots follow the approved body: its own {{n}}, then {{brand_name}}, then header and button.
      const blocks = (t as any).blocks
      const plan = planSlots(t.body, blocks)
      waHeader = blocks?.types?.['twilio/media']?.media?.[0]
      const action = await actionVars(ctx, blocks, plan, vars, req, waProvider === 'meta')
      if (waProvider === 'meta' && parseMetaTemplateRef(providerRef!).header) {
        if (!req.media_url) throw new SendError(422, 'missing_variables', 'This template has a document or image header — pass media_url (and media_filename for a document)', { missing: ['media_url'] })
        metaHeader = { url: req.media_url, filename: req.media_filename }
      }
      mediaHosted = action.mediaHosted
      waVars = {}
      for (const v of plan.bodySlots) if (vars[v] != null) waVars[v] = String(vars[v])
      if (plan.brandSlot) waVars[plan.brandSlot] = String(vars.brand_name ?? '')
      for (const [k, v] of Object.entries(action.vars)) waVars[k] = String(v ?? '')
    }
  }
  const html = req.channel === 'email'
  return { subject: subject ? render(subject, vars) : null, preheader: preheader ? render(preheader, vars) : null, body: render(body, vars, html), providerRef, dlt, vars, waVars, waHeader, metaHeader, layout, mediaHosted }
}

// The store's Site Controls switches (feature_sms_enabled / feature_whatsapp_enabled) have the last word on
// its own SMS and WhatsApp, whichever service sent them. API customers (space 'api') answer to their API
// settings instead; a workspace without its own store DB has no switches. An unset switch is on.
const switchCache = new Map<string, { at: number; off: Set<string> }>()
async function channelsOff(tenantId: string): Promise<Set<string>> {
  const hit = switchCache.get(tenantId)
  if (hit && Date.now() - hit.at < 30_000) return hit.off
  const found = await poolsForTenant(tenantId).catch(() => null)
  const store = found?.pools?.tenant
  const own = !!store && (tenantId === tpl.PLATFORM_TENANT_ID || found!.pool !== db)
  const rows = own
    ? await Promise.resolve()
        .then(() => store!.query<{ key: string; value: string | null }>(`SELECT key, value FROM site_settings WHERE key IN ('feature_sms_enabled','feature_whatsapp_enabled')`))
        .then(r => r.rows)
        .catch(() => [])
    : []
  const off = new Set(rows.filter(r => r.value && r.value.toLowerCase() !== 'true').map(r => (r.key === 'feature_sms_enabled' ? 'sms' : 'whatsapp')))
  switchCache.set(tenantId, { at: Date.now(), off })
  return off
}

// The SMS & WhatsApp add-on (docs/plans/UPI_AND_MESSAGING_ADDON.md §2.3): a tenant's channel stays locked until
// its add-on tier covers the channel ('addon') and the platform has assigned it a sender row ('number'). One
// control-plane query, cached 30 s. Every tenant, Jeffi Stores included, is read from its own row; a tenant with
// no row, or a lookup that fails, is locked. A tier with no end date doesn't lapse. API customers ('api') answer
// to their API settings instead.
export type ChannelLock = 'addon' | 'number'
type Locks = Partial<Record<'sms' | 'whatsapp', ChannelLock>>
const lockCache = new Map<string, { at: number; locks: Locks }>()
export async function channelLocks(tenantId: string): Promise<Locks> {
  const hit = lockCache.get(tenantId)
  if (hit && Date.now() - hit.at < 30_000) return hit.locks
  const locks: Locks = {}
  try {
    const row = (await db.query<{ messaging_addon: string | null; messaging_addon_until: string | Date | null; senders: string[] | null; meta_wa: boolean; central: boolean }>(
      `SELECT t.messaging_addon, t.messaging_addon_until, t.kind = 'flagship' AS central, array_remove(array_agg(s.channel), NULL) AS senders,
              COALESCE(bool_or(s.channel = 'whatsapp' AND s.provider = 'meta'), false) AS meta_wa
         FROM tenants t
         LEFT JOIN tenant_messaging_senders s ON s.tenant_id = t.id AND s.status = 'active'
        WHERE t.id = $1::uuid
        GROUP BY t.id, t.messaging_addon, t.messaging_addon_until, t.kind`,
      [tenantId])).rows[0]
    if (!row) {
      locks.sms = 'addon'
      locks.whatsapp = 'addon'
    } else {
      const tier = row.messaging_addon ?? 'none'
      const active = tier !== 'none' && (!row.messaging_addon_until || new Date(row.messaging_addon_until).getTime() > Date.now())
      const senders = new Set(row.senders ?? [])
      for (const ch of ['sms', 'whatsapp'] as const) {
        // A store on its own Meta number pays Meta directly: no add-on needed for WhatsApp.
        if (ch === 'whatsapp' && row.meta_wa) continue
        if (!active || (tier !== 'both' && tier !== ch)) locks[ch] = 'addon'
        // The central accounts' owner (Jeffi Stores) falls back to the platform's providers.
        else if (!senders.has(ch) && !row.central) locks[ch] = 'number'
      }
    }
  } catch (e) {
    console.error(`channel locks unreadable for ${tenantId}, locking both channels:`, e)
    return { sms: 'addon', whatsapp: 'addon' }
  }
  lockCache.set(tenantId, { at: Date.now(), locks })
  return locks
}

export async function assertChannelOn(tenantId: string, channel: string, space: tpl.Space = 'store') {
  if (channel === 'email' || space === 'api') return
  const label = channel === 'sms' ? 'SMS' : 'WhatsApp'
  const lock = (await channelLocks(tenantId))[channel as 'sms' | 'whatsapp']
  if (lock) throw new SendError(409, 'channel_locked', `${label} is not enabled for this store — ${lock === 'addon' ? 'add the SMS & WhatsApp add-on in the ecom portal' : 'waiting for your number to be assigned'}`)
  if ((await channelsOff(tenantId)).has(channel)) throw new SendError(409, 'channel_disabled', `${label} is turned off in Site Controls`)
}

// The tenant's own number for the audience, else its customer number. A platform send for a store (its staff's
// verification code) tries that store's numbers first; a store row that can't be read falls through to the
// platform's, so staff still get their code. A workspace sending through the API (ecom dashboard Play, Bulk
// messages, /v1) with no number of its own goes out from the ecom portal's number, not from the flagship store's
// shopper number in the env.
async function outboundSender(ctx: Ctx, channel: 'sms' | 'whatsapp', audience: SenderAudience) {
  if (ctx.senderTenant && ctx.senderTenant !== ctx.tenantId) {
    const store = await tenantSender(ctx.senderTenant, channel, audience).catch(e => {
      console.warn(`store ${ctx.senderTenant} ${channel} sender unavailable, sending from the platform's: ${e?.message ?? e}`)
      return null
    })
    if (store) return store
  }
  const own = await tenantSender(ctx.tenantId, channel, audience)
  if (own || ctx.space !== 'api' || ctx.tenantId === tpl.PLATFORM_TENANT_ID) return own
  return tenantSender(tpl.PLATFORM_TENANT_ID, channel, 'ecom')
}

export async function sendMessage(ctx: Ctx, req: SendMessageRequest): Promise<MessageRow> {
  await assertChannelOn(ctx.tenantId, req.channel, ctx.space)
  await ensurePricing()
  const { subject, preheader, body, providerRef, dlt, vars, waVars, waHeader, metaHeader, layout, mediaHosted } = await compose(ctx, req)
  if (req.channel === 'email' && !subject) throw new SendError(422, 'subject_required', 'Email needs a subject')
  // A sender row (number + credentials) when one applies; the platform env otherwise.
  const sender = req.channel === 'email'
    ? null
    : await outboundSender(ctx, req.channel, req.audience ?? 'customer').catch(e => { throw e instanceof SenderError ? new SendError(500, 'sender_unavailable', e.message) : e })

  const id = randomUUID()
  // Who pays: the tenant, except a platform send from a store's numbers (its staff's sign-in code), which that store
  // pays and is never refused on balance. Recorded on the row so refunds and true-ups reach the same wallet.
  const staffCode = !!ctx.senderTenant && ctx.senderTenant !== ctx.tenantId
  const payer = staffCode ? ctx.senderTenant! : ctx.tenantId
  // Priced by provider and channel from the pricing sheet: the store's own sender's provider, else the policy's.
  const priceProvider = req.channel === 'email' ? 'ses' : sender?.provider ?? (await messagingProvider(ctx.tenantId, req.channel).catch((): MessagingProvider => 'twilio'))
  const priceInr = messagePriceInr(req.channel, ctx.internal, priceProvider)
  const from =
    req.from ?? (req.channel === 'email' ? `${ctx.tenantSlug ?? 'noreply'}@${PLATFORM_DOMAIN}` : sender?.sender ?? null)

  await db.query(
    `INSERT INTO messages (id, tenant_id, api_key_id, batch_id, channel, to_address, from_address, template_slug, subject, body, price_inr, reference, metadata)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [id, ctx.tenantId, ctx.apiKeyId ?? null, ctx.batchId ?? null, req.channel, req.to, from, req.template ?? null, subject, body, priceInr, req.reference ?? null, { ...(req.metadata ?? {}), internal: !!ctx.internal, pricing_provider: priceProvider, ...(staffCode ? { billed_to: payer } : {}) }]
  )

  // Wallet gate — debit before the provider call; idempotent on the message id.
  const debit = await wallet.debit({ tenantId: payer, amountInr: priceInr, category: req.channel, externalRef: `pub:${id}`, note: `${req.channel} → ${req.to}`, force: staffCode })
  if (!debit.ok) {
    await db.query(`UPDATE messages SET status='skipped', error=$2, updated_at=now() WHERE id=$1`, [id, 'insufficient_balance'])
    throw new SendError(402, 'insufficient_balance', `Wallet balance ₹${debit.balance.toFixed(2)} is below the ₹${priceInr.toFixed(2)} needed. Top up ₹${debit.needed.toFixed(2)}.`)
  }
  if (mediaHosted) {
    const mediaInr = mediaPriceInr(ctx.internal)
    const m = await wallet.debit({ tenantId: payer, amountInr: mediaInr, category: 'media', externalRef: `media:${id}`, note: `media re-hosted for ${req.to}` })
    if (!m.ok) {
      await wallet.trueUp({ tenantId: payer, amountInr: 0, externalRef: `pub:${id}`, note: 'refund: media not covered' })
      await db.query(`UPDATE messages SET status='skipped', error=$2, updated_at=now() WHERE id=$1`, [id, 'insufficient_balance'])
      throw new SendError(402, 'insufficient_balance', `Wallet balance ₹${m.balance.toFixed(2)} is below the ₹${mediaInr.toFixed(2)} needed for the image. Top up ₹${m.needed.toFixed(2)}.`)
    }
  }

  try {
    let provider = 'twilio'
    let ref: string
    if (req.channel === 'email') {
      provider = 'ses'
      // layout 'none': the template's HTML exactly as written, no store header/footer.
      const html = layout === 'none' ? body : wrapEmail(body, { brand: req.brand, kicker: req.kicker, footerContact: req.footer_contact, accent: req.accent, replyHint: !!req.reply_to, preheader })
      ref = await sendEmail({ to: req.to, from: from!, subject: subject!, html, replyTo: req.reply_to, inReplyTo: req.in_reply_to, bulk: !!ctx.batchId || ['campaign', 'automation'].includes(String(req.metadata?.kind)) })
    } else if (req.channel === 'sms') {
      // The store's own sender names its provider; else the tenant's provider policy decides, and a tenant on
      // AWS never falls back to Twilio.
      provider = sender?.provider ?? await messagingProvider(ctx.tenantId, 'sms')
      ref = provider === 'aws' ? await aws.sendSms({ to: req.to, body, messageId: id, tenantId: ctx.tenantId, dltTemplateId: dlt.templateId, dltHeader: dlt.header, messageType: dlt.messageType, templateSlug: req.template }, sender ?? undefined) : await sendSms({ to: req.to, body, messageId: id }, sender ?? undefined)
    } else {
      // A raw content SID (no template) gets the caller's numbered variables as given.
      const variables = waVars ?? Object.fromEntries(Object.entries(vars).filter(([k]) => /^\d+$/.test(k)).map(([k, v]) => [k, String(v ?? '')]))
      provider = sender?.provider ?? await messagingProvider(ctx.tenantId, 'whatsapp')
      ref = provider === 'meta'
        ? await meta.sendWhatsApp({ to: req.to, body, contentSid: providerRef, variables, messageId: id, header: metaHeader }, sender ?? undefined)
        : provider === 'aws'
        ? await aws.sendWhatsApp({ to: req.to, body, contentSid: providerRef, variables, messageId: id, headerUrl: waHeader }, sender ?? undefined)
        : await sendWhatsApp({ to: req.to, body, contentSid: providerRef, variables, messageId: id }, sender ?? undefined)
    }
    // metadata.sender.own marks a send from the store's own account (its token signs the status callback); `tenant`
    // names the row's owner when it is another tenant's (the platform's ecom number, a store's for its staff code).
    const senderMeta = sender && { own: true, provider: sender.provider, audience: sender.audience, ...(sender.tenantId !== ctx.tenantId ? { tenant: sender.tenantId } : {}) }
    await db.query(
      `UPDATE messages SET status='sent', provider=$2, provider_ref=$3, charged_inr=$4, metadata=COALESCE(metadata,'{}'::jsonb) || $5::jsonb, updated_at=now() WHERE id=$1`,
      [id, provider, ref, debit.charged ? priceInr : 0, JSON.stringify(senderMeta ? { sender: senderMeta } : {})]
    )
    await db.query(`INSERT INTO message_events (message_id, event) VALUES ($1,'sent')`, [id])
  } catch (e: any) {
    if (e instanceof aws.PromoHeaderMissingError) {
      // Nothing was sent: full refund, skipped and logged (template slug only, no number).
      await wallet.trueUp({ tenantId: payer, amountInr: 0, externalRef: `pub:${id}`, note: 'refund: promotional SMS has no promotional DLT header' })
      if (mediaHosted) await wallet.trueUp({ tenantId: payer, amountInr: 0, externalRef: `media:${id}`, note: 'refund: media for a skipped send' })
      await db.query(`UPDATE messages SET status='skipped', error=$2, charged_inr=0, updated_at=now() WHERE id=$1`, [id, 'promotional_header_missing'])
      await db.query(`INSERT INTO message_events (message_id, event, payload) VALUES ($1,'skipped',$2)`, [id, { reason: 'promotional_header_missing' }])
      console.warn(JSON.stringify({ level: 'warn', msg: 'sms_promotional_header_missing', template_slug: req.template ?? null }))
    } else {
      // Provider failed: refund the price minus the non-refundable processing fee (P2); media is fully refunded.
      const fee = processingFeeInr(req.channel, ctx.internal, priceProvider)
      await wallet.trueUp({ tenantId: payer, amountInr: fee, externalRef: `pub:${id}`, note: `refund: ${req.channel} failed` })
      if (mediaHosted) await wallet.trueUp({ tenantId: payer, amountInr: 0, externalRef: `media:${id}`, note: 'refund: media for a failed send' })
      await db.query(`UPDATE messages SET status='failed', error=$2, charged_inr=$3, updated_at=now() WHERE id=$1`, [id, String(e?.message ?? e).slice(0, 500), debit.charged ? fee : 0])
      await db.query(`INSERT INTO message_events (message_id, event, payload) VALUES ($1,'failed',$2)`, [id, { error: String(e?.message ?? e) }])
      if (fee > 0 && debit.charged) console.log(`processing fee kept: ₹${fee.toFixed(2)} on ${id}`)
    }
  }
  return (await one<MessageRow>(`SELECT * FROM messages WHERE id=$1`, [id]))!
}

export function getMessage(tenantId: string, id: string) {
  return one<MessageRow>(`SELECT * FROM messages WHERE id=$1 AND tenant_id=$2`, [id, tenantId])
}
