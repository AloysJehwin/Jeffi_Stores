import { aiChat, AiClientError } from '@/lib/shared/ai-client'

// Campaign AI calls that answer with one JSON object: the store admin's campaign copy and ecom's copy, subject lines
// and audiences. Every call goes through the AI gateway client.

/** The model's JSON, tolerating markdown fences and leading prose; null when nothing parses. */
export function parseAiJson<T = Record<string, unknown>>(text: string): T | null {
  try {
    return JSON.parse(text)
  } catch {
    const match = text
      .replace(/^```[\w]*\n?/, '')
      .replace(/\n?```$/, '')
      .match(/\{[\s\S]*\}/)
    if (!match) return null
    try {
      return JSON.parse(match[0])
    } catch {
      return null
    }
  }
}

export interface AiJsonRequest<T> {
  system: string
  user: string
  /** Billing feature key. */
  feature: string
  /** True when the parsed answer has what the caller needs; anything else is asked again. */
  accept: (candidate: T) => boolean
  attempts?: number
  temperature?: number
  maxTokens?: number
}

export type AiJsonResult<T> = { ok: true; value: T } | { ok: false; error: string }

// The fast model occasionally returns an empty {} quickly, so it is asked again; a transport error is not retried.
export async function generateAiJson<T = Record<string, unknown>>(r: AiJsonRequest<T>): Promise<AiJsonResult<T>> {
  let lastError = 'AI response missing required fields'
  for (let attempt = 0; attempt < (r.attempts ?? 3); attempt++) {
    let text = ''
    try {
      const res = await aiChat({
        feature: r.feature,
        modelHint: 'fast',
        jsonMode: true,
        temperature: r.temperature ?? 0.6,
        maxTokens: r.maxTokens ?? 2000,
        noCache: true,
        messages: [
          { role: 'system', content: r.system },
          { role: 'user', content: r.user },
        ],
      })
      text = res.content
    } catch (err) {
      return { ok: false, error: err instanceof AiClientError ? err.message : 'AI request failed' }
    }
    const candidate = parseAiJson<T>(text)
    if (candidate && r.accept(candidate)) return { ok: true, value: candidate }
    lastError = candidate ? 'AI response missing required fields' : 'Failed to parse AI response'
  }
  return { ok: false, error: lastError }
}
