// A live session's usage: Google's usageMetadata summed per message (its docs don't say whether a message is per turn
// or a running total; per message is assumed), priced as text tokens and audio minutes at 25 tokens a second.

import type { LiveUsage, LiveUsageUnit } from '../../../sdk/types'
import { round, unitPrice } from '../pricing'
import type { UsageMetadata } from './google'

export const AUDIO_TOKENS_PER_SECOND = 25
/** Google's implicit cache bills at 5% of the input price on its Live models; the price table can say otherwise. */
const DEFAULT_CACHE_WEIGHT = 0.05

type Details = { modality?: string; tokenCount?: number }[] | undefined
const n = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0)
function split(d: Details): { audio: number; text: number } | null {
  if (!Array.isArray(d) || !d.length) return null
  let audio = 0, text = 0
  for (const x of d) {
    if (String(x?.modality).toUpperCase() === 'AUDIO') audio += n(x?.tokenCount)
    else text += n(x?.tokenCount)
  }
  return { audio, text }
}

export class LiveMeter {
  private textIn = 0
  private audioIn = 0
  private cachedText = 0
  private cachedAudio = 0
  private textOut = 0
  private audioOut = 0
  private thoughts = 0
  // Tokens from messages without a modality breakdown, split against the audio the gateway counted.
  private unsplitIn = 0
  private unsplitOut = 0
  private pcmIn = 0
  private pcmOut = 0

  constructor(readonly provider: string, readonly model: string, private readonly inputRate: number, private readonly outputRate: number) {}

  /** PCM16 mono bytes the client sent (counted seconds, the fallback when Google gives no breakdown). */
  audioInBytes(bytes: number): void { this.pcmIn += bytes }
  audioOutBytes(bytes: number): void { this.pcmOut += bytes }

  add(u: UsageMetadata): void {
    const cached = n(u.cachedContentTokenCount)
    const prompt = split(u.promptTokensDetails)
    const cache = split(u.cacheTokensDetails)
    if (prompt) {
      const ca = cache?.audio ?? 0
      const ct = cache ? cache.text : Math.max(0, cached - ca)
      this.audioIn += Math.max(0, prompt.audio - ca)
      this.textIn += Math.max(0, prompt.text - ct)
      this.cachedAudio += ca
      this.cachedText += ct
    } else {
      this.unsplitIn += Math.max(0, n(u.promptTokenCount) - cached)
      this.cachedText += cached
    }
    this.textIn += n(u.toolUsePromptTokenCount)
    this.thoughts += n(u.thoughtsTokenCount)
    const resp = split(u.responseTokensDetails)
    if (resp) { this.audioOut += resp.audio; this.textOut += resp.text }
    else this.unsplitOut += n(u.responseTokenCount)
  }

  seconds(): { in: number; out: number } {
    return { in: round(this.pcmIn / 2 / this.inputRate, 3), out: round(this.pcmOut / 2 / this.outputRate, 3) }
  }

  usage(): LiveUsage {
    const sec = this.seconds()
    const estIn = Math.min(this.unsplitIn, Math.max(0, Math.round(sec.in * AUDIO_TOKENS_PER_SECOND) - this.audioIn))
    const estOut = Math.min(this.unsplitOut, Math.max(0, Math.round(sec.out * AUDIO_TOKENS_PER_SECOND) - this.audioOut))
    const audioIn = this.audioIn + estIn
    const audioOut = this.audioOut + estOut
    const textIn = this.textIn + this.unsplitIn - estIn
    const textOut = this.textOut + this.unsplitOut - estOut
    const inPrice = unitPrice(this.provider, this.model, 'token_1k_in')
    const readPrice = unitPrice(this.provider, this.model, 'token_1k_cache_read')
    const w = inPrice && readPrice ? readPrice / inPrice : DEFAULT_CACHE_WEIGHT
    const perMinute = AUDIO_TOKENS_PER_SECOND * 60
    const units: LiveUsageUnit[] = [
      { capability: 'text', type: 'token_1k_in', qty: round((textIn + this.cachedText * w) / 1000, 6) },
      { capability: 'text', type: 'token_1k_out', qty: round((textOut + this.thoughts) / 1000, 6) },
      { capability: 'audio', type: 'audio_minute', qty: round((audioIn + this.cachedAudio * w) / perMinute, 6) },
      { capability: 'audio', type: 'audio_minute', qty: round(audioOut / perMinute, 6), model: `${this.model}:output` },
    ]
    const costInr = round(
      units[0].qty * inPrice
      + units[1].qty * unitPrice(this.provider, this.model, 'token_1k_out')
      + units[2].qty * unitPrice(this.provider, this.model, 'audio_minute')
      + units[3].qty * unitPrice(this.provider, `${this.model}:output`, 'audio_minute'),
      4,
    )
    return {
      provider: this.provider,
      model: this.model,
      tokens: { textIn, audioIn, cachedIn: this.cachedText + this.cachedAudio, textOut, audioOut, thoughts: this.thoughts },
      audioSeconds: sec,
      units,
      costInr,
    }
  }
}
