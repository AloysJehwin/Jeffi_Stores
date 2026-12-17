import { z } from 'zod'
import { aiChat, type AiChatRequest, type AiChatResponse } from '@/lib/shared/ai-client'
import { parseAiJson } from '@/lib/auth/ai-scope'
import { COPY_KINDS, writeAdCopy, type CopyContext, type CopyResult, type CopyVoice } from '@/lib/google-ads/ad-copy'
import { MATCH_TYPES, type KeywordSpec } from '@/lib/google-ads/campaign-spec'
import { cleanKeyword, keywordProblem } from '@/lib/google-ads/limits'
import { platformBrandName } from '@/lib/catalog/brand'

// AI help for ecom's campaigns, all through the AI gateway (aiChat) under the platform's own cache and the
// ecom_ads_ai feature: ad copy, keywords, search themes, a budget suggestion and insights on the live report.

export const ECOM_ADS_FEATURE = 'ecom_ads_ai'
const REQUEST = { feature: ECOM_ADS_FEATURE, cacheNamespace: 'platform' } as const

type Ai = (req: AiChatRequest) => Promise<AiChatResponse>

export function ecomVoice(brand = platformBrandName()): CopyVoice {
  return {
    advertiser: `${brand}, a platform where Indian businesses run their own online store, GST billing, stock and Amazon/Flipkart selling`,
    audience: 'small business owners, shopkeepers and online sellers in India',
    angles: 'own online store, sell on marketplaces, GST billing, one dashboard, no platform fee on the Basic plan, Showcase website free for the first month (no other free trial), call to sign up',
  }
}

export const AiRequestSchema = z.discriminatedUnion('task', [
  z.object({
    task: z.literal('copy'),
    kind: z.enum(COPY_KINDS),
    context: z.object({
      keywords: z.array(z.string().max(80)).max(30).optional(),
      finalUrl: z.string().max(1000).nullable().optional(),
      notes: z.string().max(1000).nullable().optional(),
      links: z.array(z.object({ name: z.string().max(80), url: z.string().max(1000) })).max(10).optional(),
    }),
  }),
  z.object({ task: z.literal('keywords'), theme: z.string().trim().min(2).max(300), existing: z.array(z.string().max(80)).max(200).default([]) }),
  z.object({ task: z.literal('themes'), theme: z.string().trim().min(2).max(300) }),
  z.object({
    task: z.literal('budget'),
    type: z.enum(['SEARCH', 'PERFORMANCE_MAX', 'DEMAND_GEN']),
    goal: z.string().trim().max(300).default(''),
    keywords: z.array(z.object({ text: z.string().max(80), avgMonthlySearches: z.number().nullable().optional(), highCpc: z.number().nullable().optional() })).max(50).default([]),
  }),
  z.object({ task: z.literal('insights') }),
])
export type AiRequest = z.infer<typeof AiRequestSchema>

async function askJson<T>(ai: Ai, system: string, user: string, maxTokens = 900): Promise<T> {
  const res = await ai({ ...REQUEST, modelHint: 'copy', jsonMode: true, temperature: 0.5, maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
  const parsed = parseAiJson<T>(String(res.content ?? '').trim())
  if (!parsed) throw new Error('The AI reply could not be read. Try again.')
  return parsed
}

export function ecomAdCopy(kind: (typeof COPY_KINDS)[number], ctx: CopyContext, ai: Ai = aiChat): Promise<CopyResult> {
  return writeAdCopy(kind, ctx, ai, { voice: ecomVoice(), request: REQUEST })
}

const SYSTEM_BASE = () => {
  const v = ecomVoice()
  return `You plan Google Ads for ${v.advertiser}. The buyers are ${v.audience}. Never invent prices, awards or claims.`
}

function cleanKeywords(list: unknown, max: number, skip: Set<string>): KeywordSpec[] {
  const out: KeywordSpec[] = []
  for (const k of Array.isArray(list) ? list : []) {
    const text = cleanKeyword(String(k?.text ?? k ?? ''))
    const matchType = (MATCH_TYPES as readonly string[]).includes(k?.matchType) ? (k.matchType as KeywordSpec['matchType']) : 'PHRASE'
    if (!text || keywordProblem(text) || skip.has(text)) continue
    skip.add(text)
    out.push({ text, matchType })
    if (out.length >= max) break
  }
  return out
}

export async function ecomKeywordsAi(theme: string, existing: string[], ai: Ai = aiChat) {
  const raw = await askJson<{ keywords?: unknown; negatives?: unknown }>(
    ai,
    `${SYSTEM_BASE()}
Return ONLY JSON: {"keywords":[{"text":"...","matchType":"EXACT|PHRASE|BROAD"}],"negatives":[{"text":"...","matchType":"PHRASE"}]}
- keywords: 20 searches a merchant would type when looking for this (buyer intent, India), mostly EXACT and PHRASE, at most 6 words
- negatives: 15 searches that waste money (jobs, courses, logins, free downloads, consumers shopping for products)`,
    `Theme: ${theme}${existing.length ? `\nAlready used: ${existing.slice(0, 60).join(', ')}` : ''}`
  )
  const seen = new Set(existing.map(cleanKeyword))
  return { keywords: cleanKeywords(raw.keywords, 30, seen), negatives: cleanKeywords(raw.negatives, 30, new Set()) }
}

export async function ecomThemesAi(theme: string, ai: Ai = aiChat) {
  const raw = await askJson<{ searchThemes?: unknown; audiences?: unknown }>(
    ai,
    `${SYSTEM_BASE()}
Return ONLY JSON: {"searchThemes":["..."],"audiences":[{"name":"...","description":"..."}]}
- searchThemes: 15 short phrases (at most 80 characters) merchants search for, used as Performance Max search themes
- audiences: 4 merchant segments worth a separate asset group, each with one sentence on what they need`,
    `Theme: ${theme}`
  )
  const themes = [...new Set((Array.isArray(raw.searchThemes) ? raw.searchThemes : []).map(t => String(t ?? '').trim().slice(0, 80)).filter(Boolean))].slice(0, 25)
  const audiences = (Array.isArray(raw.audiences) ? raw.audiences : [])
    .map((a: any) => ({ name: String(a?.name ?? '').trim().slice(0, 60), description: String(a?.description ?? '').trim().slice(0, 300) }))
    .filter(a => a.name)
    .slice(0, 6)
  return { searchThemes: themes, audiences }
}

export async function ecomBudgetAi(
  input: { type: 'SEARCH' | 'PERFORMANCE_MAX' | 'DEMAND_GEN'; goal: string; keywords: { text: string; avgMonthlySearches?: number | null; highCpc?: number | null }[] },
  ai: Ai = aiChat
) {
  const raw = await askJson<{ dailyBudget?: unknown; low?: unknown; high?: unknown; reason?: unknown }>(
    ai,
    `${SYSTEM_BASE()}
Return ONLY JSON: {"dailyBudget":number,"low":number,"high":number,"reason":"..."}
- amounts are INR per day for one new campaign that is still learning; reason is two short sentences
- Performance Max needs enough budget to learn; Search needs about ten clicks a day at the keywords' cost per click
- DEMAND_GEN is a YouTube video ad: at least 500 a day (Google's minimum), enough for a few thousand views`,
    `Campaign type: ${input.type}\nGoal: ${input.goal || 'merchant sign-ups'}\n${
      input.keywords.length
        ? `Keywords (monthly searches, top-of-page CPC INR):\n${input.keywords.slice(0, 30).map(k => `- ${k.text}: ${k.avgMonthlySearches ?? '?'} / ${k.highCpc ?? '?'}`).join('\n')}`
        : 'No keyword data.'
    }`,
    400
  )
  const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null)
  const dailyBudget = num(raw.dailyBudget)
  if (!dailyBudget) throw new Error('The AI did not suggest a budget. Try again.')
  return { dailyBudget, low: num(raw.low), high: num(raw.high), reason: String(raw.reason ?? '').slice(0, 500) }
}

export interface InsightInput {
  kpis: Record<string, unknown>
  previousKpis: Record<string, unknown>
  costPerSignup: number | null
  campaigns: { name: string; status: string | null; cost: number; clicks: number; conversions: number; budget: number | null }[]
  searchTerms: { term: string; cost: number; clicks: number; conversions: number }[]
}

export async function ecomInsightsAi(data: InsightInput, ai: Ai = aiChat) {
  const raw = await askJson<{ insights?: unknown }>(
    ai,
    `${SYSTEM_BASE()}
You read the account's report and say what to do next.
Return ONLY JSON: {"insights":[{"title":"...","detail":"...","action":"..."}]}
- 3 to 6 insights, most valuable first; title at most 60 characters, detail and action one sentence each
- use only the numbers given; say so when there is too little data`,
    JSON.stringify({
      ...data,
      campaigns: data.campaigns.slice(0, 20),
      searchTerms: data.searchTerms.slice(0, 40),
    }).slice(0, 12_000),
    900
  )
  return {
    insights: (Array.isArray(raw.insights) ? raw.insights : [])
      .map((i: any) => ({ title: String(i?.title ?? '').slice(0, 80), detail: String(i?.detail ?? '').slice(0, 400), action: String(i?.action ?? '').slice(0, 300) }))
      .filter(i => i.title)
      .slice(0, 6),
  }
}
