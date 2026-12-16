import { aiChat } from '@/lib/shared/ai-client'
import { AI_ADMIN_SCOPE } from '@/lib/auth/ai-scope'
import { parseHashtags } from './hashtags'
import { COPY_CRAFT } from '@/lib/ai/copy-craft'

// AI post ideas (the composer's "Ideas", and each run of an AI recurring post), through the gateway.

export interface PostIdea {
  caption: string
  hashtags: string[]
}

export const ECOM_SOCIAL_ABOUT =
  'Jeffi Stores (ecom.jeffistores.in), which sells online store software to sellers in India: store plans, apps and business services'

/** Who is posting, for the prompt: ecom, or the current store. */
export async function socialAbout(ecom: boolean): Promise<string> {
  if (ecom) return ECOM_SOCIAL_ABOUT
  const { storeDescriptorForPrompt } = await import('@/lib/catalog/brand')
  return `${await storeDescriptorForPrompt()}, a store in India`
}

export function parseIdeas(raw: string): PostIdea[] {
  const body = raw.replace(/^```\w*\n?|\n?```$/g, '')
  try {
    const j = JSON.parse(body.match(/\{[\s\S]*\}/)?.[0] ?? body)
    if (!Array.isArray(j?.ideas)) return []
    return j.ideas
      .map((i: any) => ({
        caption: String(i?.caption ?? '').trim().slice(0, 2000),
        hashtags: parseHashtags(JSON.stringify({ hashtags: Array.isArray(i?.hashtags) ? i.hashtags : [] })).slice(0, 15),
      }))
      .filter((i: PostIdea) => i.caption)
  } catch {
    return []
  }
}

export async function suggestPostIdeas(opts: { about: string; subject?: string | null; brief?: string | null; count?: number }): Promise<PostIdea[]> {
  const { currentTenantPlanGate } = await import('@/lib/auth/plan-gate')
  if (!(await currentTenantPlanGate(AI_ADMIN_SCOPE)).allowed) throw Object.assign(new Error('AI suggestions need a plan with AI'), { status: 403 })
  const count = Math.min(Math.max(opts.count ?? 3, 1), 6)
  const r = await aiChat({
    feature: 'social_caption',
    modelHint: 'email',
    jsonMode: true,
    temperature: 0.8,
    maxTokens: 300 * count,
    messages: [
      {
        role: 'system',
        content: `You plan social media posts for ${opts.about}.
Return ONLY valid JSON: {"ideas":[{"caption":"...","hashtags":["word", ...]}]}
RULES:
- ${count} ideas, each a different angle (benefit, how-to, question, offer, story).
- Caption: 1-3 short sentences, friendly and direct, no markdown, no hashtags in it.
- 8-12 hashtags each, one word, letters and digits only, no # sign.
- Only claims the subject and brief support; no invented prices or numbers.
- Each caption opens with a scroll-stopping hook and ends with a soft call to action.

${COPY_CRAFT}`,
      },
      { role: 'user', content: [opts.subject ? `Subject: ${opts.subject}` : null, opts.brief ? `Brief: ${opts.brief}` : null].filter(Boolean).join('\n').slice(0, 2000) || 'Any subject.' },
    ],
  })
  return parseIdeas(r.content.trim()).slice(0, count)
}
