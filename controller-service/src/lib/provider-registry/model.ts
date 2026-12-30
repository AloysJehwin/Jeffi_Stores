// The provider registry as the controller page and its API share it (infra/docs/PROVIDER_REGISTRY.md). Client-safe: no DB,
// no env. Rows hold env var names for credentials, never a value.

import { COURIER_TEMPLATE } from '@/lib/shipping/providers/generic/config'

export const PROVIDER_KINDS = ['ai', 'courier', 'sms', 'whatsapp', 'places'] as const
export type ProviderKind = (typeof PROVIDER_KINDS)[number]

export const AI_CAPABILITIES = ['text', 'vision', 'image', 'video', 'stt', 'tts', 'embed', 'enrich'] as const
export type AiCapability = (typeof AI_CAPABILITIES)[number]

/** Adapters a custom provider of each kind can use. SMS, WhatsApp and places have none yet (DLT sender ids, Meta templates
 *  and per-message pricing are coded): their rows switch and order the coded accounts. */
export const KIND_ADAPTERS: Record<ProviderKind, readonly string[]> = {
  ai: ['openai_compatible', 'anthropic', 'gemini'],
  courier: ['generic_http'],
  sms: [],
  whatsapp: [],
  // Lead sources (Outreach › Lists › Find businesses): Google Places only, coded.
  places: [],
}

export const ADAPTER_LABEL: Record<string, string> = {
  builtin: 'Built in',
  openai_compatible: 'OpenAI-compatible',
  anthropic: 'Anthropic Messages',
  gemini: 'Gemini API',
  generic_http: 'Generic HTTP',
}

/** The credential fields each custom adapter reads. */
export const ADAPTER_CREDENTIALS: Record<string, readonly string[]> = {
  openai_compatible: ['api_key'],
  anthropic: ['api_key'],
  gemini: ['api_key'],
  generic_http: ['api_key', 'webhook_token'],
}

export const SLUG_RE = /^[a-z][a-z0-9_-]{1,31}$/
export const PROVIDER_ENV_RE = /^PROVIDER_[A-Z0-9_]{2,60}$/
export const MODEL_ID_RE = /^[A-Za-z0-9._:/@-]{1,128}$/

/** Units a model is priced in (ai_price_list unit_type), per capability. */
export const PRICE_UNITS: Record<AiCapability, readonly string[]> = {
  text: ['token_1k_in', 'token_1k_out'],
  vision: ['token_1k_in', 'token_1k_out'],
  embed: ['token_1k_in'],
  image: ['image'],
  video: ['video_second'],
  stt: ['audio_minute'],
  tts: ['tts_1k_chars'],
  // Enrichment (POST /v1/enrich) is priced per call; a model without a call price is billed by its tokens.
  enrich: ['call'],
}

/** ai_price_list.capability for a unit (the price list predates stt/tts and groups them as audio). */
export const PRICE_CAPABILITY: Record<string, string> = {
  token_1k_in: 'text', token_1k_out: 'text', image: 'image', video_second: 'video', audio_minute: 'audio', tts_1k_chars: 'audio',
  call: 'text',
}

/** The env var a custom provider's key is read from, suggested from its slug. */
export const suggestEnv = (slug: string, field = 'api_key') =>
  `PROVIDER_${slug.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_${field.toUpperCase()}`

export interface RegistryModelView {
  id?: string
  modelId: string
  label: string
  capabilities: AiCapability[]
  defaultFor: AiCapability[]
  enabled: boolean
  sort: number
  config: Record<string, unknown>
  /** cost_inr per unit, as entered; the wallet price is cost × the AI margin. */
  costs: Record<string, number>
}

export interface SecretState {
  field: string
  env: string
  /** null: this panel cannot see where the key is read. */
  set: boolean | null
}

export interface RegistryProviderView {
  id: string
  kind: ProviderKind
  slug: string
  label: string
  adapter: string
  baseUrl: string | null
  config: Record<string, unknown>
  credentials: Record<string, string>
  enabled: boolean
  priority: number
  builtin: boolean
  health: { status: 'ok' | 'failed' | null; detail: string | null; checkedAt: string | null }
  models: RegistryModelView[]
  secrets: SecretState[]
  /** What the AI gateway made of the row (AI only, when the gateway answered). */
  live?: { configured: boolean; missing: string[]; invalid?: string; capabilities: string[] } | null
  updatedBy: string | null
  updatedAt: string
}

export interface RegistryPayload {
  providers: RegistryProviderView[]
  gateway: { reachable: boolean; loadedAt: string | null; error?: string }
}

export interface TestOutcome {
  ok: boolean
  message: string
  latencyMs?: number
  models?: string[]
}

/** What a new generic provider's settings start from (infra/docs/PROVIDER_REGISTRY.md has the format). */
export const GENERIC_TEMPLATES: Partial<Record<ProviderKind, unknown>> = { courier: COURIER_TEMPLATE }

export const REGISTRY_URL = '/api/controller/providers/registry'
