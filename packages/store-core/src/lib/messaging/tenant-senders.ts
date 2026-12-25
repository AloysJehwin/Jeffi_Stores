import { randomUUID } from 'crypto'
import { controlPlanePool } from '@/lib/tenant-registry'
import { decryptToken, encryptToken } from '@/lib/crypto/token-cipher'
import { IN_DLT_REGION, indiaDltError, isIndiaDltConfig } from '@/lib/messaging/dlt-sender'
import { getSmsDltConfig } from '@/lib/providers/sms-dlt'
import { AUDIENCE_CHANNELS, AUDIENCE_LABEL, CHANNEL_LABEL, FALLBACK_AUDIENCE, PLATFORM_TENANT_ID, audiencesFor, isSenderAudience, type MessagingChannel, type SenderAudience } from '@/lib/messaging/audiences'
import { crossingWith, isDedicated, numberDigits, type NumberHolder, type RoleHolder } from '@/lib/messaging/number-roles'
import { mergeVoiceSettings } from '@/lib/providers/voice-settings'
import { ABROAD_COUNTRIES, countryList, senderCountries } from '@jeffi/pricing'

export { AUDIENCE_CHANNELS, PLATFORM_TENANT_ID, audiencesFor, isSenderAudience, type MessagingChannel, type SenderAudience }

// A store's own SMS / WhatsApp senders (DLT header or WhatsApp number): control-plane `tenant_messaging_senders`,
// one row per (tenant, channel, audience). Twilio and AWS senders use the platform's accounts; only a Meta number
// the store connected itself holds a token. Audiences:
// customer (shoppers), admin (store staff: the admin agent, staff OTP), ecom (flagship only: store owners on the
// ecom portal), inbox (the store's own Conversations > WhatsApp number, its chats only), api (flagship only: the
// WhatsApp API service and SMS service) and team (flagship only: Team WhatsApp). A missing audience falls back to
// FALLBACK_AUDIENCE's row (inbox and team never borrow); the platform tenant with no row sends from
// the platform env. The config blob is AES-GCM encrypted (token-cipher, SOCIAL_TOKEN_ENC_KEY); `meta` keeps
// masked hints for the UI. messaging-service reads the same rows (src/providers/senders.ts).

export type SenderProvider = 'twilio' | 'aws' | 'meta'

export interface TenantSender {
  channel: MessagingChannel
  audience: SenderAudience
  provider: SenderProvider
  /** DLT header / Twilio number for SMS, the WhatsApp number for WhatsApp. */
  sender: string
  /** Decrypted config — twilio: messaging_service_sid?;
   *  aws: region, whatsapp_phone_number_id?, waba_id?, sms_origination?, dlt_entity_id?, configuration_set?, countries? (an SMS sender outside India), credentials? ('platform' = India DLT);
   *  meta (a number the store connected itself, Meta Cloud API direct): access_token, phone_number_id, waba_id, business_id?, mode (coexistence | cloud). */
  config: Record<string, string>
  meta: Record<string, unknown>
}

/** A sender as the admin UI sees it: masked hints only, never the credentials. */
export interface TenantSenderMeta {
  channel: MessagingChannel
  audience: SenderAudience
  provider: SenderProvider
  sender: string
  meta: Record<string, unknown>
  /** pending: not used for sending yet (a bought WhatsApp number waiting to go Online); the audience falls back. */
  status: 'active' | 'pending' | 'disabled'
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

const TTL_MS = 30_000
const cache = new Map<string, { at: number; sender: TenantSender | null }>()

const SECRET_KEYS = new Set(['auth_token', 'api_key_secret', 'secret_access_key', 'access_token'])
const LAST4_KEYS = new Set(['account_sid', 'api_key_sid', 'messaging_service_sid', 'access_key_id', 'waba_id', 'whatsapp_phone_number_id', 'phone_number_id', 'business_id'])
/** Twilio / AWS account keys: the platform's, read from env only, so never saved on a sender. */
const ACCOUNT_KEYS = ['account_sid', 'auth_token', 'api_key_sid', 'api_key_secret', 'access_key_id', 'secret_access_key']

const isChannel = (v: unknown): v is MessagingChannel => v === 'sms' || v === 'whatsapp'
const isProvider = (v: unknown): v is SenderProvider => v === 'twilio' || v === 'aws' || v === 'meta'
const last4 = (v: string) => (v.length > 4 ? `…${v.slice(-4)}` : '…')
const digits = (v: string) => v.replace(/\D/g, '')

/** Non-secret hints for the UI: secrets become `has_<key>`, ids keep their last 4, the rest passes through. */
export function maskSenderConfig(config: Record<string, string>): Record<string, unknown> {
  const meta: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(config)) {
    if (!v) continue
    if (SECRET_KEYS.has(k)) meta[`has_${k}`] = true
    else if (LAST4_KEYS.has(k)) meta[`${k}_last4`] = last4(v)
    else meta[k] = v
  }
  return meta
}

function cleanConfig(config: Record<string, string | null | undefined>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(config)) {
    const s = typeof v === 'string' ? v.trim() : ''
    if (s) out[k] = s
  }
  return out
}

function validate(channel: MessagingChannel, provider: SenderProvider, sender: string, c: Record<string, string>) {
  if (!sender) throw new Error('sender is required')
  if (ACCOUNT_KEYS.some(k => c[k])) throw new Error("Do not enter Twilio or AWS keys: they come from the platform's secrets")
  if (provider === 'aws' && isIndiaDltConfig(c)) {
    if (channel !== 'sms') throw new Error('The platform AWS account is only for India SMS (DLT)')
    return
  }
  if (provider === 'meta') {
    if (channel !== 'whatsapp') throw new Error('A Meta Cloud API number is for WhatsApp only')
    if (!c.access_token || !c.phone_number_id || !c.waba_id) throw new Error('Meta needs the access token, phone number id and WhatsApp Business Account id')
    return
  }
  if (provider === 'aws') {
    if (!c.region) throw new Error('AWS needs a region')
    if (channel === 'whatsapp' && !c.whatsapp_phone_number_id) throw new Error('AWS WhatsApp needs the phone number id')
    if (c.countries) {
      if (channel !== 'sms') throw new Error('Only an SMS sender takes a list of countries')
      const unknown = c.countries.toUpperCase().split(/[^A-Z]+/).filter(x => x && !ABROAD_COUNTRIES.includes(x))
      if (unknown.length) throw new Error(`There is no message price for ${unknown.join(', ')}. Use two-letter country codes, such as DE, AT`)
      c.countries = countryList(c.countries).join(', ')
    }
  }
}

export function invalidateTenantSenders(tenantId?: string) {
  if (!tenantId) return cache.clear()
  for (const k of cache.keys()) if (k.startsWith(`${tenantId}:`)) cache.delete(k)
}

type Row = { audience: string; provider: string; sender: string; config_enc: string; meta: Record<string, unknown> | null }

function decrypt(channel: MessagingChannel, row: Row): TenantSender | null {
  if (!isProvider(row.provider)) return null
  let config: Record<string, string>
  try {
    config = JSON.parse(decryptToken(row.config_enc))
  } catch (e: any) {
    throw new Error(`tenant sender for ${channel} cannot be decrypted: ${e?.message ?? e}`)
  }
  // Account keys left on an older Twilio / AWS row are ignored: the send uses the platform's env keys.
  if (row.provider !== 'meta') for (const k of ACCOUNT_KEYS) delete config[k]
  return {
    channel,
    audience: isSenderAudience(row.audience) ? row.audience : 'customer',
    provider: row.provider,
    sender: row.sender,
    config,
    meta: row.meta ?? {},
  }
}

/** The tenant's active sender for a channel and audience, decrypted: the audience's own row, else FALLBACK_AUDIENCE's.
 *  null when neither exists (the platform then sends from its env) or the table is missing. Throws when a row
 *  exists but can't be decrypted (SOCIAL_TOKEN_ENC_KEY): never silently send a store's messages from another number. */
export async function getTenantSender(
  tenantId: string,
  channel: MessagingChannel,
  audience: SenderAudience = 'customer'
): Promise<TenantSender | null> {
  if (!tenantId) return null
  const key = `${tenantId}:${channel}:${audience}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.sender
  let row: Row | undefined
  try {
    // The fallback is its own param: reusing $3 in a CASE made Postgres type it text and varchar at once, so every lookup failed.
    row = (await controlPlanePool().query<Row>(
      `SELECT audience, provider, sender, config_enc, meta FROM tenant_messaging_senders
        WHERE tenant_id=$1::uuid AND channel=$2 AND audience IN ($3, $4) AND status='active'
        ORDER BY (audience=$3) DESC LIMIT 1`,
      [tenantId, channel, audience, FALLBACK_AUDIENCE[audience]]
    )).rows[0]
  } catch (e) {
    console.error('[tenant-senders] sender lookup failed', (e as Error)?.message ?? e)
    return null // missing table / control plane down: platform env, not cached so the next call retries
  }
  const sender = row ? decrypt(channel, row) : null
  cache.set(key, { at: Date.now(), sender })
  return sender
}

/** Whether the tenant has a number of its own for this audience (no fallback to the customer row). */
export async function hasOwnAudienceSender(tenantId: string, channel: MessagingChannel, audience: SenderAudience): Promise<boolean> {
  try {
    const r = await controlPlanePool().query(
      `SELECT 1 FROM tenant_messaging_senders WHERE tenant_id=$1::uuid AND channel=$2 AND audience=$3 AND status='active' LIMIT 1`,
      [tenantId, channel, audience]
    )
    return (r.rowCount ?? 0) > 0
  } catch {
    return false
  }
}

/** Inbound routing: which tenant and audience own the number a message was sent to. Matches on digits, so
 *  `whatsapp:+91 98…` and `+9198…` are the same number. null when no row has it (the caller falls back to the
 *  platform env number / the `?t=` hint). */
export async function findSenderByNumber(number: string, channel: MessagingChannel): Promise<(TenantSender & { tenantId: string }) | null> {
  const d = digits(number || '')
  if (d.length < 6) return null
  try {
    const row = (await controlPlanePool().query<Row & { tenant_id: string }>(
      `SELECT tenant_id::text, audience, provider, sender, config_enc, meta FROM tenant_messaging_senders
        WHERE regexp_replace(sender, '\\D', '', 'g') = $1 AND channel=$2 AND status='active'
        ORDER BY (tenant_id <> $3::uuid) DESC LIMIT 1`,
      [d, channel, PLATFORM_TENANT_ID]
    )).rows[0]
    if (!row) return null
    const s = decrypt(channel, row)
    return s ? { ...s, tenantId: row.tenant_id } : null
  } catch {
    return null
  }
}

/** The Meta webhook names the store's number by its Cloud API ids, not the display number: the row whose
 *  meta.phone_number_id (messages, statuses, echoes, history) or meta.waba_id (template status, account updates) it is.
 *  Active and pending rows both route, so a number still finishing setup gets its webhooks. */
export async function findMetaSender(by: { phoneNumberId?: string | null; wabaId?: string | null }): Promise<(TenantSender & { tenantId: string; status: string }) | null> {
  const [col, val] = by.phoneNumberId ? ['phone_number_id', by.phoneNumberId] : by.wabaId ? ['waba_id', by.wabaId] : [null, null]
  if (!col || !val) return null
  try {
    const row = (await controlPlanePool().query<Row & { tenant_id: string; status: string }>(
      `SELECT tenant_id::text, audience, provider, sender, config_enc, meta, status FROM tenant_messaging_senders
        WHERE provider = 'meta' AND meta->>'${col}' = $1 AND channel = 'whatsapp' AND status IN ('active','pending')
        ORDER BY (status = 'active') DESC, updated_at DESC LIMIT 1`,
      [String(val)]
    )).rows[0]
    if (!row) return null
    const s = decrypt('whatsapp', row)
    return s ? { ...s, tenantId: row.tenant_id, status: row.status } : null
  } catch {
    return null
  }
}

/** Every sender row of a tenant, masked (no credentials). */
export async function listTenantSenders(tenantId: string): Promise<TenantSenderMeta[]> {
  if (!tenantId) return []
  try {
    const r = await controlPlanePool().query<{
      channel: string; audience: string; provider: string; sender: string; meta: Record<string, unknown> | null; status: string
      created_by: string | null; created_at: string; updated_at: string
    }>(
      `SELECT channel, audience, provider, sender, meta, status, created_by, created_at, updated_at
         FROM tenant_messaging_senders WHERE tenant_id=$1::uuid ORDER BY audience, channel`,
      [tenantId]
    )
    return r.rows
      .filter(x => isChannel(x.channel) && isProvider(x.provider))
      .map(x => ({
        channel: x.channel as MessagingChannel,
        audience: isSenderAudience(x.audience) ? x.audience : 'customer',
        provider: x.provider as SenderProvider,
        sender: x.sender,
        meta: x.meta ?? {},
        status: x.status === 'disabled' ? 'disabled' : x.status === 'pending' ? 'pending' : 'active',
        createdBy: x.created_by,
        createdAt: new Date(x.created_at).toISOString(),
        updatedAt: new Date(x.updated_at).toISOString(),
      }))
  } catch {
    return []
  }
}

/** A store outside India: the countries its shoppers' SMS and WhatsApp numbers reach. None without a number of its own. */
export function reachOf(senders: TenantSenderMeta[]): Record<MessagingChannel, readonly string[]> {
  const own = senders.filter(s => s.audience === 'customer' && s.status === 'active')
  const of = (channel: MessagingChannel) => own.filter(s => s.channel === channel).flatMap(s => senderCountries({ ...s, countries: s.meta.countries }))
  return { sms: of('sms'), whatsapp: of('whatsapp') }
}

export const customerReach = async (tenantId: string) => reachOf(await listTenantSenders(tenantId))

/** Create or replace the tenant's sender for a channel and audience. Throws on invalid input or a missing cipher key. */
export async function saveTenantSender(i: {
  tenantId: string
  channel: MessagingChannel
  audience?: SenderAudience
  provider: SenderProvider
  sender: string
  config: Record<string, string | null | undefined>
  createdBy?: string | null
  /** A number the platform bought in its own Twilio account (lib/messaging/tenant-numbers), so removing it releases it.
   *  Server code only, after checking the number is in that account. */
  platformAccount?: boolean
  /** Merged into `meta` (e.g. the Twilio number SID and WhatsApp sender SID). */
  extraMeta?: Record<string, unknown>
  /** pending: saved but not sent from until setTenantSenderStatus(…, 'active'). Default active. */
  status?: 'active' | 'pending'
}): Promise<TenantSenderMeta> {
  const status = i.status ?? 'active'
  const audience = i.audience ?? 'customer'
  if (!i.tenantId) throw new Error('tenant is required')
  if (!isChannel(i.channel)) throw new Error('channel must be sms or whatsapp')
  if (!isSenderAudience(audience) || (audience === 'inbox' ? i.provider !== 'meta' : !audiencesFor(i.tenantId).includes(audience))) throw new Error(`audience ${audience} is not available for this store`)
  if (!AUDIENCE_CHANNELS[audience].includes(i.channel)) throw new Error(`the ${audience} audience has no ${i.channel === 'sms' ? 'SMS' : 'WhatsApp'} number`)
  if (!isProvider(i.provider)) throw new Error('provider must be twilio, aws or meta')
  const sender = (i.sender ?? '').trim()
  const config = cleanConfig(i.config ?? {})
  if (i.provider === 'aws' && isIndiaDltConfig(config)) {
    config.region = IN_DLT_REGION
    if (i.channel === 'sms') {
      const platform = (await getSmsDltConfig(null, { fresh: true }).catch(() => null))?.senderIds ?? []
      const bad = indiaDltError(sender, config, platform)
      if (bad) throw new Error(bad)
    }
  }
  validate(i.channel, i.provider, sender, config)
  const dltHeader = i.provider === 'aws' && isIndiaDltConfig(config) // a header is shared across stores, not a number
  if (!dltHeader) {
    const clash = crossingWith({ tenantId: i.tenantId, holder: audience, channel: i.channel }, await numberHolders(sender, i.tenantId, audience))
    if (clash) throw new NumberCrossingError(audience, i.channel, clash)
  }
  const meta = { ...maskSenderConfig(config), ...(i.platformAccount ? { platform_account: true } : {}), ...(i.extraMeta ?? {}) }
  const r = await controlPlanePool().query<{ created_by: string | null; created_at: string; updated_at: string }>(
    `INSERT INTO tenant_messaging_senders (id, tenant_id, channel, audience, provider, sender, config_enc, meta, status, created_by)
     VALUES ($1,$2::uuid,$3,$4,$5,$6,$7,$8::jsonb,$10,$9)
     ON CONFLICT (tenant_id, channel, audience) DO UPDATE SET
       provider=EXCLUDED.provider, sender=EXCLUDED.sender, config_enc=EXCLUDED.config_enc, meta=EXCLUDED.meta,
       status=EXCLUDED.status, created_by=EXCLUDED.created_by, updated_at=now()
     RETURNING created_by, created_at, updated_at`,
    [randomUUID(), i.tenantId, i.channel, audience, i.provider, sender, encryptToken(JSON.stringify(config)), JSON.stringify(meta), i.createdBy ?? null, status]
  )
  invalidateTenantSenders(i.tenantId)
  const row = r.rows[0]
  return {
    channel: i.channel, audience, provider: i.provider, sender, meta, status,
    createdBy: row?.created_by ?? i.createdBy ?? null,
    createdAt: new Date(row?.created_at ?? Date.now()).toISOString(),
    updatedAt: new Date(row?.updated_at ?? Date.now()).toISOString(),
  }
}

const HOLDER_LABEL: Record<RoleHolder, string> = { ...AUDIENCE_LABEL, caller: 'AI caller ID' }

/** A binding the separation rule forbids (number-roles.ts): the route answers 409 with this message. */
export class NumberCrossingError extends Error {
  readonly code = 'number_crossing'
  constructor(readonly audience: SenderAudience, readonly channel: MessagingChannel, readonly clash: NumberHolder) {
    const where = clash.source === 'env' ? 'the platform default' : clash.source === 'setting' ? 'Providers → Integrations' : clash.tenantId && clash.tenantId !== PLATFORM_TENANT_ID ? 'another store' : 'Providers → Numbers'
    const other = `${HOLDER_LABEL[clash.holder]}${clash.channel === 'voice' ? '' : ` ${CHANNEL_LABEL[clash.channel]}`}`
    super(
      isDedicated(audience) || isDedicated(clash.holder)
        ? `This number is already the ${other} number (${where}). The WhatsApp API service and SMS service number serves nothing else: pick another number.`
        : `This number is already the ${other} number (${where}): one number serves one audience.`
    )
    this.name = 'NumberCrossingError'
  }
}

/** Everyone who already has this number: sender rows of any store and channel, the platform env default while the
 *  flagship has no customer row for it, and (for a dedicated role) the AI caller's ID. */
async function numberHolders(sender: string, tenantId: string, audience: SenderAudience): Promise<NumberHolder[]> {
  const d = numberDigits(sender)
  if (d.length < 6) return []
  const pool = controlPlanePool()
  const rows = await pool.query<{ tenant_id: string; audience: string; channel: string }>(
    `SELECT tenant_id::text, audience, channel FROM tenant_messaging_senders
      WHERE regexp_replace(sender, '\\D', '', 'g') = $1 AND NOT (tenant_id=$2::uuid AND audience=$3)`,
    [d, tenantId, audience]
  ).catch(() => ({ rows: [] as { tenant_id: string; audience: string; channel: string }[] }))
  const out: NumberHolder[] = rows.rows.flatMap(r => (isSenderAudience(r.audience) && isChannel(r.channel) ? [{ tenantId: r.tenant_id, holder: r.audience, channel: r.channel, source: 'row' as const }] : []))
  // The env numbers are Twilio's (twilio-provider.ts); they serve the flagship's shoppers while it has no customer row.
  const env: [MessagingChannel, string][] = [['whatsapp', process.env.TWILIO_WHATSAPP_FROM || '+18722179910'], ['sms', process.env.TWILIO_FROM_NUMBER || '+18722179910']]
  const envHits = env.filter(([, n]) => numberDigits(n) === d).map(([ch]) => ch)
  if (envHits.length) {
    const own = await pool.query<{ channel: string }>(
      `SELECT channel FROM tenant_messaging_senders WHERE tenant_id=$1::uuid AND audience='customer' AND status='active'`,
      [PLATFORM_TENANT_ID]
    ).catch(() => ({ rows: [] as { channel: string }[] }))
    for (const ch of envHits) if (!own.rows.some(r => r.channel === ch)) out.push({ tenantId: PLATFORM_TENANT_ID, holder: 'customer', channel: ch, source: 'env' })
  }
  if (isDedicated(audience)) {
    const v = await pool.query<{ value: unknown }>(
      `SELECT value FROM platform_provider_settings WHERE tenant_id IS NULL AND key = 'voice_config' LIMIT 1`
    ).catch(() => ({ rows: [] as { value: unknown }[] }))
    const s = mergeVoiceSettings(v.rows[0]?.value)
    if ([s.exotel.callerId, s.twilioTest.from].some(n => n && numberDigits(n) === d)) out.push({ tenantId: null, holder: 'caller', channel: 'voice', source: 'setting' })
  }
  return out
}

/** Merge fields into a sender's `meta` (non-secret: WhatsApp registration state and the like). */
export async function updateSenderMeta(tenantId: string, channel: MessagingChannel, audience: SenderAudience, patch: Record<string, unknown>): Promise<void> {
  await controlPlanePool().query(
    `UPDATE tenant_messaging_senders SET meta = meta || $4::jsonb, updated_at = now() WHERE tenant_id=$1::uuid AND channel=$2 AND audience=$3`,
    [tenantId, channel, audience, JSON.stringify(patch)]
  )
  invalidateTenantSenders(tenantId)
}

/** Start sending from a row (active) or hold it back (pending: lookups skip it, so the audience falls back). */
export async function setTenantSenderStatus(tenantId: string, channel: MessagingChannel, audience: SenderAudience, status: 'active' | 'pending'): Promise<void> {
  await controlPlanePool().query(
    `UPDATE tenant_messaging_senders SET status = $4, updated_at = now() WHERE tenant_id=$1::uuid AND channel=$2 AND audience=$3`,
    [tenantId, channel, audience, status]
  )
  invalidateTenantSenders(tenantId)
}

/** Every pending WhatsApp row with a registered sender, across all tenants: the numbers waiting to go Online. */
export async function listPendingWhatsAppSenders(): Promise<{ tenantId: string; audience: SenderAudience; senderSid: string }[]> {
  const r = await controlPlanePool().query<{ tenant_id: string; audience: string; sid: string }>(
    `SELECT tenant_id::text, audience, meta->>'wa_sender_sid' AS sid FROM tenant_messaging_senders
      WHERE channel='whatsapp' AND status='pending' AND meta ? 'wa_sender_sid'`
  )
  return r.rows.flatMap(x => (isSenderAudience(x.audience) && x.sid ? [{ tenantId: x.tenant_id, audience: x.audience, senderSid: x.sid }] : []))
}

export async function deleteTenantSender(tenantId: string, channel: MessagingChannel, audience: SenderAudience = 'customer'): Promise<boolean> {
  if (!tenantId) return false
  const r = await controlPlanePool().query(
    `DELETE FROM tenant_messaging_senders WHERE tenant_id=$1::uuid AND channel=$2 AND audience=$3`,
    [tenantId, channel, audience]
  )
  invalidateTenantSenders(tenantId)
  return (r.rowCount ?? 0) > 0
}
