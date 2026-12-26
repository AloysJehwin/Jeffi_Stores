import { countryInfo } from '@jeffi/i18n'
import { aiChat, type AiChatRequest, type AiChatResponse } from '@/lib/shared/ai-client'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { parseAiJson } from '@/lib/auth/ai-scope'
import { cleanAdText, enforceTexts } from '@/lib/google-ads/limits'
import { TEXT_LIMITS } from './creative-spec'
import { COPY_COUNTS, type MadsCopyContext, type MadsCopyResult } from './campaign-spec'
import { AD_CRAFT } from '@/lib/ai/copy-craft'

// "Write with AI" for a Meta ad: primary texts, headlines and descriptions, through the gateway.
// Primary text is kept to the length Meta shows before "See more".

const L = { message: TEXT_LIMITS.message.recommended, headline: TEXT_LIMITS.headline, description: TEXT_LIMITS.description }

/** Who the ads speak to: shoppers in the store's own country. */
async function shoppersIn(): Promise<string> {
  const { country } = await getStoreRegion().catch(() => INDIA_REGION)
  const name = countryInfo(country)?.english
  return name ? `shoppers in ${name}` : 'shoppers'
}

function systemPrompt(store: string, objective: MadsCopyContext['objective'], shoppers: string): string {
  return `You write Facebook and Instagram ad copy for ${store}, for ${shoppers}, in English.
The ad ${objective === 'OUTCOME_SALES' ? 'aims at purchases on the store website' : 'aims at visits to the store website'}.
Return ONLY valid JSON in this shape:
{"primaryTexts":["..."],"headlines":["..."],"descriptions":["..."]}
- primaryTexts: ${COPY_COUNTS.primaryTexts} different texts, each at most ${L.message} characters, one or two short sentences
- headlines: ${COPY_COUNTS.headlines} different headlines, each at most ${L.headline} characters
- descriptions: ${COPY_COUNTS.descriptions} different descriptions, each at most ${L.description} characters

RULES:
- Count characters, including spaces. Never exceed a limit; shorter is fine.
- No emojis, no hashtags, no words in ALL CAPS, no exclamation marks in headlines.
- Only use prices, discounts, delivery or return terms that are given to you. Never invent claims, awards or ratings.
- Do not address the reader's personal traits (age, health, finances) as Meta's ad policies forbid it.
- Vary the angle: product, benefit, trust (delivery, payment), call to action.
- Primary text opens with a hook in the first few words (a benefit, a relatable moment or a question), adds one concrete detail, and ends with a clear call to action.
- Headlines are short and benefit-led; descriptions add trust (delivery, payment) only from the facts given.

${AD_CRAFT}`
}

function userPrompt(ctx: MadsCopyContext): string {
  const lines = [
    ctx.productNames.length ? `Products: ${ctx.productNames.join('; ')}` : null,
    ctx.link ? `Landing page: ${ctx.link}` : null,
    ctx.facts.length ? `Store facts: ${ctx.facts.join('; ')}` : null,
    ctx.notes ? `Notes from the store: ${cleanAdText(ctx.notes).slice(0, 500)}` : null,
  ].filter(Boolean)
  return lines.length ? lines.join('\n') : 'Write general ads for the store.'
}

/** Enforce Meta's lengths on whatever the model returned. */
export function enforceMetaCopy(raw: Record<string, any> | null): MadsCopyResult {
  const r = raw ?? {}
  const p = enforceTexts(r.primaryTexts, L.message, { maxItems: COPY_COUNTS.primaryTexts })
  const h = enforceTexts(r.headlines, L.headline, { headline: true, maxItems: COPY_COUNTS.headlines })
  const d = enforceTexts(r.descriptions, L.description, { maxItems: COPY_COUNTS.descriptions })
  return { primaryTexts: p.kept, headlines: h.kept, descriptions: d.kept, dropped: p.dropped + h.dropped + d.dropped }
}

export async function writeMetaAdCopy(
  ctx: MadsCopyContext,
  ai: (req: AiChatRequest) => Promise<AiChatResponse> = aiChat
): Promise<MadsCopyResult> {
  const { storeDescriptorForPrompt } = await import('@/lib/catalog/brand')
  const res = await ai({
    modelHint: 'copy',
    jsonMode: true,
    temperature: 0.7,
    maxTokens: 900,
    messages: [
      { role: 'system', content: systemPrompt(await storeDescriptorForPrompt(), ctx.objective, await shoppersIn()) },
      { role: 'user', content: userPrompt(ctx) },
    ],
  })
  const parsed = parseAiJson<Record<string, any>>(String(res.content ?? '').trim())
  if (!parsed) throw new Error('The AI reply could not be read. Try again.')
  return enforceMetaCopy(parsed)
}
