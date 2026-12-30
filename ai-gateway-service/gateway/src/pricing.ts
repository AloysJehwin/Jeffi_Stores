// Platform cost table (INR). Defaults here; override any cell with AI_PRICES_JSON, e.g.
//   {"google":{"gemini-3.1-flash-image":{"image":6}},"razer":{"*":{"image":0.4}}}
// Lookup: exact model -> longest model prefix -> provider '*' -> 0.
// USD list prices (Oct 2026) converted at the live USD→INR rate (src/fx.ts, refreshed every six hours; AI_USD_INR,
// default 84, until the first fetch or when no source answers). AI_PRICES_JSON cells are INR and stay as given.

import type { TokenUsage } from '../../sdk/types'

export type PriceUnit = 'image' | 'video_second' | 'token_1k_in' | 'token_1k_out' | 'token_1k_cache_read' | 'token_1k_cache_write'
  | 'audio_minute' | 'tts_1k_chars'
export type PriceCells = Partial<Record<PriceUnit, number>>
export type PriceTable = Record<string, Record<string, PriceCells>>

let USD = Number(process.env.AI_USD_INR) || 84
const usd = (n: number) => round(n * USD, 6)

// Razer box: ~350 W GPU at ~8 INR/kWh plus hardware amortisation (~1.2 lakh over 3 years).
// An image is ~10 s, a 1k-token generation ~3 s. Small but non-zero so Razer work is costed.
const RAZER_IMAGE_INR = 0.3
const RAZER_TOKEN_1K_INR = 0.02

// Anthropic list prices per MTok (Oct 2026): input / output / cache read / 5-min cache write.
const claude = (inp: number, out: number, read: number, write = inp * 1.25): PriceCells => ({
  token_1k_in: usd(inp / 1000), token_1k_out: usd(out / 1000),
  token_1k_cache_read: usd(read / 1000), token_1k_cache_write: usd(write / 1000),
})

// Azure OpenAI Global Standard retail per MTok: input / output / cached input (Azure OpenAI pricing page, Nov 2026;
// same list prices as OpenAI's for these models).
const gpt = (inp: number, out: number, read: number): PriceCells => ({
  token_1k_in: usd(inp / 1000), token_1k_out: usd(out / 1000), token_1k_cache_read: usd(read / 1000),
})
// gpt-image per 1024x1024 image by quality (low / medium / high); the provider prices 1536-wide sizes at 1.5x.
const gptImage = (low: number, medium: number, high: number): Record<string, PriceCells> => ({
  low: { image: usd(low) }, medium: { image: usd(medium) }, high: { image: usd(high) },
})
// Gemini Live: text per 1M tokens in / out (cache reads at 5%), audio per minute in / out (Google's per-minute list;
// $3 / $12 per 1M tokens at 25 a second where none is listed). `<model>:output` is the output audio's minute.
const liveRows = (model: string, textIn: number, textOut: number, audioInMin = 0.005, audioOutMin = 0.018): Record<string, PriceCells> => ({
  [model]: { token_1k_in: usd(textIn / 1000), token_1k_out: usd(textOut / 1000), token_1k_cache_read: usd(textIn * 0.05 / 1000), audio_minute: usd(audioInMin) },
  [`${model}:output`]: { audio_minute: usd(audioOutMin) },
})
const imageRows = (model: string, cells: Record<string, PriceCells>) =>
  Object.fromEntries(Object.entries(cells).map(([q, c]) => [`${model}:${q}`, c]))

const buildDefaults = (): PriceTable => ({
  anthropic: {
    'claude-opus-5-5': claude(4, 20, 0.2),
    'claude-sonnet-5-5': claude(2, 10, 0.1),
    // Prompts up to 100K tokens; longer prompts bill at $0.50 / $2.50.
    'claude-haiku-5-5': claude(0.1, 0.5, 0.01),
    'claude-opus-5': claude(5, 25, 0.5),
    'claude-opus-4-8': claude(5, 25, 0.5),
    'claude-sonnet-5': claude(2, 10, 0.2),
    '*': claude(2, 10, 0.2),
  },
  razer: {
    '*': { image: RAZER_IMAGE_INR, token_1k_in: RAZER_TOKEN_1K_INR, token_1k_out: RAZER_TOKEN_1K_INR },
  },
  ollama: {
    '*': { token_1k_in: RAZER_TOKEN_1K_INR, token_1k_out: RAZER_TOKEN_1K_INR },
    'nomic-embed-text': { token_1k_in: RAZER_TOKEN_1K_INR / 4, token_1k_out: 0 },
  },
  google: {
    'gemini-3.1-flash-image': { image: usd(0.067) },
    'gemini-3.1-flash-lite-image': { image: usd(0.0336) },
    'gemini-nano-banana-2.1': { image: usd(0.0336) },
    'gemini-3-pro-image': { image: usd(0.134) },
    'gemini-2.5-flash-image': { image: usd(0.039) },
    'imagen-4.0-generate-001': { image: usd(0.04) },
    'imagen-4.0-fast': { image: usd(0.02) },
    'imagen-4.0-ultra': { image: usd(0.06) },
    'imagen-3.0-generate-002': { image: usd(0.03) },
    'veo-3.1-generate-preview': { video_second: usd(0.40) },
    'veo-3.1-fast-generate-preview': { video_second: usd(0.10) },
    'veo-3.1-lite-generate-preview': { video_second: usd(0.05) },
    'veo-3.0-generate-001': { video_second: usd(0.40) },
    'veo-3.0-fast-generate-001': { video_second: usd(0.15) },
    'veo-2.0-generate-001': { video_second: usd(0.35) },
    ...liveRows('gemini-live-1', 0.75, 4.5),
    ...liveRows('gemini-4-live', 0.75, 4.5),
    // Legacy Flash Live; 3.1's text price is unpublished, 2.5's is used.
    ...liveRows('gemini-3.1-flash-live-preview', 0.5, 2, 0.0045),
    ...liveRows('gemini-2.5-flash-native-audio-preview-12-2025', 0.5, 2, 0.0045),
    '*': { image: usd(0.04), video_second: usd(0.40) },
  },
  replicate: {
    'black-forest-labs/flux-schnell': { image: usd(0.003) },
    'black-forest-labs/flux-dev': { image: usd(0.025) },
    'black-forest-labs/flux-1.1-pro': { image: usd(0.04) },
    // Background removal (transparent images), per image cut out.
    'bria/remove-background': { image: usd(0.018) },
    // Estimate: Replicate lists Wan 2.2 fast around $0.05 per output second at 480p.
    'wan-video/wan-2.2-t2v-fast': { video_second: usd(0.05) },
    'wan-video/wan-2.2-i2v-fast': { video_second: usd(0.05) },
    '*': { image: usd(0.03), video_second: usd(0.10) },
  },
  azure: {
    'gpt-5': gpt(1.25, 10, 0.125),
    'gpt-5-mini': gpt(0.25, 2, 0.025),
    'gpt-5-nano': gpt(0.05, 0.4, 0.005),
    'gpt-4.1': gpt(2, 8, 0.5),
    'gpt-4.1-mini': gpt(0.4, 1.6, 0.1),
    'gpt-4.1-nano': gpt(0.1, 0.4, 0.025),
    'gpt-4o': gpt(2.5, 10, 1.25),
    'gpt-4o-mini': gpt(0.15, 0.6, 0.075),
    // $0.02 / $0.13 per MTok of input.
    'text-embedding-3-small': { token_1k_in: usd(0.00002), token_1k_out: 0 },
    'text-embedding-3-large': { token_1k_in: usd(0.00013), token_1k_out: 0 },
    ...imageRows('gpt-image-1', gptImage(0.011, 0.042, 0.167)),
    ...imageRows('gpt-image-1-mini', gptImage(0.005, 0.011, 0.036)),
    // $30 per MTok of image output (Azure Global, Dec 2026).
    ...imageRows('gpt-image-2', gptImage(0.006, 0.053, 0.211)),
    // Sora 2, 720p: $0.10 per output second.
    'sora': { video_second: usd(0.10) },
    // Whisper $0.36/hour; gpt-4o(-mini)-transcribe about $0.006 / $0.003 per minute of audio.
    'whisper': { audio_minute: usd(0.006) },
    'gpt-4o-transcribe': { audio_minute: usd(0.006) },
    'gpt-4o-mini-transcribe': { audio_minute: usd(0.003) },
    // tts-1 $15, tts-1-hd $30 per 1M characters; gpt-4o-mini-tts about $0.015 per minute (~1k characters).
    'tts-1': { tts_1k_chars: usd(0.015) },
    'tts-1-hd': { tts_1k_chars: usd(0.03) },
    'gpt-4o-mini-tts': { tts_1k_chars: usd(0.015) },
    // Azure AI Speech, Standard: real-time speech to text $1 per audio hour; neural text to speech $15 per 1M characters.
    'azure-speech-stt': { audio_minute: usd(1 / 60) },
    'azure-speech-tts': { tts_1k_chars: usd(0.015) },
    '*': { ...gpt(0.4, 1.6, 0.1), image: usd(0.042), video_second: usd(0.10), audio_minute: usd(0.006), tts_1k_chars: usd(0.015) },
  },
  // Sarvam pay-as-you-go list prices, INR excluding GST (docs.sarvam.ai/api/getting-started/pricing, read 2026-11-26):
  // speech to text ₹0.49 per minute (billed per second, every Saaras model); Bulbul v3 ₹3.00 and v4 Flash ₹2.00 per
  // 1,000 characters.
  sarvam: {
    'saaras:v3': { audio_minute: 0.49 },
    'saaras:v4': { audio_minute: 0.49 },
    'bulbul:v3': { tts_1k_chars: 3 },
    'bulbul:v4-flash': { tts_1k_chars: 2 },
    '*': { audio_minute: 0.49, tts_1k_chars: 3 },
  },
})
export let DEFAULT_PRICES: PriceTable = buildDefaults()

let table: PriceTable | null = null
let overrides: string | undefined = process.env.AI_PRICES_JSON

// Controller-entered costs (ai_price_list cost_inr) for providers and models added in the registry. Kept as rows so a
// USD rebuild or a reload re-applies them; coded providers' own cells are never replaced.
export interface RegistryPriceRow { provider: string; model: string; unit_type: string; cost_inr: number }
const REGISTRY_UNITS = new Set<PriceUnit>(['token_1k_in', 'token_1k_out', 'image', 'video_second', 'audio_minute', 'tts_1k_chars'])
// Namespaces the gateway prices internally: never a custom slug's.
const CODED_PRICE_KEYS = new Set(['anthropic', 'razer', 'ollama', 'google', 'replicate', 'azure', 'sarvam', 'pexels', 'pixabay'])
let registryRows: RegistryPriceRow[] = []
let registryAdded: Record<string, Set<string>> = {}

/** `added`: models the registry added to a coded provider (priced only when the coded table has no exact row for them).
 *  Rows of any other provider are a custom slug's. */
export function setRegistryPrices(rows: RegistryPriceRow[], added: Record<string, Iterable<string>> = {}): void {
  registryRows = rows
  registryAdded = Object.fromEntries(Object.entries(added).map(([p, ms]) => [p, new Set(ms)]))
  if (table) loadPrices(overrides)
}

function applyRegistryPrices(out: PriceTable): void {
  for (const r of registryRows) {
    const unit = r.unit_type as PriceUnit
    const cost = Number(r.cost_inr)
    if (!REGISTRY_UNITS.has(unit) || !Number.isFinite(cost) || cost < 0) continue
    if (CODED_PRICE_KEYS.has(r.provider)) {
      if (!registryAdded[r.provider]?.has(r.model) || DEFAULT_PRICES[r.provider]?.[r.model]) continue
    }
    out[r.provider] ??= {}
    out[r.provider][r.model] = { ...(out[r.provider][r.model] || {}), [unit]: cost }
  }
}

export const usdInr = (): number => USD
/** Reprice every USD list price at a new USD→INR rate; the next lookup rebuilds the table with the same overrides. */
export function setUsdInr(rate: number): void {
  if (!(Number.isFinite(rate) && rate > 40 && rate < 250) || rate === USD) return
  USD = rate
  DEFAULT_PRICES = buildDefaults()
  if (table) loadPrices(overrides)
}

export function loadPrices(overridesJson: string | undefined = process.env.AI_PRICES_JSON): PriceTable {
  overrides = overridesJson
  const out: PriceTable = {}
  for (const [p, models] of Object.entries(DEFAULT_PRICES)) out[p] = Object.fromEntries(Object.entries(models).map(([m, c]) => [m, { ...c }]))
  applyRegistryPrices(out)
  if (overridesJson) {
    let o: PriceTable
    try { o = JSON.parse(overridesJson) } catch { throw new Error('AI_PRICES_JSON is not valid JSON') }
    for (const [p, models] of Object.entries(o || {})) {
      out[p] ??= {}
      for (const [m, cells] of Object.entries(models || {})) out[p][m] = { ...(out[p][m] || {}), ...cells }
    }
  }
  table = out
  return out
}

export function resetPrices(): void { table = null }

function cellsFor(provider: string, model: string): PriceCells {
  const t = table ?? loadPrices()
  const models = t[provider]
  if (!models) return {}
  if (models[model]) return { ...(models['*'] || {}), ...models[model] }
  const prefix = Object.keys(models).filter(k => k !== '*' && model.startsWith(k)).sort((a, b) => b.length - a.length)[0]
  return { ...(models['*'] || {}), ...(prefix ? models[prefix] : {}) }
}

/** The provider's priced models for a unit, in table order (no wildcard). */
export function pricedModels(provider: string, unit: PriceUnit): string[] {
  return Object.entries(DEFAULT_PRICES[provider] ?? {}).filter(([m, c]) => m !== '*' && c[unit] != null).map(([m]) => m)
}

/** Unit price in INR for one unit of `unit` (0 when unknown). */
export function unitPrice(provider: string, model: string, unit: PriceUnit): number {
  return cellsFor(provider, model)[unit] ?? 0
}

/** Total platform cost in INR for the given unit quantities (token units are in thousands). */
export function costFor(provider: string, model: string, units: PriceCells): number {
  let total = 0
  for (const [u, qty] of Object.entries(units) as [PriceUnit, number][]) {
    if (!qty) continue
    total += unitPrice(provider, model, u) * qty
  }
  return round(total)
}

/** Claude usage: prompt split into uncached, cache-write and cache-read tokens, each at its own price. */
export function anthropicUsage(model: string, u: { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }): Required<Omit<TokenUsage, 'units'>> {
  const n = (x: number | null | undefined) => Math.max(0, Math.floor(x || 0))
  const uncached = n(u.input_tokens), out = n(u.output_tokens), read = n(u.cache_read_input_tokens), write = n(u.cache_creation_input_tokens)
  const inPrice = unitPrice('anthropic', model, 'token_1k_in')
  const weight = (unit: PriceUnit) => (inPrice ? unitPrice('anthropic', model, unit) / inPrice : 0)
  return {
    promptTokens: uncached + read + write,
    completionTokens: out,
    cacheReadTokens: read,
    cacheWriteTokens: write,
    billedPromptTokens: Math.round(uncached + read * weight('token_1k_cache_read') + write * weight('token_1k_cache_write')),
    costInr: costFor('anthropic', model, {
      token_1k_in: uncached / 1000, token_1k_out: out / 1000,
      token_1k_cache_read: read / 1000, token_1k_cache_write: write / 1000,
    }),
  }
}

/** OpenAI-shaped usage (Azure): cached prompt tokens bill at the cache-read price, weighted into billedPromptTokens. */
export function openAiUsage(provider: string, model: string, u: { prompt_tokens?: number | null; completion_tokens?: number | null; prompt_tokens_details?: { cached_tokens?: number | null } | null } | null | undefined): TokenUsage {
  const n = (x: number | null | undefined) => Math.max(0, Math.floor(x || 0))
  const prompt = n(u?.prompt_tokens), out = n(u?.completion_tokens), read = Math.min(prompt, n(u?.prompt_tokens_details?.cached_tokens))
  const inPrice = unitPrice(provider, model, 'token_1k_in')
  const readPrice = unitPrice(provider, model, 'token_1k_cache_read') || inPrice
  const usage: TokenUsage = {
    promptTokens: prompt,
    completionTokens: out,
    costInr: costFor(provider, model, { token_1k_in: (prompt - read) / 1000, token_1k_out: out / 1000, token_1k_cache_read: read / 1000 }),
  }
  if (read) {
    usage.cacheReadTokens = read
    usage.billedPromptTokens = Math.round(prompt - read + (inPrice ? read * readPrice / inPrice : read))
  }
  return usage
}

/** Token usage block for chat/embed responses from Ollama's counters. */
export function tokenUsage(provider: string, model: string, promptTokens: number, completionTokens: number): { promptTokens: number; completionTokens: number; costInr: number } {
  const p = Math.max(0, Math.floor(promptTokens || 0))
  const c = Math.max(0, Math.floor(completionTokens || 0))
  return { promptTokens: p, completionTokens: c, costInr: costFor(provider, model, { token_1k_in: p / 1000, token_1k_out: c / 1000 }) }
}

export function round(n: number, dp = 4): number {
  const f = 10 ** dp
  return Math.round(n * f) / f
}
