import { controlPlanePool } from '@/lib/tenant-registry'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { VOICE_PROVIDERS, normalizeDltEntityId, normalizeSenderIds, normalizeVoiceConfig, type VoiceProviderName } from './voice-settings'

// Which provider serves SMS, WhatsApp and AI for a store. Messaging is set only by the platform admin; a store
// edits its own AI routing and models (Settings → Providers) in control-plane platform_provider_settings: a tenant row overrides the
// platform default (tenant_id NULL); with neither, behaviour is unchanged (the store's old Site
// Controls messaging choice, the gateway's own AI order).

// WhatsApp may also go straight to the Meta Cloud API ('meta'); SMS is twilio | aws.
export const SMS_PROVIDERS = ['twilio', 'aws'] as const
export const MESSAGING_PROVIDERS = ['twilio', 'aws', 'meta'] as const
export const AI_TEXT_PROVIDERS = ['anthropic', 'razer', 'azure'] as const
export const AI_IMAGE_PROVIDERS = ['razer', 'google', 'replicate', 'azure'] as const
export const AI_VIDEO_PROVIDERS = ['google', 'replicate', 'azure'] as const
export const AI_STT_PROVIDERS = ['sarvam', 'azure'] as const
export const AI_TTS_PROVIDERS = ['sarvam', 'azure'] as const
export const AI_EMBED_PROVIDERS = ['razer', 'azure'] as const
export const AI_IMAGE_QUALITIES = ['draft', 'standard', 'premium'] as const

export type MessagingProviderName = (typeof MESSAGING_PROVIDERS)[number]
export type SmsProviderName = (typeof SMS_PROVIDERS)[number]
// A provider added in the controller's registry is named by its slug, so each is a plain string.
export type AiTextProvider = string
export type AiImageProvider = string
export type AiVideoProvider = string
export type AiSttProvider = string
export type AiTtsProvider = string
export type AiEmbedProvider = string
export type AiImageQuality = (typeof AI_IMAGE_QUALITIES)[number]

export const PROVIDER_SETTING_KEYS = [
  'sms_provider',
  'whatsapp_provider',
  'ai_text_providers',
  'ai_image_providers',
  'ai_video_providers',
  'ai_stt_providers',
  'ai_tts_providers',
  'ai_models',
  'ai_embed_provider',
  'ai_image_default_quality',
  // Outreach calls (platform scope only) and India SMS DLT ids; read by voice-config.ts and sms-dlt.ts.
  'voice_provider',
  'voice_config',
  'sms_dlt_entity_id',
  'sms_dlt_sender_ids',
] as const
/** Keys set only as the platform default, never per store. */
export const PLATFORM_ONLY_PROVIDER_KEYS: readonly ProviderSettingKey[] = ['voice_provider', 'voice_config']
/** Keys a store admin may write for its own store (AI routing only). */
export const STORE_EDITABLE_PROVIDER_KEYS: readonly ProviderSettingKey[] = [
  'ai_text_providers', 'ai_image_providers', 'ai_video_providers', 'ai_stt_providers', 'ai_tts_providers', 'ai_embed_provider', 'ai_models',
]

export const AI_MODEL_CAPABILITIES = ['text', 'image', 'video', 'stt', 'tts', 'embed'] as const
export type AiModelCapability = (typeof AI_MODEL_CAPABILITIES)[number]
export type AiModels = Partial<Record<AiModelCapability, Record<string, string>>>
const MODEL_PROVIDERS: Record<AiModelCapability, readonly string[]> = {
  text: AI_TEXT_PROVIDERS,
  image: AI_IMAGE_PROVIDERS,
  video: AI_VIDEO_PROVIDERS,
  stt: AI_STT_PROVIDERS,
  tts: AI_TTS_PROVIDERS,
  embed: AI_EMBED_PROVIDERS,
}
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:@\/-]{0,99}$/
export type ProviderSettingKey = (typeof PROVIDER_SETTING_KEYS)[number]
export type PolicySource = 'tenant' | 'platform' | 'fallback'

export interface ProviderPolicy {
  smsProvider: SmsProviderName
  whatsappProvider: MessagingProviderName
  /** Claude first, Razer as the fallback, unless a setting says otherwise. */
  aiTextProviders: AiTextProvider[]
  aiImageProviders: AiImageProvider[]
  aiVideoProviders: AiVideoProvider[]
  aiSttProviders: AiSttProvider[]
  aiTtsProviders: AiTtsProvider[]
  /** Chosen model per capability and provider; the gateway uses its default for a provider with none. */
  aiModels: AiModels
  /** Single embeddings provider; razer (nomic) unless the store or platform says azure. */
  aiEmbedProvider: AiEmbedProvider
  aiImageDefaultQuality?: AiImageQuality
  /** India DLT Principal Entity id for AWS SMS (tenant row, else platform default). */
  smsDltEntityId?: string
  source: Record<ProviderSettingKey, PolicySource>
}

export interface AiRouting {
  text?: string[]
  image?: string[]
  video?: string[]
  stt?: string[]
  tts?: string[]
  embed?: AiEmbedProvider
  models?: AiModels
}

const PLATFORM_TENANT_ID = '00000000-0000-0000-0000-000000000000'
const TTL_MS = 30_000

type Rows = { tenant: Map<string, unknown>; platform: Map<string, unknown> }
const cache = new Map<string, { at: number; rows: Rows }>()
let registryCache: { at: number; slugs: ReadonlySet<string> } | null = null

export function invalidateProviderPolicy(): void {
  cache.clear()
  registryCache = null
}

const asTenant = (id: string | null | undefined) => (id && id !== PLATFORM_TENANT_ID ? id : null)

const NO_SLUGS: ReadonlySet<string> = new Set()
const AI_KEYS = new Set<string>(['ai_text_providers', 'ai_image_providers', 'ai_video_providers', 'ai_stt_providers', 'ai_tts_providers', 'ai_models', 'ai_embed_provider'])

/** Custom AI providers in the controller's registry (provider_registry, kind 'ai'), switched off ones included: a saved
 *  name stays valid and the gateway skips what is off. Empty when the table is missing or the control plane is down. */
export async function registryAiSlugs(): Promise<ReadonlySet<string>> {
  if (registryCache && Date.now() - registryCache.at < TTL_MS) return registryCache.slugs
  const r = await controlPlanePool()
    .query<{ slug: string }>(`SELECT slug FROM provider_registry WHERE kind = 'ai' AND builtin = false`)
    .catch(() => null)
  const slugs = new Set((r?.rows ?? []).map(x => x?.slug).filter((x): x is string => typeof x === 'string'))
  if (r) registryCache = { at: Date.now(), slugs }
  return slugs
}

const allowed = (allow: readonly string[], p: string, custom: ReadonlySet<string>) => allow.includes(p) || custom.has(p)

function orderOf<T extends string>(v: unknown, allow: readonly T[], custom: ReadonlySet<string>): T[] | null {
  if (!Array.isArray(v)) return null
  const out: T[] = []
  for (const p of v) {
    if (typeof p !== 'string' || !allowed(allow, p, custom)) return null
    if (!out.includes(p as T)) out.push(p as T)
  }
  return out
}

/** capability -> provider -> model id; unknown capabilities, providers or unsafe ids make it invalid (null). */
function modelsOf(v: unknown, custom: ReadonlySet<string>): AiModels | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const out: AiModels = {}
  for (const [cap, byProvider] of Object.entries(v as Record<string, unknown>)) {
    if (!(AI_MODEL_CAPABILITIES as readonly string[]).includes(cap)) return null
    if (!byProvider || typeof byProvider !== 'object' || Array.isArray(byProvider)) return null
    const clean: Record<string, string> = {}
    for (const [prov, id] of Object.entries(byProvider as Record<string, unknown>)) {
      if (!allowed(MODEL_PROVIDERS[cap as AiModelCapability], prov, custom)) return null
      if (typeof id !== 'string' || !MODEL_ID_RE.test(id)) return null
      clean[prov] = id
    }
    if (Object.keys(clean).length) out[cap as AiModelCapability] = clean
  }
  return out
}

/** Validates a value for a key; null when invalid. Arrays are de-duplicated, order kept. `custom`: registry slugs
 *  accepted beside the coded AI providers. */
export function normalizeProviderValue(key: ProviderSettingKey, v: unknown, custom: ReadonlySet<string> = NO_SLUGS): unknown | null {
  switch (key) {
    case 'sms_provider':
      return SMS_PROVIDERS.includes(v as SmsProviderName) ? v : null
    case 'whatsapp_provider':
      return MESSAGING_PROVIDERS.includes(v as MessagingProviderName) ? v : null
    case 'ai_text_providers':
      return orderOf(v, AI_TEXT_PROVIDERS, custom)
    case 'ai_image_providers':
      return orderOf(v, AI_IMAGE_PROVIDERS, custom)
    case 'ai_video_providers':
      return orderOf(v, AI_VIDEO_PROVIDERS, custom)
    case 'ai_stt_providers':
      return orderOf(v, AI_STT_PROVIDERS, custom)
    case 'ai_tts_providers':
      return orderOf(v, AI_TTS_PROVIDERS, custom)
    case 'ai_models':
      return modelsOf(v, custom)
    case 'ai_embed_provider':
      return typeof v === 'string' && allowed(AI_EMBED_PROVIDERS, v, custom) ? v : null
    case 'ai_image_default_quality':
      return AI_IMAGE_QUALITIES.includes(v as AiImageQuality) ? v : null
    case 'voice_provider':
      return VOICE_PROVIDERS.includes(v as VoiceProviderName) ? v : null
    case 'voice_config':
      return normalizeVoiceConfig(v)
    case 'sms_dlt_entity_id':
      return normalizeDltEntityId(v)
    case 'sms_dlt_sender_ids':
      return normalizeSenderIds(v)
  }
}

/** normalizeProviderValue that also accepts registry providers; the registry is read only when a coded check fails. */
export async function normalizeWithRegistry(key: ProviderSettingKey, v: unknown): Promise<unknown | null> {
  const plain = normalizeProviderValue(key, v)
  return plain !== null || !AI_KEYS.has(key) ? plain : normalizeProviderValue(key, v, await registryAiSlugs())
}

async function loadRows(tenantId: string | null): Promise<Rows> {
  const k = tenantId ?? 'platform'
  const hit = cache.get(k)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.rows
  const rows: Rows = { tenant: new Map(), platform: new Map() }
  try {
    const r = await controlPlanePool().query<{ tenant_id: string | null; key: string; value: unknown }>(
      `SELECT tenant_id, key, value FROM platform_provider_settings
        WHERE tenant_id IS NULL OR tenant_id = $1::uuid`,
      [tenantId]
    )
    for (const row of r.rows) (row.tenant_id ? rows.tenant : rows.platform).set(row.key, row.value)
    cache.set(k, { at: Date.now(), rows })
  } catch {
    // Control plane unreachable: current behaviour, not cached, so the next call retries.
  }
  return rows
}

/**
 * Resolved provider policy. Without tenantId it uses the current request's store (the flagship has
 * no override, only the platform default) and falls back to that store's old Site Controls messaging
 * choice; with an explicit tenantId the messaging fallback is Twilio.
 */
export async function getProviderPolicy(tenantId?: string | null): Promise<ProviderPolicy> {
  const current = tenantId === undefined
  const tid = asTenant(current ? await resolveTenantId().catch(() => null) : tenantId)
  const rows = await loadRows(tid)
  const source = {} as Record<ProviderSettingKey, PolicySource>
  const stored = [...rows.tenant, ...rows.platform] as [ProviderSettingKey, unknown][]
  const custom = stored.some(([k, v]) => AI_KEYS.has(k) && normalizeProviderValue(k, v) === null) ? await registryAiSlugs() : NO_SLUGS

  const pick = <T>(key: ProviderSettingKey): T | undefined => {
    for (const [scope, map] of [['tenant', rows.tenant], ['platform', rows.platform]] as const) {
      if (!map.has(key)) continue
      const v = normalizeProviderValue(key, map.get(key), custom)
      if (v !== null) {
        source[key] = scope
        return v as T
      }
    }
    source[key] = 'fallback'
    return undefined
  }

  let sms = pick<SmsProviderName>('sms_provider')
  let wa = pick<MessagingProviderName>('whatsapp_provider')
  if ((!sms || !wa) && current) {
    const flags = await getFeatureFlags().catch(() => null)
    sms ??= flags?.smsProvider === 'aws' ? 'aws' : undefined
    wa ??= flags?.whatsappProvider === 'aws' ? 'aws' : (flags?.whatsappProvider as string) === 'meta' ? 'meta' : undefined
  }

  return {
    smsProvider: sms ?? 'twilio',
    whatsappProvider: wa ?? 'twilio',
    aiTextProviders: pick<AiTextProvider[]>('ai_text_providers') ?? ['anthropic', 'razer'],
    aiImageProviders: pick<AiImageProvider[]>('ai_image_providers') ?? [],
    aiVideoProviders: pick<AiVideoProvider[]>('ai_video_providers') ?? [],
    aiSttProviders: pick<AiSttProvider[]>('ai_stt_providers') ?? [],
    aiTtsProviders: pick<AiTtsProvider[]>('ai_tts_providers') ?? [],
    aiModels: pick<AiModels>('ai_models') ?? {},
    aiEmbedProvider: pick<AiEmbedProvider>('ai_embed_provider') ?? 'razer',
    aiImageDefaultQuality: pick<AiImageQuality>('ai_image_default_quality'),
    smsDltEntityId: pick<string>('sms_dlt_entity_id'),
    source,
  }
}

/** Gateway `providers` order per capability; a capability is omitted when the gateway default applies. */
export async function getAiRouting(tenantId?: string | null): Promise<AiRouting> {
  const p = await getProviderPolicy(tenantId)
  const out: AiRouting = {}
  if (p.aiTextProviders.length) out.text = p.aiTextProviders
  if (p.aiImageProviders.length) out.image = p.aiImageProviders
  if (p.aiVideoProviders.length) out.video = p.aiVideoProviders
  if (p.aiSttProviders.length) out.stt = p.aiSttProviders
  if (p.aiTtsProviders.length) out.tts = p.aiTtsProviders
  if (Object.keys(p.aiModels).length) out.models = p.aiModels
  out.embed = p.aiEmbedProvider
  return out
}

export interface AnthropicIdentity {
  workspaceId: string
  serviceAccountId: string
  federationRuleId: string
}

let identityCache: { at: number; value: AnthropicIdentity | null } | null = null

/** The environment's one Anthropic workload identity (the platform row of ai_provider_identities): jeffi-production
 *  in production, jeffi-local in local dev. Every store uses it; spend is still logged and charged per store by our
 *  own metering. null = no identity, so text falls back to the next provider. */
export async function getAnthropicIdentity(): Promise<AnthropicIdentity | null> {
  if (identityCache && Date.now() - identityCache.at < TTL_MS * 10) return identityCache.value
  const r = await controlPlanePool()
    .query<{ workspace_id: string; service_account_id: string; federation_rule_id: string }>(
      `SELECT workspace_id, service_account_id, federation_rule_id FROM ai_provider_identities
        WHERE tenant_id = $1::uuid AND provider = 'anthropic'`,
      [PLATFORM_TENANT_ID]
    )
    .catch(() => null)
  const row = r?.rows[0]
  const value = row
    ? { workspaceId: row.workspace_id, serviceAccountId: row.service_account_id, federationRuleId: row.federation_rule_id }
    : null
  identityCache = { at: Date.now(), value }
  return value
}

export interface ProviderSettingRow {
  tenant_id: string | null
  key: ProviderSettingKey
  value: unknown
  updated_by: string | null
  updated_at: string
}

export async function listProviderSettings(): Promise<ProviderSettingRow[]> {
  const r = await controlPlanePool().query<ProviderSettingRow>(
    `SELECT tenant_id, key, value, updated_by, updated_at FROM platform_provider_settings
      ORDER BY tenant_id NULLS FIRST, key`
  )
  return r.rows
}

/** Upsert; tenantId null = platform default. Caller validates with normalizeProviderValue. */
export async function setProviderSetting(
  tenantId: string | null,
  key: ProviderSettingKey,
  value: unknown,
  updatedBy: string | null
): Promise<void> {
  await controlPlanePool().query(
    `INSERT INTO platform_provider_settings (tenant_id, key, value, updated_by)
     VALUES ($1::uuid, $2, $3::jsonb, $4)
     ON CONFLICT ((COALESCE(tenant_id, '${PLATFORM_TENANT_ID}'::uuid)), key)
     DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [asTenant(tenantId), key, JSON.stringify(value), updatedBy]
  )
  invalidateProviderPolicy()
}

export async function clearProviderSetting(tenantId: string | null, key: ProviderSettingKey): Promise<boolean> {
  const t = asTenant(tenantId)
  const r = await controlPlanePool().query(
    `DELETE FROM platform_provider_settings
      WHERE key = $2 AND ${t ? 'tenant_id = $1::uuid' : 'tenant_id IS NULL AND $1::uuid IS NULL'}`,
    [t, key]
  )
  invalidateProviderPolicy()
  return (r.rowCount ?? 0) > 0
}
