// Providers added in the controller (control-plane provider_registry, kind 'ai'). A custom provider is one of a few
// adapters pointed at any vendor that speaks that API; credentials are env var names (PROVIDER_*), never values.

import type { AiChatRequest, AiChatStreamEvent, AiToolCall, TokenUsage, VisionRequest } from '../../../../sdk/types'
import type { ImageGenInput, ImageGenOutput, SpeakInput, SpeakOutput, TranscribeInput, TranscribeOutput } from '../types'

export type RegistryCapability = 'text' | 'vision' | 'image' | 'video' | 'stt' | 'tts' | 'embed' | 'enrich'
export const REGISTRY_CAPABILITIES: readonly RegistryCapability[] = ['text', 'vision', 'image', 'video', 'stt', 'tts', 'embed', 'enrich']

export type RegistryAdapter = 'openai_compatible' | 'anthropic' | 'gemini'
export const REGISTRY_ADAPTERS: readonly RegistryAdapter[] = ['openai_compatible', 'anthropic', 'gemini']

/** Slugs of the providers coded in the gateway; a registry row for one only switches it, orders it and adds models. */
export const BUILTIN_AI_PROVIDERS = ['anthropic', 'razer', 'azure', 'google', 'replicate', 'sarvam', 'pexels', 'pixabay'] as const
export type BuiltinAiProvider = (typeof BUILTIN_AI_PROVIDERS)[number]

export const SLUG_RE = /^[a-z][a-z0-9_-]{1,31}$/
/** The only env vars a custom provider may read: anything else (AI_GATEWAY_TOKEN, AI_CACHE_PG_URL) must never leave. */
export const PROVIDER_ENV_RE = /^PROVIDER_[A-Z0-9_]{2,60}$/

export interface RegistryModel {
  id: string
  label: string
  capabilities: RegistryCapability[]
  /** Capabilities this model is the provider's default for. */
  defaultFor: RegistryCapability[]
  /** e.g. { dimensions: 768 } for an embeddings model. */
  config: Record<string, unknown>
}

export interface RegistryAdapterConfig {
  /** How the key is sent: Authorization: Bearer (default), api-key: (Azure-style) or x-api-key:. Gemini always sends x-goog-api-key. */
  authHeader?: 'bearer' | 'api-key' | 'x-api-key'
  /** Extra non-secret headers. */
  headers?: Record<string, string>
  /** Sent as ?api-version= (OpenAI-compatible) when set. */
  apiVersion?: string
  timeoutMs?: number
  /** OpenAI-compatible: newer OpenAI reasoning models take max_completion_tokens; most vendors max_tokens (default). */
  maxTokensParam?: 'max_tokens' | 'max_completion_tokens'
}

export interface RegistryProviderDef {
  slug: string
  label: string
  adapter: RegistryAdapter
  baseUrl: string
  config: RegistryAdapterConfig
  /** Credential field -> env var name; api_key is the one every adapter reads. */
  credentials: { api_key?: string }
  models: RegistryModel[]
}

export interface ChatResult {
  content: string
  toolCalls?: AiToolCall[]
  model: string
  usage: TokenUsage
  stopReason?: string
}

export interface TestResult {
  ok: boolean
  message: string
  /** Model ids the vendor listed, when it lists them. */
  models?: string[]
}

export type Emit = (e: AiChatStreamEvent) => void

/** One configured custom provider. Methods exist only for what its adapter can do; the router checks the model list. */
export interface CustomProvider {
  readonly slug: string
  readonly def: RegistryProviderDef
  /** Base URL set and every referenced env var non-empty. */
  configured(): boolean
  /** Referenced env var names that are unset or empty. */
  missing(): string[]
  chat?(req: AiChatRequest, model: string, emit?: Emit, signal?: AbortSignal): Promise<ChatResult>
  vision?(req: VisionRequest, model: string): Promise<{ text: string; model: string; usage?: TokenUsage }>
  embed?(input: string[], model: string): Promise<{ embeddings: number[][]; model: string; usage: TokenUsage }>
  generateImage?(req: ImageGenInput & { model: string }): Promise<ImageGenOutput>
  transcribe?(req: TranscribeInput & { model: string }): Promise<TranscribeOutput>
  speak?(req: SpeakInput & { model: string }): Promise<SpeakOutput>
  /** A cheap authenticated call (list models); never throws. */
  test(): Promise<TestResult>
}

export type CustomProviderFactory = (def: RegistryProviderDef, env?: NodeJS.ProcessEnv) => CustomProvider
