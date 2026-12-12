import 'server-only'
import { createHmac, timingSafeEqual } from 'crypto'
import { cloudErrorText, cloudRead } from '@jeffi/api-contracts'
import { resilientFetch } from '@jeffi/resilience'

// Meta WhatsApp Cloud API (Graph) for a store's own number, connected through Embedded Signup (the WhatsApp page,
// lib/messaging/meta-connect.ts). The platform's Meta app (the Tech Provider app, META_APP_ID / META_APP_SECRET:
// findMetaConfig in lib/catalog/meta.ts) owns the webhook; every call for a store uses
// that store's business token from its tenant_messaging_senders row. Nothing here reads a tenant: callers pass the
// token and ids.

export const META_WA_GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v27.0'
const GRAPH = `https://graph.facebook.com/${META_WA_GRAPH_VERSION}`
const TIMEOUT_MS = 20_000
const MAX_MEDIA_BYTES = 100 * 1024 * 1024

export interface MetaWhatsAppEnv {
  appId: string
  appSecret: string
  /** Embedded Signup configuration id (Facebook Login for Business). */
  configId: string
  /** The GET verify handshake token configured on the app's WhatsApp webhook. */
  verifyToken: string
  graphVersion: string
  /** Everything the connect button and the webhook need is set. */
  configured: boolean
  missing: string[]
}

/** The platform Meta app's settings for WhatsApp; `missing` names what is still to set. The app id and secret are the
 *  app the rest of the platform uses (env keys, only with a valid app id), never a raw META_APP_ID. */
export async function metaWhatsAppEnv(): Promise<MetaWhatsAppEnv> {
  const { findMetaConfig } = await import('@/lib/catalog/meta')
  const app = await findMetaConfig(null, 'platform').catch(() => null)
  const appId = app?.appId ?? ''
  const appSecret = app?.appSecret ?? ''
  const configId = (process.env.META_ES_CONFIG_ID || '').trim()
  const verifyToken = (process.env.META_WEBHOOK_VERIFY_TOKEN || '').trim()
  const missing = [
    !appId && 'META_APP_ID',
    !appSecret && 'META_APP_SECRET',
    !configId && 'META_ES_CONFIG_ID',
    !verifyToken && 'META_WEBHOOK_VERIFY_TOKEN',
  ].filter(Boolean) as string[]
  return { appId, appSecret, configId, verifyToken, graphVersion: META_WA_GRAPH_VERSION, configured: missing.length === 0, missing }
}

export class MetaGraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: number,
    readonly subcode?: number,
    readonly traceId?: string
  ) {
    super(message)
  }
}

type Json = Record<string, any>

async function graph<T = Json>(path: string, init: { method?: string; token?: string; body?: unknown; query?: Record<string, string>; form?: FormData } = {}): Promise<T> {
  const url = new URL(path.startsWith('http') ? path : `${GRAPH}/${path.replace(/^\//, '')}`)
  for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v)
  const headers: Record<string, string> = {}
  if (init.token) headers.authorization = `Bearer ${init.token}`
  let body: BodyInit | undefined
  if (init.form) body = init.form
  else if (init.body !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(init.body)
  }
  // Sends have their own breaker. A one-time OAuth code is never sent twice.
  const target = /\/(messages|media)$/.test(url.pathname) ? 'meta-graph' : 'meta-graph:manage'
  const res = await resilientFetch(target, url, { method: init.method ?? (body ? 'POST' : 'GET'), headers, body, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) }, { timeoutMs: 0, ...(path.startsWith('oauth/') ? { idempotent: false } : {}) })
  const data: Json = await res.json().catch(() => ({}))
  if (!res.ok || data?.error) {
    const e = data?.error ?? {}
    throw new MetaGraphError(cloudErrorText(e, `Meta returned HTTP ${res.status}`), res.status, e.code, e.error_subcode, e.fbtrace_id)
  }
  return data as T
}

// ── Embedded Signup ──

/** Meta's "redirect_uri is not identical to the one used in the OAuth dialog" refusal of a code exchange. */
export const REDIRECT_MISMATCH = 36008

/** The code from FB.login (Embedded Signup) → the business integration token for the customer's WABA.
 *  Meta ties a JS-SDK code to the redirect_uri of its popup, which the server never sees: no redirect_uri first (Meta's
 *  documented call), then each of `redirects` in turn, moving on only after a redirect mismatch. */
export async function exchangeSignupCode(code: string, redirects: string[] = []): Promise<string> {
  const env = await metaWhatsAppEnv()
  if (!env.appId || !env.appSecret) throw new MetaGraphError('WhatsApp connect is not configured yet (no platform Meta app)', 503)
  const forms: Array<string | null> = [null, ...new Set(redirects)]
  let last: unknown
  for (const [n, redirect] of forms.entries()) {
    try {
      const r = await graph<{ access_token?: string }>('oauth/access_token', {
        query: { client_id: env.appId, client_secret: env.appSecret, code, ...(redirect === null ? {} : { redirect_uri: redirect }) },
      })
      if (!r.access_token) throw new MetaGraphError('Meta returned no access token', 502)
      if (n > 0) console.info('[meta-graph] signup code accepted with redirect form', n)
      return r.access_token
    } catch (e) {
      last = e
      if (!(e instanceof MetaGraphError && e.subcode === REDIRECT_MISMATCH)) throw e
      console.warn('[meta-graph] signup code refused (redirect mismatch) with form', n, 'trace', e.traceId ?? '-')
    }
  }
  throw last
}

/** debug_token: the WABA ids the token was granted (to check the ids the popup reported) and when it expires
 *  (seconds since epoch; 0 = never, null = Meta didn't say). */
export async function debugToken(token: string): Promise<{ wabaIds: string[]; expiresAt: number | null }> {
  const env = await metaWhatsAppEnv()
  const r = await graph<{ data?: { expires_at?: number; granular_scopes?: Array<{ scope: string; target_ids?: string[] }> } }>('debug_token', {
    query: { input_token: token, access_token: `${env.appId}|${env.appSecret}` },
  })
  const ids = new Set<string>()
  for (const s of r.data?.granular_scopes ?? []) {
    if (s.scope === 'whatsapp_business_management' || s.scope === 'whatsapp_business_messaging') for (const id of s.target_ids ?? []) ids.add(String(id))
  }
  const exp = r.data?.expires_at
  return { wabaIds: [...ids], expiresAt: typeof exp === 'number' ? exp : null }
}

/** The WABA ids a token was granted (debug_token granular scopes). */
export async function grantedWabaIds(token: string): Promise<string[]> {
  return (await debugToken(token)).wabaIds
}

/** The platform's own WhatsApp webhook, set on each WABA (override_callback_uri): the callback on the Meta app itself can
 *  belong to another integration. Null without a verify token, or locally where Meta can't reach us. */
export async function waWebhookOverride(): Promise<{ override_callback_uri: string; verify_token: string } | null> {
  const root = (process.env.PLATFORM_ROOT_DOMAIN || 'jeffistores.in').trim()
  const { verifyToken } = await metaWhatsAppEnv()
  if (!verifyToken || /(^|\.)localhost(:\d+)?$|^127\./.test(root)) return null
  return { override_callback_uri: `https://${root}/api/webhooks/meta-whatsapp`, verify_token: verifyToken }
}

/** Our app receives the WABA's webhooks (messages, statuses, echoes, template updates) at the platform's endpoint.
 *  If Meta refuses the override (its verify call failed), linking still succeeds on the app's callback. */
export async function subscribeApp(wabaId: string, token: string): Promise<void> {
  const override = await waWebhookOverride().catch(() => null)
  if (override) {
    try {
      await graph(`${wabaId}/subscribed_apps`, { method: 'POST', token, body: override })
      return
    } catch (e) {
      console.error('[meta-whatsapp] webhook override refused, using the app callback:', e instanceof Error ? e.message : e)
    }
  }
  await graph(`${wabaId}/subscribed_apps`, { method: 'POST', token, body: {} })
}

export async function unsubscribeApp(wabaId: string, token: string): Promise<void> {
  await graph(`${wabaId}/subscribed_apps`, { method: 'DELETE', token })
}

export interface MetaPhoneNumber {
  id: string
  display_phone_number: string
  verified_name?: string
  quality_rating?: string
  code_verification_status?: string
  name_status?: string
  platform_type?: string
  status?: string
  is_on_biz_app?: boolean
}

export async function getPhoneNumber(phoneNumberId: string, token: string): Promise<MetaPhoneNumber> {
  return graph<MetaPhoneNumber>(phoneNumberId, {
    token,
    query: { fields: 'id,display_phone_number,verified_name,quality_rating,code_verification_status,name_status,platform_type,status,is_on_biz_app' },
  })
}

/** A WABA's phone numbers: what a sign-up that skipped Meta's number step (Continue with previous settings) still shared. */
export async function listPhoneNumbers(wabaId: string, token: string): Promise<MetaPhoneNumber[]> {
  const r = await graph<{ data?: MetaPhoneNumber[] }>(`${wabaId}/phone_numbers`, { token, query: { fields: 'id,display_phone_number,verified_name,status,is_on_biz_app', limit: '25' } })
  return r.data ?? []
}

export interface MetaBusinessProfile {
  about?: string
  profile_picture_url?: string
  description?: string
  vertical?: string
  websites?: string[]
}

/** The number's public WhatsApp business profile (photo, about...). */
export async function getBusinessProfile(phoneNumberId: string, token: string): Promise<MetaBusinessProfile> {
  const r = await graph<{ data?: MetaBusinessProfile[] }>(`${phoneNumberId}/whatsapp_business_profile`, {
    token,
    query: { fields: 'about,profile_picture_url,description,vertical,websites' },
  })
  return r.data?.[0] ?? {}
}

export interface MetaFullProfile extends MetaBusinessProfile {
  address?: string
  email?: string
}

/** Every editable field of the public business profile. */
export async function getFullBusinessProfile(phoneNumberId: string, token: string): Promise<MetaFullProfile> {
  const r = await graph<{ data?: MetaFullProfile[] }>(`${phoneNumberId}/whatsapp_business_profile`, {
    token,
    query: { fields: 'about,address,description,email,profile_picture_url,websites,vertical' },
  })
  return r.data?.[0] ?? {}
}

/** Meta's `vertical` enum (business profiles reference). */
export const PROFILE_VERTICALS = [
  'ALCOHOL', 'APPAREL', 'AUTO', 'BEAUTY', 'EDU', 'ENTERTAIN', 'EVENT_PLAN', 'FINANCE', 'GOVT', 'GROCERY', 'HEALTH', 'HOTEL', 'NONPROFIT',
  'ONLINE_GAMBLING', 'OTC_DRUGS', 'OTHER', 'PHYSICAL_GAMBLING', 'PROF_SERVICES', 'RESTAURANT', 'RETAIL', 'TRAVEL',
] as const

export interface BusinessProfileUpdate {
  about?: string
  address?: string
  description?: string
  email?: string
  vertical?: string
  websites?: string[]
  profile_picture_handle?: string
}

export async function updateBusinessProfile(phoneNumberId: string, token: string, update: BusinessProfileUpdate): Promise<void> {
  await graph(`${phoneNumberId}/whatsapp_business_profile`, { method: 'POST', token, body: { messaging_product: 'whatsapp', ...update } })
}

export interface MetaDisplayName {
  verified_name?: string
  name_status?: string
  new_display_name?: string
  new_name_status?: string
}

export async function getDisplayName(phoneNumberId: string, token: string): Promise<MetaDisplayName> {
  return graph<MetaDisplayName>(phoneNumberId, { token, query: { fields: 'verified_name,name_status,new_display_name,new_name_status' } })
}

/** Submits a new display name for review (10 changes per 30 days). Once approved the number must be registered again. */
export async function requestDisplayName(phoneNumberId: string, token: string, name: string): Promise<void> {
  await graph(phoneNumberId, { method: 'POST', token, query: { new_display_name: name } })
}

// ── catalog (the store's own WABA) ──

export interface MetaWabaCatalog {
  id: string
  name?: string
}

export async function listWabaCatalogs(wabaId: string, token: string): Promise<MetaWabaCatalog[]> {
  const r = await graph<{ data?: MetaWabaCatalog[] }>(`${wabaId}/product_catalogs`, { token, query: { fields: 'id,name', limit: '25' } })
  return r.data ?? []
}

export async function connectWabaCatalog(wabaId: string, token: string, catalogId: string): Promise<void> {
  await graph(`${wabaId}/product_catalogs`, { method: 'POST', token, body: { catalog_id: catalogId } })
}

export async function disconnectWabaCatalog(wabaId: string, token: string, catalogId: string): Promise<void> {
  await graph(`${wabaId}/product_catalogs`, { method: 'DELETE', token, query: { catalog_id: catalogId } })
}

export interface MetaCommerceSettings {
  is_cart_enabled?: boolean
  is_catalog_visible?: boolean
}

export async function getCommerceSettings(phoneNumberId: string, token: string): Promise<MetaCommerceSettings> {
  const r = await graph<{ data?: MetaCommerceSettings[] }>(`${phoneNumberId}/whatsapp_commerce_settings`, { token })
  return r.data?.[0] ?? {}
}

export async function setCommerceSettings(phoneNumberId: string, token: string, s: MetaCommerceSettings): Promise<void> {
  const query: Record<string, string> = {}
  if (s.is_cart_enabled !== undefined) query.is_cart_enabled = String(s.is_cart_enabled)
  if (s.is_catalog_visible !== undefined) query.is_catalog_visible = String(s.is_catalog_visible)
  await graph(`${phoneNumberId}/whatsapp_commerce_settings`, { method: 'POST', token, query })
}

/** A number that is not on the WhatsApp Business app is registered for Cloud API with a 6-digit two-step PIN. */
export async function registerNumber(phoneNumberId: string, token: string, pin: string): Promise<void> {
  await graph(`${phoneNumberId}/register`, { method: 'POST', token, body: { messaging_product: 'whatsapp', pin } })
}

export async function deregisterNumber(phoneNumberId: string, token: string): Promise<void> {
  await graph(`${phoneNumberId}/deregister`, { method: 'POST', token, body: {} })
}

/** Coexistence: ask Meta to send the WhatsApp Business app's contacts (smb_app_state_sync) or its chat history
 *  (history) to the webhook. Allowed once each, within 24 h of onboarding. Returns Meta's request id. */
export async function startAppSync(phoneNumberId: string, token: string, syncType: 'smb_app_state_sync' | 'history'): Promise<string | null> {
  const r = await graph<{ request_id?: string }>(`${phoneNumberId}/smb_app_data`, { method: 'POST', token, body: { messaging_product: 'whatsapp', sync_type: syncType } })
  return r.request_id ?? null
}

// ── messages ──

/** Any Cloud API message body (wa-cloud.ts builders); returns the wamid. */
export async function sendCloudMessage(phoneNumberId: string, token: string, message: object): Promise<string> {
  const r = await graph<{ messages?: Array<{ id: string }> }>(`${phoneNumberId}/messages`, { method: 'POST', token, body: message })
  const id = r.messages?.[0]?.id
  if (!id) throw new MetaGraphError('Meta returned no message id', 502)
  return id
}

/** `typing` also shows "typing…" to the customer until the reply or ~25 s. */
export async function markMessageRead(phoneNumberId: string, token: string, messageId: string, opts: { typing?: boolean } = {}): Promise<void> {
  await graph(`${phoneNumberId}/messages`, { method: 'POST', token, body: cloudRead(messageId, opts) })
}

/** Block (or unblock) WhatsApp users on the number: they can't message it and we can't message them. */
export async function blockUsers(phoneNumberId: string, token: string, phones: string[], block: boolean): Promise<void> {
  await graph(`${phoneNumberId}/block_users`, { method: block ? 'POST' : 'DELETE', token, body: { messaging_product: 'whatsapp', block_users: phones.map(p => ({ user: p.replace(/^\+/, '') })) } })
}

/** Uploads bytes for a send; returns the media id (valid 30 days). */
export async function uploadMedia(phoneNumberId: string, token: string, bytes: Buffer, mime: string, filename = 'file'): Promise<string> {
  const form = new FormData()
  form.set('messaging_product', 'whatsapp')
  form.set('type', mime)
  form.set('file', new Blob([new Uint8Array(bytes)], { type: mime }), filename)
  const r = await graph<{ id?: string }>(`${phoneNumberId}/media`, { method: 'POST', token, form })
  if (!r.id) throw new MetaGraphError('Meta returned no media id', 502)
  return r.id
}

/** An inbound media item's bytes: the id resolves to a short-lived URL that needs the same token. */
export async function downloadMedia(mediaId: string, token: string): Promise<{ bytes: Buffer; mime: string; size: number }> {
  const meta = await graph<{ url?: string; mime_type?: string; file_size?: number }>(mediaId, { token })
  if (!meta.url) throw new MetaGraphError('Meta returned no media url', 502)
  if ((meta.file_size ?? 0) > MAX_MEDIA_BYTES) throw new MetaGraphError('media too large', 413)
  const res = await resilientFetch('media-fetch', meta.url, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(60_000) }, { timeoutMs: 0 })
  if (!res.ok) throw new MetaGraphError(`Downloading media returned HTTP ${res.status}`, res.status)
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes.length > MAX_MEDIA_BYTES) throw new MetaGraphError('media too large', 413)
  return { bytes, mime: meta.mime_type || res.headers.get('content-type') || 'application/octet-stream', size: bytes.length }
}

// ── templates (the store's own WABA) ──

export interface MetaTemplate {
  id: string
  name: string
  language: string
  status: string
  category?: string
  rejected_reason?: string
}

export async function createTemplate(wabaId: string, token: string, definition: object): Promise<{ id: string; status: string; category?: string }> {
  return graph(`${wabaId}/message_templates`, { method: 'POST', token, body: definition })
}

export async function listTemplates(wabaId: string, token: string): Promise<MetaTemplate[]> {
  const out: MetaTemplate[] = []
  let next: string | null = `${wabaId}/message_templates`
  let query: Record<string, string> | undefined = { fields: 'id,name,language,status,category,rejected_reason', limit: '200' }
  for (let page = 0; next && page < 20; page++) {
    const r: { data?: MetaTemplate[]; paging?: { next?: string } } = await graph(next, { token, query })
    out.push(...(r.data ?? []))
    next = r.paging?.next ?? null
    query = undefined
  }
  return out
}

/** Resumable Upload API: a header sample (e.g. a PDF) for template review → the header_handle Meta wants. */
export async function uploadTemplateSample(token: string, bytes: Buffer, mime: string, filename: string): Promise<string> {
  const { appId } = await metaWhatsAppEnv()
  if (!appId) throw new MetaGraphError('No platform Meta app is set', 503)
  const session = await graph<{ id?: string }>(`${appId}/uploads`, {
    method: 'POST',
    query: { file_name: filename, file_length: String(bytes.length), file_type: mime, access_token: token },
  })
  if (!session.id) throw new MetaGraphError('Meta returned no upload session', 502)
  const res = await resilientFetch('meta-graph:manage', `${GRAPH}/${session.id}`, {
    method: 'POST',
    headers: { authorization: `OAuth ${token}`, file_offset: '0' },
    body: new Uint8Array(bytes),
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const data: Json = await res.json().catch(() => ({}))
  if (!res.ok || !data.h) throw new MetaGraphError(data?.error?.message || 'Meta upload failed', res.status)
  return String(data.h)
}

// ── webhook ──

/** X-Hub-Signature-256: sha256=<hex HMAC of the raw body with the app secret>. */
export function verifyMetaSignature(rawBody: string | Buffer, header: string | null | undefined, appSecret: string): boolean {
  if (!appSecret || !header?.startsWith('sha256=')) return false
  const expected = createHmac('sha256', appSecret).update(rawBody).digest()
  const given = Buffer.from(header.slice(7), 'hex')
  return given.length === expected.length && timingSafeEqual(given, expected)
}
