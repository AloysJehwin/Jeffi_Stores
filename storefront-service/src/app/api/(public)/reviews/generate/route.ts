import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { aiChat } from '@/lib/shared/ai-client'
import { storefrontAiGate } from '@/lib/shared/storefront-ai'
import { parseBody } from '@/lib/shared/validate'
import { storeLocaleForPrompt } from '@/lib/catalog/brand'
import { getLocale, getTranslations } from 'next-intl/server'
import { LOCALE_INFO, isLocale } from '@jeffi/i18n'

const Schema = z.object({
  productName: z.string().min(1).max(200),
  rating: z.number().int().min(1).max(5),
  tags: z.array(z.string().max(50)).max(8),
})

const RATING_FEEL: Record<number, string> = {
  1: 'very disappointed',
  2: 'not impressed',
  3: 'okay, mixed feelings',
  4: 'quite happy',
  5: 'really happy',
}

export async function POST(request: NextRequest) {
  const t = await getTranslations('account')
  try {
    const blocked = await storefrontAiGate()
    if (blocked) return blocked

    const body = await request.json()
    const parsed = parseBody(Schema, body)
    if (!parsed.ok) return parsed.response

    const { productName, rating, tags } = parsed.data
    const feel = RATING_FEEL[rating]
    const tagLine = tags.length > 0 ? `The customer selected these aspects: ${tags.join(', ')}.` : ''
    // The draft comes in the shopper's language; the tags arrive as their stored English values.
    const locale = await getLocale().catch(() => 'en')
    const language = isLocale(locale) && locale !== 'en' ? LOCALE_INFO[locale].english : null
    const { isIndia, english } = await storeLocaleForPrompt()
    const voice = !isIndia
      ? `- Write it in ${language ?? english}, the casual way people type it; product and brand names stay as written`
      : language
        ? `- Write it in ${language}, in ${language} script, the casual way people type it; product and brand names stay as written`
        : `- Mix English with how Indians naturally speak (phrases like "only", "na", "actually", "tbh", "overall good product" style)`

    const prompt = `You are helping an ${isIndia ? 'Indian ' : ''}online shopper write a product review. Write a short, genuine customer review for the product "${productName}".

Rules:
- The customer is ${feel} with the product (${rating}/5 stars)
- ${tagLine}
- Write like a real ${isIndia ? 'Indian ' : ''}person typing casually — include minor grammar imperfections, occasional missing articles ("the", "a"), run-on sentences, informal phrasing
${voice}
- 2–4 sentences max
- Do NOT use hashtags, bullet points, or markdown
- Do NOT start with "I" — vary the opening
- Return ONLY the review text, nothing else`

    const result = await aiChat({
      feature: 'review_draft',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.9,
      maxTokens: 150,
      modelHint: 'copy',
      noCache: true,
    })

    return NextResponse.json({ review: result.content.trim() })
  } catch (err) {
    console.error('[route]', err)
    return NextResponse.json({ error: t('errors.reviews.generateFailed') }, { status: 500 })
  }
}
