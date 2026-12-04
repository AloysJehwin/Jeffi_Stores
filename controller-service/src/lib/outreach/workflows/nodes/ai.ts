import { ask, askStructured, asData, clip, DATA_RULE, metered, parseJsonObject, parseSchemaText } from './ai-util'
import { errText } from './shared'
import type { NodeResult } from '../types'
import type { NodeExecutor } from './types'

// AI helper nodes. Every call goes through the gateway (ai-util.ask); a gateway error takes the node's error exit (or
// "neutral" for sentiment), never a branch the text did not earn. The input text is wrapped as data in every prompt.

const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/
const fail = (e: unknown): NodeResult => ({ kind: 'next', port: 'error', output: { ok: false, error: typeof e === 'string' ? e : errText(e) } })
const noText: NodeResult = { kind: 'next', port: 'error', output: { ok: false, error: 'no_text' } }

const aiExtractRaw: NodeExecutor = {
  async execute(ctx) {
    const text = clip(ctx.config.text, 4000)
    const fields = [...new Set((Array.isArray(ctx.config.fields) ? ctx.config.fields : []).filter((f: unknown): f is string => typeof f === 'string').map((f: string) => f.trim()).filter((f: string) => VAR_NAME.test(f)))].slice(0, 12) as string[]
    if (!text) return noText
    const structured = parseSchemaText(ctx.config.schema)
    if (structured && 'error' in structured) return fail(structured.error)
    if (structured) {
      try {
        const r = await askStructured({
          system: `Extract the facts the schema asks for from the text.${ctx.config.instruction ? `\nHints: ${clip(ctx.config.instruction, 500)}` : ''}\n${DATA_RULE}\nNever guess: leave out or empty anything the text does not state.`,
          user: asData(text),
          maxTokens: 600,
          schema: structured.schema,
        })
        if (!r.ok) return { kind: 'next', port: 'invalid', output: { ok: false, error: 'invalid_output', errors: r.errors } }
        const data = r.value
        const top = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {}
        return { kind: 'next', port: 'ok', vars: top, output: { ok: true, data, fields: top, ...top } }
      } catch (e) {
        return fail(e)
      }
    }
    if (!fields.length) return { kind: 'next', port: 'error', output: { ok: false, error: 'no_fields' } }
    try {
      const answer = await ask({
        system: `Extract these fields from the text: ${fields.join(', ')}.${ctx.config.instruction ? `\nHints: ${clip(ctx.config.instruction, 500)}` : ''}\n${DATA_RULE}\nAnswer with one JSON object holding exactly those keys. Use an empty string for anything the text does not state; never guess.`,
        user: asData(text),
        maxTokens: 300,
        json: true,
      })
      const j = parseJsonObject(answer)
      if (!j) return fail('unreadable_answer')
      const values: Record<string, unknown> = {}
      for (const f of fields) {
        const v = j[f]
        values[f] = typeof v === 'string' ? v.trim().slice(0, 300) : typeof v === 'number' || typeof v === 'boolean' ? v : ''
      }
      return { kind: 'next', port: 'ok', vars: values, output: { ok: true, fields: values, ...values } }
    } catch (e) {
      return fail(e)
    }
  },
}

const STYLES: Record<string, string> = {
  short: 'in one or two sentences',
  bullets: 'as at most five short bullet points, each starting with "- "',
  detailed: 'as one short paragraph',
}

const aiSummarizeRaw: NodeExecutor = {
  async execute(ctx) {
    const text = clip(ctx.config.text, 6000)
    if (!text) return noText
    try {
      const summary = clip(
        await ask({
          system: `Summarize the text ${STYLES[String(ctx.config.style)] ?? STYLES.short}, in the language it is written in. Add nothing that is not in it. ${DATA_RULE}\nReply with the summary only.`,
          user: asData(text),
          maxTokens: 400,
          hint: 'agent',
        }),
        1500
      )
      return summary ? { kind: 'next', port: 'ok', output: { ok: true, summary } } : fail('empty_answer')
    } catch (e) {
      return fail(e)
    }
  },
}

const aiTranslateRaw: NodeExecutor = {
  async execute(ctx) {
    const text = clip(ctx.config.text, 3000)
    const language = clip(ctx.config.language, 40).replace(/[^\p{L}\p{M}\p{N} -]/gu, '')
    if (!text) return noText
    if (!language) return { kind: 'next', port: 'error', output: { ok: false, error: 'no_language' } }
    try {
      const out = clip(
        await ask({
          system: `Translate the text into ${language}. Keep names, numbers, links and line breaks as they are. ${DATA_RULE}\nReply with the translation only.`,
          user: asData(text),
          maxTokens: 800,
          hint: 'agent',
        }),
        3000
      )
      return out ? { kind: 'next', port: 'ok', output: { ok: true, text: out, language } } : fail('empty_answer')
    } catch (e) {
      return fail(e)
    }
  },
}

const SENTIMENTS = ['positive', 'neutral', 'negative'] as const

/** The sentiment an answer names; null unless exactly one is mentioned. */
export function pickSentiment(answer: string): (typeof SENTIMENTS)[number] | null {
  const a = answer.toLowerCase()
  const hits = SENTIMENTS.filter(s => new RegExp(`\\b${s}\\b`).test(a))
  return hits.length === 1 ? hits[0] : null
}

const aiSentimentRaw: NodeExecutor = {
  async execute(ctx) {
    const text = clip(ctx.config.text, 2000)
    if (!text) return { kind: 'next', port: 'neutral', output: { sentiment: 'neutral', reason: 'no_text' } }
    try {
      const answer = await ask({
        system: `Rate the mood of a customer's message as positive, neutral or negative.${ctx.config.instruction ? `\nHow to decide: ${clip(ctx.config.instruction, 500)}` : ''}\n${DATA_RULE}\nAnswer with one word: positive, neutral or negative. Use neutral when unsure.`,
        user: asData(text),
        maxTokens: 10,
      })
      const s = pickSentiment(answer) ?? 'neutral'
      return { kind: 'next', port: s, output: { sentiment: s } }
    } catch (e) {
      // An outage must not read as a happy or angry customer.
      return { kind: 'next', port: 'neutral', output: { sentiment: 'neutral', error: errText(e) } }
    }
  },
}

const aiGenerateRaw: NodeExecutor = {
  async execute(ctx) {
    const prompt = clip(ctx.config.prompt, 1500)
    if (!prompt) return { kind: 'next', port: 'error', output: { ok: false, error: 'no_prompt' } }
    const raw = Number(ctx.config.maxChars)
    const max = Number.isFinite(raw) ? Math.min(2000, Math.max(40, Math.round(raw))) : 400
    const context = clip(ctx.config.context, 4000)
    const structured = parseSchemaText(ctx.config.schema)
    if (structured && 'error' in structured) return fail(structured.error)
    if (structured) {
      try {
        const r = await askStructured({
          system: `You write content for a business to use with its customers. Follow the instruction. Use only facts given to you; never invent prices, dates or promises.${context ? ` ${DATA_RULE}` : ''}`,
          user: `Instruction: ${prompt}${context ? `\nFacts:\n${asData(context, 'facts')}` : ''}`,
          maxTokens: 800,
          schema: structured.schema,
          hint: 'copy',
          temperature: 0.4,
          noCache: true,
        })
        if (!r.ok) return { kind: 'next', port: 'invalid', output: { ok: false, error: 'invalid_output', errors: r.errors } }
        const data = r.value
        return { kind: 'next', port: 'ok', output: { ok: true, data, text: typeof data === 'string' ? data : JSON.stringify(data) } }
      } catch (e) {
        return fail(e)
      }
    }
    try {
      const out = clip(
        await ask({
          system: `You write text for a business to use with its customers. Follow the instruction, in plain text without markdown, at most ${max} characters. Use only facts given to you; never invent prices, dates or promises.${context ? ` ${DATA_RULE}` : ''}\nReply with the text only.`,
          user: `Instruction: ${prompt}${context ? `\nFacts:\n${asData(context, 'facts')}` : ''}`,
          maxTokens: Math.ceil(max / 2) + 50,
          hint: 'copy',
          temperature: 0.4,
          noCache: true,
        }),
        max
      )
      return out ? { kind: 'next', port: 'ok', output: { ok: true, text: out } } : fail('empty_answer')
    } catch (e) {
      return fail(e)
    }
  },
}

export const aiExtract = metered(aiExtractRaw)
export const aiSummarize = metered(aiSummarizeRaw)
export const aiTranslate = metered(aiTranslateRaw)
export const aiSentiment = metered(aiSentimentRaw)
export const aiGenerate = metered(aiGenerateRaw)
