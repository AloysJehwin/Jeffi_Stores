import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { getLocale, getTranslations } from 'next-intl/server'
import { LOCALE_INFO, isLocale } from '@jeffi/i18n'
import { aiChat } from '@/lib/shared/ai-client'
import { queryOne } from '@/lib/shared/db'
import { AI_STOREFRONT_SCOPE, parseAiJson } from '@/lib/auth/ai-scope'

// Shared by the customer-facing AI routes (recap, cart insight, pitch, affirmation). There is no
// admin session on the storefront, so the gate is the tenant's plan alone. The platform's own
// store is never plan-limited (currentTenantPlanGate returns allowed for it). Each line runs on the
// store's fast text model through the gateway (its provider order and models), is charged to the
// store under its own feature key, and reuses the gateway's short per-store cache for repeats.

/** The line the model writes comes in the shopper's language; English needs no rule. */
async function languageRule(): Promise<string> {
  const locale = await getLocale().catch(() => 'en')
  if (!isLocale(locale) || locale === 'en') return ''
  const language = LOCALE_INFO[locale].english
  return `\n\nWrite the text in ${language}, in ${language} script; product and brand names stay as written.`
}

/** Shopper-sent text cut to a bounded length: the prompt is billed to the store, so its size is ours to set. */
export function clipField(v: unknown, max = 120): string {
  return typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

/** A cart sent by the page as prompt lines: at most 12, names and labels clipped, lines without a name dropped. */
export function cartPromptLines(cart: unknown): string {
  if (!Array.isArray(cart)) return ''
  return cart
    .slice(0, 12)
    .map(raw => {
      const it = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
      const name = clipField(it.name)
      if (!name) return ''
      const qty = Math.min(99, Math.max(1, Math.floor(Number(it.qty)) || 1))
      const meta = [clipField(it.brand, 60), clipField(it.category, 60)].filter(Boolean).join(', ')
      return `- ${qty}x ${name}${meta ? ` (${meta})` : ''}`
    })
    .filter(Boolean)
    .join('\n')
}

/** Whether the current store's plan includes storefront AI. */
export async function storefrontAiAllowed(): Promise<boolean> {
  const { currentTenantPlanGate } = await import('@/lib/auth/plan-gate')
  return (await currentTenantPlanGate(AI_STOREFRONT_SCOPE)).allowed
}

/** 403 response when the store's plan does not include storefront AI, else null. */
export async function storefrontAiGate(): Promise<NextResponse | null> {
  const { currentTenantPlanGate } = await import('@/lib/auth/plan-gate')
  const gate = await currentTenantPlanGate(AI_STOREFRONT_SCOPE)
  if (gate.allowed) return null
  return NextResponse.json(
    { error: (await getTranslations('common'))('apiErrors.aiNotInPlan'), upgradeRequired: gate.upgradeRequired },
    { status: 403 }
  )
}

/**
 * Run a single JSON-mode prompt through the gateway and return the named string field. With `keep` (a line that
 * names no shopper, like a product's pitch) the line is stored by its prompt and language in the store's database,
 * so it is written once rather than once per visit.
 */
export async function storefrontAiField(prompt: string, field: string, feature: string, opts: { keep?: boolean } = {}): Promise<NextResponse> {
  // Failures the shopper may see, in the request's language.
  const t = await getTranslations('common')
  const content = prompt + (await languageRule())
  const key = opts.keep ? createHash('sha256').update(content).digest('hex') : null
  if (key) {
    const kept = await queryOne<{ line: string }>('SELECT line FROM ai_lines WHERE feature = $1 AND prompt_hash = $2', [feature, key]).catch(() => null)
    if (kept?.line) return NextResponse.json({ [field]: kept.line })
  }
  try {
    const r = await aiChat({
      feature,
      modelHint: 'fast',
      jsonMode: true,
      maxTokens: 300,
      temperature: 0.3,
      messages: [{ role: 'user', content }],
    })
    const obj = parseAiJson<Record<string, unknown>>(r.content)
    if (!obj) return NextResponse.json({ error: t('apiErrors.aiNoAnswer') }, { status: 502 })
    const value = String(obj[field] || '').trim()
    if (!value) return NextResponse.json({ error: t('apiErrors.aiNoAnswer') }, { status: 502 })
    if (key) {
      await queryOne(
        'INSERT INTO ai_lines (feature, prompt_hash, line) VALUES ($1, $2, $3) ON CONFLICT (feature, prompt_hash) DO NOTHING',
        [feature, key, value]
      ).catch(() => null)
    }
    return NextResponse.json({ [field]: value })
  } catch {
    return NextResponse.json({ error: t('apiErrors.aiUnavailable') }, { status: 503 })
  }
}
