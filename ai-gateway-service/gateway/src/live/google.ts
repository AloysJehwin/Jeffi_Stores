// Google's Live API (BidiGenerateContent) as the gateway speaks it: the models offered, the setup message built from
// the client's `start`, the client's input in Google's shape, and Google's messages read back as events.

import type { LiveStart, LiveTool } from '../../../sdk/types'
import { options, type ModelList } from '../models'

export const LIVE_PROVIDER_ORDER = ['google'] as const
const GOOGLE_LIVE_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
const DEFAULT_MODELS = ['gemini-4-live', 'gemini-live-1', 'gemini-3.1-flash-live-preview', 'gemini-2.5-flash-native-audio-preview-12-2025']
export const LIVE_OUTPUT_RATE = 24_000

/** AI_LIVE_PROVIDERS, default google: the providers a live session may use, in order. */
export function liveOrder(raw = process.env.AI_LIVE_PROVIDERS): string[] {
  const list = (raw || '').split(',').map(s => s.trim()).filter(p => (LIVE_PROVIDER_ORDER as readonly string[]).includes(p))
  return list.length ? [...new Set(list)] : [...LIVE_PROVIDER_ORDER]
}

/** AI_GOOGLE_LIVE_MODELS: the Live models offered, the first is the default. */
export function liveModels(provider: string, raw = process.env.AI_GOOGLE_LIVE_MODELS): ModelList | null {
  if (provider !== 'google') return null
  const ids = (raw || '').split(',').map(s => s.trim()).filter(Boolean)
  const list = ids.length ? ids : DEFAULT_MODELS
  return { models: options(list, list[0]) }
}

/** Google's endpoint with the key (gateway to Google only); AI_LIVE_UPSTREAM_URL points tests at a fake. */
export function upstreamUrl(apiKey: string, base = process.env.AI_LIVE_UPSTREAM_URL || GOOGLE_LIVE_URL): string {
  const u = new URL(base)
  if (apiKey) u.searchParams.set('key', apiKey)
  return u.toString()
}

// Live takes bare codes for Indian languages and en-IN for English.
const LANG = /^[a-z]{2,3}(-[A-Z]{2})?$/
export function liveLanguage(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw) return undefined
  if (!LANG.test(raw)) throw new Error(`language must be a code like hi or en-IN, got ${raw.slice(0, 20)}`)
  return raw.startsWith('en') ? (raw === 'en' ? 'en-IN' : raw) : raw.split('-')[0]
}

// Google's Schema is an OpenAPI subset with upper-case types: keep what it reads, drop the rest.
const SCHEMA_KEYS = new Set(['type', 'format', 'description', 'nullable', 'enum', 'items', 'properties', 'required', 'minItems', 'maxItems',
  'minimum', 'maximum', 'minLength', 'maxLength', 'pattern', 'anyOf', 'title', 'default'])
export function toGoogleSchema(s: unknown): unknown {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return s
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(s as Record<string, unknown>)) {
    if (!SCHEMA_KEYS.has(k)) continue
    if (k === 'type') {
      const t = Array.isArray(v) ? v.find(x => x !== 'null') : v
      if (Array.isArray(v) && v.includes('null')) out.nullable = true
      out.type = typeof t === 'string' ? t.toUpperCase() : t
    } else if (k === 'properties' && v && typeof v === 'object') {
      out.properties = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([n, p]) => [n, toGoogleSchema(p)]))
    } else if (k === 'items') out.items = toGoogleSchema(v)
    else if (k === 'anyOf' && Array.isArray(v)) out.anyOf = v.map(toGoogleSchema)
    else out[k] = v
  }
  return out
}

export interface StartOptions {
  instructions?: string
  tools: LiveTool[]
  voice?: string
  language?: string
  inputRate: number
  transcribe: boolean
  maxSeconds: number
  vad?: LiveStart['vad']
  thinking?: LiveStart['thinking']
}

const VOICE = /^[A-Za-z0-9_.-]{1,64}$/
const TOOL_NAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/

/** Validates the client's `start`; throws with a message for the client on a bad one. */
export function parseStart(raw: Record<string, unknown>, maxSecondsCap: number): StartOptions {
  const instructions = raw.instructions == null ? undefined : String(raw.instructions)
  if (instructions && instructions.length > 100_000) throw new Error('instructions longer than 100,000 characters')
  const tools: LiveTool[] = []
  if (raw.tools != null) {
    if (!Array.isArray(raw.tools) || raw.tools.length > 64) throw new Error('tools must be an array of at most 64')
    for (const t of raw.tools as Record<string, unknown>[]) {
      if (!t || typeof t.name !== 'string' || !TOOL_NAME.test(t.name)) throw new Error('each tool needs a name of letters, digits and _ . -')
      tools.push({ name: t.name, description: typeof t.description === 'string' ? t.description.slice(0, 2000) : undefined, parameters: t.parameters as Record<string, unknown> | undefined, ...(t.behavior === 'NON_BLOCKING' ? { behavior: t.behavior } : {}) })
    }
  }
  if (raw.voice != null && (typeof raw.voice !== 'string' || !VOICE.test(raw.voice))) throw new Error('voice must be a voice name')
  const inputRate = raw.inputRate == null ? 16_000 : Number(raw.inputRate)
  if (!Number.isInteger(inputRate) || inputRate < 8000 || inputRate > 48_000) throw new Error('inputRate must be 8000..48000')
  const want = raw.maxSeconds == null ? maxSecondsCap : Number(raw.maxSeconds)
  if (!Number.isFinite(want) || want <= 0) throw new Error('maxSeconds must be a positive number')
  const thinking = raw.thinking == null ? undefined : String(raw.thinking)
  if (thinking && !['minimal', 'low', 'medium', 'high'].includes(thinking)) throw new Error('thinking must be minimal, low, medium or high')
  const vad = raw.vad && typeof raw.vad === 'object' ? raw.vad as LiveStart['vad'] : undefined
  return {
    instructions, tools, voice: raw.voice as string | undefined, language: liveLanguage(raw.language), inputRate,
    transcribe: raw.transcribe !== false, maxSeconds: Math.min(want, maxSecondsCap), vad, thinking: thinking as LiveStart['thinking'],
  }
}

const ms = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : undefined)
const sens = (v: unknown, kind: 'START' | 'END') => (v === 'high' || v === 'low' ? `${kind}_SENSITIVITY_${v.toUpperCase()}` : undefined)

/** Google's `setup` message; `handle` resumes an earlier session. */
export function setupMessage(model: string, o: StartOptions, handle?: string): Record<string, unknown> {
  const speech: Record<string, unknown> = {}
  if (o.voice) speech.voiceConfig = { prebuiltVoiceConfig: { voiceName: o.voice } }
  if (o.language) speech.languageCode = o.language
  const generationConfig: Record<string, unknown> = { responseModalities: ['AUDIO'] }
  if (Object.keys(speech).length) generationConfig.speechConfig = speech
  if (o.thinking) generationConfig.thinkingConfig = { thinkingLevel: o.thinking.toUpperCase() }
  const detection: Record<string, unknown> = {}
  if (o.vad?.disabled) detection.disabled = true
  const start = sens(o.vad?.startSensitivity, 'START'), end = sens(o.vad?.endSensitivity, 'END')
  if (start) detection.startOfSpeechSensitivity = start
  if (end) detection.endOfSpeechSensitivity = end
  if (ms(o.vad?.prefixMs) != null) detection.prefixPaddingMs = ms(o.vad?.prefixMs)
  if (ms(o.vad?.silenceMs) != null) detection.silenceDurationMs = ms(o.vad?.silenceMs)
  const setup: Record<string, unknown> = {
    model: `models/${model}`,
    generationConfig,
    // Lifts Google's 15-minute limit on audio sessions; the handle lets the gateway reconnect.
    contextWindowCompression: { slidingWindow: {} },
    sessionResumption: handle ? { handle } : {},
  }
  if (o.instructions) setup.systemInstruction = { parts: [{ text: o.instructions }] }
  if (o.tools.length) {
    setup.tools = [{ functionDeclarations: o.tools.map(t => ({ name: t.name, ...(t.description ? { description: t.description } : {}), ...(t.behavior ? { behavior: t.behavior } : {}), ...(t.parameters ? { parameters: toGoogleSchema(t.parameters) } : {}) })) }]
  }
  if (Object.keys(detection).length) setup.realtimeInputConfig = { automaticActivityDetection: detection }
  if (o.transcribe) { setup.inputAudioTranscription = {}; setup.outputAudioTranscription = {} }
  return { setup }
}

export const audioInput = (pcm: Buffer, rate: number) => ({ realtimeInput: { audio: { data: pcm.toString('base64'), mimeType: `audio/pcm;rate=${rate}` } } })
export const textInput = (text: string) => ({ realtimeInput: { text } })
export const audioStreamEnd = () => ({ realtimeInput: { audioStreamEnd: true } })

/** Google wants an object back from a function; anything else is wrapped as `{ result }`. */
export function toolResponse(id: string, name: string, result: unknown, scheduling?: string): Record<string, unknown> {
  const response = result && typeof result === 'object' && !Array.isArray(result) ? result : { result }
  const r: Record<string, unknown> = { id, name, response }
  if (scheduling === 'INTERRUPT' || scheduling === 'WHEN_IDLE' || scheduling === 'SILENT') r.scheduling = scheduling
  return { toolResponse: { functionResponses: [r] } }
}

export interface UsageMetadata {
  promptTokenCount?: number
  cachedContentTokenCount?: number
  responseTokenCount?: number
  toolUsePromptTokenCount?: number
  thoughtsTokenCount?: number
  totalTokenCount?: number
  promptTokensDetails?: { modality?: string; tokenCount?: number }[]
  cacheTokensDetails?: { modality?: string; tokenCount?: number }[]
  responseTokensDetails?: { modality?: string; tokenCount?: number }[]
}

export type UpstreamEvent =
  | { kind: 'setup_complete' }
  | { kind: 'audio'; pcm: Buffer }
  | { kind: 'transcript'; role: 'user' | 'assistant'; text: string }
  | { kind: 'tool_call'; calls: { id: string; name: string; args: Record<string, unknown> }[] }
  | { kind: 'tool_cancel'; ids: string[] }
  | { kind: 'interrupted' }
  | { kind: 'turn_complete' }
  | { kind: 'go_away'; timeLeftMs: number }
  | { kind: 'resumption'; handle: string }
  | { kind: 'usage'; usage: UsageMetadata }

const durationMs = (v: unknown) => {
  const m = typeof v === 'string' ? /^(\d+(?:\.\d+)?)s$/.exec(v) : null
  return m ? Math.round(Number(m[1]) * 1000) : 0
}

/** One Google message as events, in the order they should reach the client. Unknown parts are skipped. */
export function readUpstream(msg: Record<string, any>): UpstreamEvent[] {
  const out: UpstreamEvent[] = []
  if (msg.setupComplete) out.push({ kind: 'setup_complete' })
  const sc = msg.serverContent
  if (sc) {
    if (sc.interrupted) out.push({ kind: 'interrupted' })
    if (sc.inputTranscription?.text) out.push({ kind: 'transcript', role: 'user', text: String(sc.inputTranscription.text) })
    for (const part of sc.modelTurn?.parts ?? []) {
      const d = part?.inlineData
      if (d?.data && String(d.mimeType || '').startsWith('audio/pcm')) out.push({ kind: 'audio', pcm: Buffer.from(String(d.data), 'base64') })
    }
    if (sc.outputTranscription?.text) out.push({ kind: 'transcript', role: 'assistant', text: String(sc.outputTranscription.text) })
    if (sc.turnComplete) out.push({ kind: 'turn_complete' })
  }
  if (Array.isArray(msg.toolCall?.functionCalls)) {
    out.push({ kind: 'tool_call', calls: msg.toolCall.functionCalls.map((c: any) => ({ id: String(c.id ?? ''), name: String(c.name ?? ''), args: c.args && typeof c.args === 'object' ? c.args : {} })) })
  }
  if (Array.isArray(msg.toolCallCancellation?.ids)) out.push({ kind: 'tool_cancel', ids: msg.toolCallCancellation.ids.map(String) })
  if (msg.sessionResumptionUpdate?.resumable && msg.sessionResumptionUpdate.newHandle) out.push({ kind: 'resumption', handle: String(msg.sessionResumptionUpdate.newHandle) })
  if (msg.goAway) out.push({ kind: 'go_away', timeLeftMs: durationMs(msg.goAway.timeLeft) })
  if (msg.usageMetadata) out.push({ kind: 'usage', usage: msg.usageMetadata })
  return out
}

/** Google's close as the gateway's code: refused model/voice/language → 4409, quota → 4429, the rest → 4502. */
export function upstreamCloseCode(code: number, reason: string): { code: number; name: string } {
  if (code === 1007 || (code === 1008 && !/inactiv|idle|timeout/i.test(reason))) return { code: 4409, name: 'provider_inactive' }
  if (/429|quota|RESOURCE_EXHAUSTED|rate/i.test(reason)) return { code: 4429, name: 'upstream_rate_limited' }
  return { code: 4502, name: 'upstream_error' }
}
