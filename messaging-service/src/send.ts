import { randomUUID } from 'node:crypto'
import { planSlots, parseMetaTemplateRef, withBrandToken, type SendMessageRequest, type Channel, type WaSlotPlan } from '@jeffi/api-contracts'
import { mediaPriceInr, messagePriceInr } from '@jeffi/pricing'
import * as wallet from '@jeffi/wallet'
import { db, one } from './db.js'
import { signLink } from '@jeffi/tenancy'
import { DEFAULT_CURRENCY, createFormatters, pickTemplateVariant, resolveRecipientLocale, type Locale, type StoreRegion } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import * as tpl from './templates-v2.js'
import { poolsForTenant } from './pools.js'
import * as gov from './governance.js'
import { currencyPrefix, render, missingKeys, smsAbroad, withStoreCurrency, type Vars } from './render.js'
import { storeRegion, storeSettings } from './store-settings.js'
import { abroadCharge, countriesOf, isServiceMessage } from './abroad.js'
import * as aws from './providers/aws.js'
import { messagingProvider, type MessagingProvider } from './providers/policy.js'
import { tenantSender, SenderError, type SenderAudience } from './providers/senders.js'
import { ensurePricing } from './pricing-sheet.js'
import { hostUrl, MediaError } from './media.js'
import { isTransient } from './queue/classify.js'
import { callProvider, markFailed, markSent, type SendJob } from './queue/deliver.js'
import { claimDispatch, dedupeKeyOf, errorText, finishDispatch, queueRetry, releaseDispatch, retryEligible, RETRY_DELAYS_MS, stampDispatch, type Claim } from './queue/dispatch.js'
import { startRetryWorker, type Track } from './queue/worker.js'
import { CATALOG } from '../seed/catalog.js'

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
  locale: (m.metadata as { locale?: string } | null)?.locale ?? null,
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
// lang: the recipient's language (meta: a Meta number sends, so its own approvals count). Its approved copy goes
// out, else English; `locale` and `fallback` say which happened.
export async function resolveTemplate(tenantId: string, channel: string, slug: string, space: tpl.Space = 'store', waProvider: tpl.WaProvider = 'twilio', lang: { locale?: string; meta?: boolean; utility?: boolean } = {}) {
  const wanted = resolveRecipientLocale({ override: lang.locale })
  const own = wanted === 'en' ? [] : await translatedCopies(tenantId, channel, slug, wanted, space, lang.meta ? 'meta' : waProvider, lang.utility)
  // English is always a candidate: whether it can be sent is decided where it is read, as before.
  const { variant, locale, fallback } = pickTemplateVariant<Candidate>([...own, { slug, locale: 'en', approved: true }], slug, wanted)
  const found = variant?.found ?? (await englishTemplate(tenantId, channel, slug, space, waProvider))
  // A slug with no English copy (an old `_hi` one sent by name) is in its own language.
  return found && { ...found, locale: variant?.found ? locale : resolveRecipientLocale({ override: found.variantLocale }), fallback }
}

type Candidate = { slug: string; locale: Locale; approved: boolean; found?: ResolvedTemplate }
type ResolvedTemplate = Awaited<ReturnType<typeof contentOf>> & { metaSlug?: string }

// The content a send uses; WhatsApp sends the text its live ref was approved with.
async function contentOf(t: tpl.FullTemplate, pools: tpl.Pools, channel: string, waProvider: tpl.WaProvider) {
  const pool = t.family.tenant_id === tpl.PLATFORM_TENANT_ID ? pools.platform : pools.tenant
  const ref = channel === 'whatsapp' ? tpl.refFor(t.variant, waProvider) : null
  const version = t.version!
  const live = ref ? (await tpl.liveVersion(pool, t.variant.id, ref, waProvider)) ?? version : version
  return { subject: live.subject, preheader: live.preheader ?? null, body: live.body, provider_ref: (channel === 'whatsapp' ? ref : t.variant.provider_ref) ?? undefined, dlt: t.variant.dlt ?? undefined, category: t.family.category ?? undefined, blocks: live.blocks as any, layout: live.layout, meta_category: t.variant.meta_category ?? undefined, variantLocale: t.variant.locale }
}

// The first copy of a template in one language that its channel may send: Twilio/AWS approval per variant, a Meta number's
// own wa_meta_templates row, an India DLT id for SMS; email needs none. The old `<slug>_hi` template is the Hindi copy.
async function translatedCopies(tenantId: string, channel: string, slug: string, locale: Locale, space: tpl.Space, provider: tpl.WaProvider | 'meta', utility?: boolean): Promise<Candidate[]> {
  const { pools } = await poolsForTenant(tenantId)
  const waProvider = provider === 'meta' ? 'twilio' : provider
  const settings = space === 'api' && tenantId !== tpl.PLATFORM_TENANT_ID ? await gov.getSettings(tenantId) : null
  for (const key of locale === 'hi' && !slug.endsWith('_hi') ? [slug, `${slug}_hi`] : [slug]) {
    const sources = [() => tpl.findBySlugWithDefaults(pools, tenantId, channel, key, locale, space)]
    if (channel === 'whatsapp' && tenantId !== tpl.PLATFORM_TENANT_ID) sources.push(() => tpl.findBySlug(pools.platform, tpl.PLATFORM_TENANT_ID, channel, key, locale, 'store', true))
    for (const source of sources) {
      const t = await source()
      // A lookup without this language hands back the English variant: not a copy.
      if (!t?.version || t.variant.locale !== locale) continue
      const standard = t.family.tenant_id === tpl.PLATFORM_TENANT_ID
      if (settings && (standard ? !gov.standardAllowed(settings, channel, key) : (t.variant as any).review_status !== 'approved')) continue
      const metaRef = channel === 'whatsapp' && provider === 'meta' ? await metaRefOf(tenantId, key, locale) : undefined
      const approved = channel === 'email' ? true
        : channel === 'sms' ? !!t.variant.dlt?.dlt_template_id
        : provider === 'meta' ? !!metaRef
        : tpl.approvedOn(t.variant, waProvider)
      // A utility-only send skips a translation held as anything else; English goes out instead.
      if (approved && (!utility || isUtility(await categoryOf(tenantId, key, locale, provider === 'meta', t.variant.meta_category))))
        return [{ slug, locale, approved, found: { ...(await contentOf(t, pools, channel, waProvider)), metaSlug: key } }]
    }
  }
  return []
}

async function englishTemplate(tenantId: string, channel: string, slug: string, space: tpl.Space, waProvider: tpl.WaProvider): Promise<ResolvedTemplate | null> {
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
  return t?.version ? contentOf(t, pools, channel, waProvider) : null
}

// WhatsApp templates with a header image `<prefix>{{n}}` and/or a URL button `<host>/{{m}}`: callers may
// pass media_url / button_url instead of the raw path and link code. A media_url outside the approved prefix
// (any host, any image format) is re-hosted on our CDN first, which is charged as media.
const PH = /\{\{\s*(\d+)\s*\}\}/
// Meta's positional {{n}} in a WhatsApp body, filled in one pass; a slot with no value stays as written.
const fillSlots = (s: string, v: Record<string, string>) => s.replace(/\{\{\s*(\d+)\s*\}\}/g, (m, n: string) => v[n] ?? m)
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

// Their words in the recipient's language, over the English ones; a store abroad reads the neutral overlay.
async function languageVars(locale: Locale, region: StoreRegion): Promise<Vars> {
  if (locale === 'en') return {}
  const t = await getTranslator(locale, 'messaging', region)
  const date = createFormatters(locale, { currency: region.currency, timeZone: region.timeZone, country: region.country }).date(new Date(), { day: 'numeric', month: 'long', year: 'numeric' })
  return { date, customer_first_name: t('fallback.name'), customer_name: t('fallback.name') }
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
  const [settings, custom, tenant, region] = await Promise.all([
    q<{ key: string; value: string }>(`SELECT key, value FROM site_settings WHERE key IN ('business_name','business_email','business_phone','business_web')`),
    q<{ key: string; value: string }>(`SELECT key, value FROM template_variables WHERE is_enabled`),
    tenantId === tpl.PLATFORM_TENANT_ID
      ? undefined
      : db.query<{ display_name: string; slug: string }>(`SELECT display_name, slug FROM tenants WHERE id=$1`, [tenantId]).then(r => r.rows[0]).catch(() => undefined),
    storeRegion(tenantId),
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
    // Today in the store's own zone.
    date: createFormatters('en', { currency: region.currency, timeZone: region.timeZone, country: region.country }).date(new Date(), { day: 'numeric', month: 'long', year: 'numeric' }),
    customer_first_name: 'there',
    customer_name: 'there',
    customer_last_name: '',
  }
  sysCache.set(tenantId, { at: Date.now(), vars })
  return vars
}

/** The store's own approved template on its Meta number (wa_meta_templates, submitted by wa-meta.ts), by catalog slug. */
export async function approvedMetaRef(tenantId: string, slug: string, locale = 'en'): Promise<string> {
  const ref = await metaRefOf(tenantId, slug, locale)
  if (!ref) throw new SendError(422, 'template_not_approved', `'${slug}' is not approved on your WhatsApp number yet`)
  return ref
}

async function metaRefOf(tenantId: string, slug: string, locale: string): Promise<string | null> {
  const { pools } = await poolsForTenant(tenantId)
  const row = await pools.tenant
    .query<{ ref: string | null }>(`SELECT ref FROM wa_meta_templates WHERE slug=$1 AND locale=$2 AND status='approved'`, [slug, locale])
    .then(r => r.rows[0])
    .catch(() => undefined)
  return row?.ref ?? null
}

const isUtility = (category?: string | null) => category?.toUpperCase() === 'UTILITY'

// A WhatsApp template's category: what Meta holds for the copy on the store's own number (it may move a utility one to
// marketing), else the library's, else the catalog's.
async function categoryOf(tenantId: string, slug: string, locale: string, meta: boolean, library?: string | null): Promise<string | null> {
  const own = meta
    ? await (await poolsForTenant(tenantId)).pools.tenant
        .query<{ category: string | null }>(`SELECT category FROM wa_meta_templates WHERE slug=$1 AND locale=$2`, [slug, locale])
        .then(r => r.rows[0]?.category)
        .catch(() => undefined)
    : undefined
  return own ?? library ?? CATALOG.find(c => c.channel === 'whatsapp' && c.slug === slug)?.meta_category ?? null
}

const notUtility = (what: string) => new SendError(422, 'not_utility', `${what}; this send allows utility templates only`)
const labelOf = (channel: string) => (channel === 'sms' ? 'SMS' : 'WhatsApp')
const noMarketingAbroad = (channel: string) => new SendError(422, 'marketing_not_allowed', `A store outside India sends order updates, codes and answers by ${labelOf(channel)}, no marketing`)

/** Resolve template + variables into the final subject/body. */
function sendVars(req: SendMessageRequest, defaults: Vars, locale: Locale): Vars {
  const given = { ...(req.variables ?? {}), ...(locale === 'en' ? {} : req.localized_variables) } as Vars
  return {
    ...defaults,
    ...(req.channel === 'email' ? { customer_email: req.to } : {}),
    ...(given.customer_first_name && !given.customer_name ? { customer_name: given.customer_first_name } : {}),
    ...(given.customer_name && !given.customer_first_name ? { customer_first_name: String(given.customer_name).trim().split(/\s+/)[0] } : {}),
    ...given,
  }
}

// As long as what it hides, so a masked text still fits its column.
const dots = (s: string) => '•'.repeat(s.length)
const maskCode = (vars: Vars): Vars =>
  Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, v != null && (/code|otp|pin|pass/i.test(k) || /^\d{4,8}$/.test(String(v))) ? dots(String(v)) : v]))

async function compose(ctx: Ctx, req: SendMessageRequest, region: StoreRegion) {
  const system = await systemVars(ctx.tenantId)
  let vars = sendVars(req, system, 'en')
  // The language it goes out in: a template's picked copy, else what the caller says its own text is in.
  let locale: Locale | undefined = !req.template && req.locale ? resolveRecipientLocale({ override: req.locale }) : undefined
  let fallbackFrom: string | undefined
  let subject = req.subject ?? null
  let body = req.body ?? ''
  let providerRef: string | undefined = req.provider_ref
  let dlt: { templateId?: string; header?: string; messageType: 'TRANSACTIONAL' | 'PROMOTIONAL' } = { templateId: req.dlt_template_id, messageType: 'TRANSACTIONAL' }
  let layout: 'store' | 'none' = req.layout ?? 'store'
  let preheader: string | null = null
  let mediaHosted = false
  let waVars: Record<string, string> | null = null
  let waBodyVars: Record<string, string> | null = null
  let waHeader: string | undefined
  let metaHeader: { url: string; filename?: string } | undefined
  const utilityOnly = req.channel === 'whatsapp' && !!req.requireUtility
  const abroad = !region.isIndia
  // A raw reference could name any template, so its category cannot be checked.
  if (utilityOnly && req.provider_ref) throw notUtility('A raw template reference cannot be checked')
  if (abroad && req.channel === 'whatsapp' && req.provider_ref) throw noMarketingAbroad(req.channel)
  // A message sent as a campaign says so itself, whatever its words or template.
  if (abroad && req.channel !== 'email' && !isServiceMessage('sms', String(req.metadata?.kind ?? ''))) throw noMarketingAbroad(req.channel)
  if (req.template) {
    // The provider that will actually send picks the ref: the store's own sender's, else the tenant's policy.
    const waProvider: MessagingProvider = req.channel !== 'whatsapp' ? 'twilio'
      : (await outboundSender(ctx, 'whatsapp', req.audience ?? 'customer').catch(() => null))?.provider ?? await messagingProvider(ctx.tenantId, 'whatsapp')
    // A Meta number resolves the body like Twilio (catalog / tenant copy); its ref comes from the store's wa_meta_templates.
    const t = await resolveTemplate(ctx.tenantId, req.channel, req.template, ctx.space, waProvider === 'meta' ? 'twilio' : waProvider, { locale: req.locale, meta: waProvider === 'meta', utility: utilityOnly })
    if (!t) throw new SendError(404, 'template_not_found', `No ${req.channel} template '${req.template}'`)
    locale = t.locale
    if (t.fallback) {
      fallbackFrom = resolveRecipientLocale({ override: req.locale })
      console.warn(`[i18n] ${req.channel} ${req.template}: no approved ${fallbackFrom} copy, sending ${t.locale} (tenant ${ctx.tenantId})`)
    }
    if (t.locale !== 'en') vars = sendVars(req, { ...system, ...(await languageVars(t.locale, region)) }, t.locale)
    const missing = missingKeys(t.body + ' ' + (t.subject ?? '') + ' ' + (t.preheader ?? ''), vars)
    if (missing.length) throw new SendError(422, 'missing_variables', `Template needs: ${missing.join(', ')}`, { missing })
    // The shared standard templates write the rupee sign before an amount; a store abroad reads its own currency's.
    subject = subject ?? withStoreCurrency(t.subject, region.currency)
    body = abroad && req.channel === 'sms' ? smsAbroad(t.body, region.currency) : withStoreCurrency(t.body, region.currency)
    preheader = withStoreCurrency(t.preheader, region.currency)
    providerRef = providerRef ?? t.provider_ref ?? undefined
    if (abroad && req.channel === 'sms' && !isServiceMessage('sms', t.category)) throw noMarketingAbroad(req.channel)
    if (utilityOnly || (abroad && req.channel === 'whatsapp')) {
      const category = await categoryOf(ctx.tenantId, t.metaSlug ?? req.template, t.locale, waProvider === 'meta', t.meta_category)
      if (abroad && !isServiceMessage('whatsapp', category)) throw noMarketingAbroad(req.channel)
      // WhatsApp sends the text it approved, so an amount would go out in rupees.
      if (abroad && t.body.includes(currencyPrefix(DEFAULT_CURRENCY))) throw new SendError(422, 'template_in_rupees', `'${req.template}' is approved with amounts in rupees`)
      if (utilityOnly && !isUtility(category)) throw notUtility(category ? `'${req.template}' is a ${category.toLowerCase()} template` : `'${req.template}' is not a known utility template`)
    }
    if (req.channel === 'whatsapp' && waProvider === 'meta') providerRef = await approvedMetaRef(ctx.tenantId, t.metaSlug ?? req.template, t.locale)
    // Twilio / AWS without an approved ref would send the body as free text, which fails outside the 24h window.
    else if (utilityOnly && !providerRef) throw new SendError(422, 'template_not_approved', `'${req.template}' is not approved on your WhatsApp number yet`)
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
      // The stored text is what the customer reads: the body's {{n}} filled with what goes to Meta. An otp/ template stays unfilled (no stored code).
      if (!req.template.startsWith('otp/')) {
        body = withBrandToken(t.body)
        waBodyVars = Object.fromEntries(plan.bodySlots.filter(v => vars[v] != null).map(v => [v, String(vars[v])]))
      }
    }
  }
  const html = req.channel === 'email'
  const rendered = render(body, vars, html)
  // The row of an otp/ message keeps its words, the code masked. A subject of the caller's own may hold it as plain text.
  const hidden = req.template?.startsWith('otp/') ? maskCode(vars) : null
  const kept = hidden && { subject: subject ? render(subject, hidden).replace(/(?<!\d)\d{4,8}(?!\d)/g, dots) : null, body: render(body, hidden, html) }
  return { subject: subject ? render(subject, vars) : null, preheader: preheader ? render(preheader, vars) : null, body: waBodyVars ? fillSlots(rendered, waBodyVars) : rendered, kept, providerRef, dlt, vars, waVars, waHeader, metaHeader, layout, mediaHosted, locale, fallbackFrom }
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
    const row = (await db.query<{ messaging_addon: string | null; messaging_addon_until: string | Date | null; senders: string[] | null; central: boolean }>(
      `SELECT t.messaging_addon, t.messaging_addon_until, t.kind = 'flagship' AS central, array_remove(array_agg(s.channel), NULL) AS senders
         FROM tenants t
         LEFT JOIN tenant_messaging_senders s ON s.tenant_id = t.id AND s.status = 'active' AND s.audience <> 'inbox'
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
        if (!active || (tier !== 'both' && tier !== ch)) locks[ch] = 'addon'
        // The central accounts' owner (Jeffi Stores) falls back to the platform's providers.
        else if (!senders.has(ch) && !row.central) locks[ch] = 'number'
      }
    }
  } catch (e) {
    console.error('channel locks unreadable, locking both channels:', { tenantId }, e)
    return { sms: 'addon', whatsapp: 'addon' }
  }
  lockCache.set(tenantId, { at: Date.now(), locks })
  return locks
}

// The store's Site Controls switches (store-settings.ts) have the last word on its own SMS and WhatsApp, whichever
// service sent them; API customers (space 'api') answer to their API settings instead. The platform's senders are
// Indian, so a store outside India, an API workspace with its own store DB included, needs a number of its own that
// reaches other countries (abroad.ts).
export async function assertChannelOn(tenantId: string, channel: string, space: tpl.Space = 'store', audience?: SenderAudience) {
  if (channel === 'email') return
  const label = labelOf(channel)
  const { off, region } = await storeSettings(tenantId)
  if (!region.isIndia && !countriesOf(await tenantSender(tenantId, channel as 'sms' | 'whatsapp', audience).catch(() => null)).length)
    throw new SendError(409, 'channel_disabled', `This store has no ${label} number that reaches other countries: send email instead`)
  if (space === 'api') return
  // The store's own inbox number pays Meta directly: its chats need no add-on. The app's messages always do.
  const lock = audience === 'inbox' ? undefined : (await channelLocks(tenantId))[channel as 'sms' | 'whatsapp']
  if (lock) throw new SendError(409, 'channel_locked', `${label} is not enabled for this store — ${lock === 'addon' ? 'add the SMS & WhatsApp add-on in the ecom portal' : 'waiting for your number to be assigned'}`)
  if (off.has(channel)) throw new SendError(409, 'channel_disabled', `${label} is turned off in Site Controls`)
}

// The tenant's own number for the audience, else its customer number. A platform send for a store (its staff's
// verification code) tries that store's numbers first; a store row that can't be read falls through to the
// platform's, so staff still get their code. A workspace sending through the API (ecom dashboard Play, Bulk
// messages, /v1) with no number of its own goes out from the API service's number; until one is bound, from the ecom
// portal's (Providers > Numbers flags that crossing), never from the flagship store's shopper number in the env.
async function outboundSender(ctx: Ctx, channel: 'sms' | 'whatsapp', audience: SenderAudience) {
  // A chat on the store's own WhatsApp answers from that number or not at all, never from the platform's.
  if (audience === 'inbox') {
    const inbox = await tenantSender(ctx.tenantId, channel, 'inbox')
    if (!inbox) throw new SendError(409, 'no_inbox_number', 'Link your WhatsApp number in Conversations > WhatsApp first')
    return inbox
  }
  if (ctx.senderTenant && ctx.senderTenant !== ctx.tenantId) {
    const store = await tenantSender(ctx.senderTenant, channel, audience).catch(e => {
      console.warn(`store ${ctx.senderTenant} ${channel} sender unavailable, sending from the platform's: ${e?.message ?? e}`)
      return null
    })
    if (store) return store
  }
  const own = await tenantSender(ctx.tenantId, channel, audience)
  if (own || ctx.space !== 'api' || ctx.tenantId === tpl.PLATFORM_TENANT_ID) return own
  return (await tenantSender(tpl.PLATFORM_TENANT_ID, channel, 'api')) ?? tenantSender(tpl.PLATFORM_TENANT_ID, channel, 'ecom')
}

// A retry checks the switches again and looks the sender up afresh: credentials are never stored with the job.
async function jobSender(job: SendJob) {
  await assertChannelOn(job.tenantId, job.channel, job.space, job.audience)
  return job.channel === 'email' ? null : outboundSender({ tenantId: job.tenantId, space: job.space }, job.channel, job.audience)
}
export const startSendRetryWorker = (track?: Track) => startRetryWorker(jobSender, track)

async function earlierMessage(tenantId: string, messageId: string | null): Promise<MessageRow> {
  const row = messageId ? await getMessage(tenantId, messageId) : undefined
  if (!row) throw new SendError(409, 'duplicate_in_progress', 'A send with this key is already running')
  return row
}

export async function sendMessage(ctx: Ctx, req: SendMessageRequest): Promise<MessageRow> {
  const id = randomUUID()
  const retry = retryEligible(ctx, req)
  // One send per dedupe key, claimed before anything is charged or sent.
  const key = dedupeKeyOf(ctx.batchId, req) ?? (retry ? `msg:${id}` : null)
  const claimed = key ? await claimDispatch(ctx.tenantId, key) : null
  if (claimed?.kind === 'duplicate') return earlierMessage(ctx.tenantId, claimed.messageId)
  const claim = claimed?.kind === 'claimed' ? claimed.claim : null
  try {
    return await chargeAndSend(ctx, req, id, claim, retry)
  } catch (e) {
    if (claim) await releaseDispatch(claim)
    throw e
  }
}

/** Who a mail is from when the caller doesn't say: the store by name, at the noreply- address its order mails use. */
function mailSender(slug: string | null | undefined, brand: unknown): string {
  const name = String(brand ?? '').replace(/["\\\s]+/g, ' ').trim().slice(0, 100) || (slug ? `${slug} Store` : '')
  const address = `${slug && slug !== 'platform' ? `noreply-${slug}` : 'noreply'}@${PLATFORM_DOMAIN}`
  return name ? `"${name}" <${address}>` : address
}

async function chargeAndSend(ctx: Ctx, req: SendMessageRequest, id: string, claim: Claim | null, retry: boolean): Promise<MessageRow> {
  await assertChannelOn(ctx.tenantId, req.channel, ctx.space, req.audience)
  await ensurePricing()
  const region = await storeRegion(ctx.tenantId)
  const { subject, preheader, body, kept, providerRef, dlt, vars, waVars, waHeader, metaHeader, layout, mediaHosted, locale, fallbackFrom } = await compose(ctx, req, region)
  if (req.channel === 'email' && !subject) throw new SendError(422, 'subject_required', 'Email needs a subject')
  // A sender row (number + credentials) when one applies; the platform env otherwise.
  const sender = req.channel === 'email'
    ? null
    : await outboundSender(ctx, req.channel, req.audience ?? 'customer').catch(e => { throw e instanceof SenderError ? new SendError(500, 'sender_unavailable', e.message) : e })

  // Who pays: the tenant, except a platform send from a store's numbers (its staff's sign-in code), which that store
  // pays and is never refused on balance. Recorded on the row so refunds and true-ups reach the same wallet.
  const staffCode = !!ctx.senderTenant && ctx.senderTenant !== ctx.tenantId
  const payer = staffCode ? ctx.senderTenant! : ctx.tenantId
  // Priced by provider and channel from the pricing sheet: the store's own sender's provider, else the policy's.
  const priceProvider = req.channel === 'email' ? 'ses' : sender?.provider ?? (await messagingProvider(ctx.tenantId, req.channel).catch((): MessagingProvider => 'twilio'))
  // A store outside India pays the destination's price.
  const fromAbroad = !region.isIndia && req.channel !== 'email'
  const abroad = fromAbroad ? abroadCharge(sender, req.to, body, region.country) : null
  if (fromAbroad && !abroad) throw new SendError(422, 'country_not_served', `This store's ${labelOf(req.channel)} number does not send to that country`)
  const priceInr = abroad?.priceInr ?? messagePriceInr(req.channel, priceProvider)
  const from =
    req.from ?? (req.channel === 'email' ? mailSender(ctx.tenantSlug, req.brand ?? vars.brand_name) : sender?.sender ?? null)

  await db.query(
    `INSERT INTO messages (id, tenant_id, api_key_id, batch_id, channel, to_address, from_address, template_slug, subject, body, price_inr, reference, metadata)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [id, ctx.tenantId, ctx.apiKeyId ?? null, ctx.batchId ?? null, req.channel, req.to, from, req.template ?? null, kept ? kept.subject : subject, kept ? kept.body : body, priceInr, req.reference ?? null, { ...(req.metadata ?? {}), internal: !!ctx.internal, pricing_provider: priceProvider, ...(abroad ? { country: abroad.country, parts: abroad.parts } : {}), ...(staffCode ? { billed_to: payer } : {}), ...(locale ? { locale } : {}), ...(fallbackFrom ? { locale_fallback_from: fallbackFrom } : {}) }]
  )

  // Wallet gate — debit before the provider call; idempotent on the message id.
  const debit = await wallet.debit({ tenantId: payer, amountInr: priceInr, category: req.channel, externalRef: `pub:${id}`, note: `${req.channel} → ${req.to}`, force: staffCode })
  if (!debit.ok) {
    await db.query(`UPDATE messages SET status='skipped', error=$2, updated_at=now() WHERE id=$1`, [id, 'insufficient_balance'])
    throw new SendError(402, 'insufficient_balance', `Wallet balance ₹${debit.balance.toFixed(2)} is below the ₹${priceInr.toFixed(2)} needed. Top up ₹${debit.needed.toFixed(2)}.`)
  }
  if (mediaHosted) {
    const mediaInr = mediaPriceInr()
    const m = await wallet.debit({ tenantId: payer, amountInr: mediaInr, category: 'media', externalRef: `media:${id}`, note: `media re-hosted for ${req.to}` })
    if (!m.ok) {
      await wallet.trueUp({ tenantId: payer, amountInr: 0, externalRef: `pub:${id}`, note: 'refund: media not covered' })
      await db.query(`UPDATE messages SET status='skipped', error=$2, updated_at=now() WHERE id=$1`, [id, 'insufficient_balance'])
      throw new SendError(402, 'insufficient_balance', `Wallet balance ₹${m.balance.toFixed(2)} is below the ₹${mediaInr.toFixed(2)} needed for the image. Top up ₹${m.needed.toFixed(2)}.`)
    }
  }

  const job: SendJob = {
    id, tenantId: ctx.tenantId, payer, channel: req.channel, to: req.to, from, template: req.template, subject, body, preheader, layout,
    brand: req.brand, kicker: req.kicker, lang: locale ?? null, footerContact: req.footer_contact, footerAddress: req.footer_address, accent: req.accent, replyTo: req.reply_to, inReplyTo: req.in_reply_to,
    bulk: !!ctx.batchId || ['campaign', 'automation'].includes(String(req.metadata?.kind)),
    providerRef, dlt, waHeader, metaHeader, space: ctx.space, audience: req.audience ?? 'customer',
    // A raw content SID (no template) gets the caller's numbered variables as given.
    variables: waVars ?? Object.fromEntries(Object.entries(vars).filter(([k]) => /^\d+$/.test(k)).map(([k, v]) => [k, String(v ?? '')])),
    priceInr, priceProvider, internal: ctx.internal, charged: !!debit.charged, mediaHosted, country: region.country,
  }

  let accepted = false
  let queued = false
  let failure: string | null = null
  try {
    if (claim && !(await stampDispatch(claim, id))) throw new SendError(409, 'duplicate_in_progress', 'Another send holds this key')
    const sent = await callProvider(job, sender)
    accepted = true
    await markSent(job, sender, sent)
  } catch (e: any) {
    failure = errorText(e)
    // The provider certainly didn't take it: leave it queued, charged once, and try again later.
    queued = retry && !!claim && !accepted && isTransient(e) && (await queueRetry(claim, job, failure, RETRY_DELAYS_MS[0]))
    if (queued) {
      await db.query(`UPDATE messages SET error=$2, updated_at=now() WHERE id=$1`, [id, failure])
      await db.query(`INSERT INTO message_events (message_id, event, payload) VALUES ($1,'retry',$2)`, [id, { error: failure }])
      startSendRetryWorker()
    } else await markFailed(job, e)
  }
  // Once accepted the key counts as sent, whatever happened while recording it.
  if (claim && !queued) await finishDispatch(claim, accepted ? 'sent' : 'failed', failure)
  return (await one<MessageRow>(`SELECT * FROM messages WHERE id=$1`, [id]))!
}

export function getMessage(tenantId: string, id: string) {
  return one<MessageRow>(`SELECT * FROM messages WHERE id=$1 AND tenant_id=$2`, [id, tenantId])
}
