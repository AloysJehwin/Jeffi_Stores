import { NextResponse } from 'next/server'
import { getLocale, getTranslations } from 'next-intl/server'
import { LOCALE_INFO, isLocale } from '@jeffi/i18n'
import { aiChat } from '@/lib/shared/ai-client'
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

/** Run a single JSON-mode prompt through the gateway and return the named string field. */
export async function storefrontAiField(prompt: string, field: string, feature: string): Promise<NextResponse> {
  // Failures the shopper may see, in the request's language.
  const t = await getTranslations('common')
  try {
    const r = await aiChat({
      feature,
      modelHint: 'fast',
      jsonMode: true,
      maxTokens: 300,
      temperature: 0.3,
      messages: [{ role: 'user', content: prompt + (await languageRule()) }],
    })
    const obj = parseAiJson<Record<string, unknown>>(r.content)
    if (!obj) return NextResponse.json({ error: t('apiErrors.aiNoAnswer') }, { status: 502 })
    const value = String(obj[field] || '').trim()
    if (!value) return NextResponse.json({ error: t('apiErrors.aiNoAnswer') }, { status: 502 })
    return NextResponse.json({ [field]: value })
  } catch {
    return NextResponse.json({ error: t('apiErrors.aiUnavailable') }, { status: 503 })
  }
}
