import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { query } from '@/lib/shared/db'
import { aiChat, AiClientError } from '@/lib/shared/ai-client'
import { aiDenial } from '@/lib/auth/ai-scope'
import { adminApi } from '@/lib/i18n/api-text'
import { promptLocale, type PromptLocale } from '@/lib/ai/prompt-locale'
import { describeScenarioSpec, normalizeScenarioSpec } from '@/lib/campaigns/scenario-builder'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export const dynamic = 'force-dynamic'

// The AI picks filters, never SQL: scenario-builder compiles and the admin can adjust every control.
// The builder's states are India's, so a store abroad is offered the city and postcode and told what was left out.
const systemPrompt = (loc: PromptLocale) => `You turn a store admin's description of a marketing audience into filter settings for an automated campaign ("scenario"). You never write SQL.

Return ONLY a JSON object:
{
  "name": "<Title Case, 3-6 words, no 'scenario'/'campaign'/'email'>",
  "kind": "<lowercase_snake_case of the name, max 32 chars>",
  "description": "<one sentence, max 100 chars: who is targeted and when>",
  "spec": { "groups": [ { "match": "all" | "any", "conditions": [ ... ] } ], "products": null | { ... } }
}

Groups are combined with AND; inside a group "all" = AND, "any" = OR. Use one group unless the description needs OR logic. Every condition may add "negate": true for "is not" / "never" / "has not".

Conditions (use exactly these shapes; numbers are plain numbers, days are whole days):
- {"field":"signed_up","date":DATE}  DATE ops: {"op":"in_last","n":30,"unit":"days"|"hours"} | {"op":"more_than_ago","n":90,"unit":"days"} | {"op":"between","from":"YYYY-MM-DD","to":"YYYY-MM-DD"} | {"op":"anniversary"} (signup anniversary today)
- {"field":"last_login","date":DATE}  (also {"op":"never"})
- {"field":"last_order","date":DATE} / {"field":"first_order","date":DATE}  (also {"op":"never"} = never ordered)
- {"field":"birthday","when":"today"|"next_days"|"month"|"known","n":7,"month":3}
- {"field":"signup_method","values":["email","google"]}
- {"field":"account_type","values":["customer","business"]}
- {"field":"customer_type","values":["retail","wholesale","dealer","contractor","business"]}
- {"field":"phone_verified","value":true}
- ${loc.isIndia
    ? '{"field":"location","states":["Tamil Nadu"],"city":"Chennai","pincodePrefix":"600"}  (Indian state names in full)'
    : '{"field":"location","city":"<one city>","postcodePrefix":"<the first characters of a postcode>"}  (give one or both; there is no key for a state, province, region or country)'}
- {"field":"order_count","num":NUM,"within":30}  NUM: {"op":"gte"|"lte"|"eq","n":1} | {"op":"between","min":1,"max":3}; "within" = only orders in the last N days, omit for all time. Counts paid orders.
- {"field":"total_spent","num":NUM,"within":365} / {"field":"avg_order_value","num":NUM}  (${loc.isIndia ? 'rupees' : loc.currency})
- {"field":"delivered","minDays":3,"maxDays":7}  (an order delivered between 3 and 7 days ago)
- {"field":"order_status","values":["pending","confirmed","processing","shipped","out_for_delivery","delivered","cancel_requested","cancelled","return_requested","return_approved","return_received","returned"],"within":30}
- {"field":"payment_status","values":["paid","unpaid",${loc.isIndia ? '"cod_pending","cod_collected",' : ''}"refunded","cancelled"],"within":2}
- {"field":"order_source","values":["online","offline","business","cash_sale"]}
- {"field":"cart","idleHours":24,"minValue":2000,"minItems":2}  (has an open cart; all keys optional)
- {"field":"wishlist","minItems":1,"priceDropPct":10,"backInStock":true}  (all keys optional)
- {"field":"reviews","num":NUM,"within":90,"minRating":4,"maxRating":2}
- {"field":"email_activity","action":"received"|"opened"|"clicked"|"converted","within":30,"channel":"email"|"whatsapp"}
- {"field":"health_score","metric":"score"|"recency_score"|"frequency_score"|"monetary_score"|"engagement_score"|"satisfaction_score","num":NUM}  (0-100)
- {"field":"churn_risk","values":["healthy","rising_concern","high"]}
Specific products, categories and brands are picked by the admin in the UI: do not invent IDs; leave those out.

Products for the email body: null unless the description asks to show products. Otherwise
{"pick":"featured"|"newest"|"bestsellers"|"trending"|"on_sale"|"top_rated","limit":6,"bestsellerDays":30,"minPrice":500,"maxPrice":5000,"inStockOnly":true}  (limit 1-8; price keys optional).

Use only what the description says or clearly implies; don't add extra filters. Opted-out, inactive and guest accounts and the campaign's own cooldown are handled automatically: don't model them.${loc.isIndia ? '' : `

The store is in ${loc.country} and its amounts are in ${loc.currency}. When the description asks for something these conditions can't express, such as a state or region, leave that part out, never replace it with a guess, and add to the JSON object "note": "<one short sentence in the language of the description that names what was left out>". Without such a part, leave "note" out.`}`

export async function POST(req: NextRequest) {
  const admin = await authenticateAdmin(req)
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const denied = aiDenial(admin.role, admin.scopes, 'campaigns:write')
  if (denied) return NextResponse.json({ error: denied }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : ''
  if (!prompt) return NextResponse.json({ error: await adminApi('promptIsRequired') }, { status: 400 })
  if (prompt.length > 2000) return NextResponse.json({ error: 'prompt too long (max 2000 chars)' }, { status: 400 })

  const region = await getStoreRegion().catch(() => INDIA_REGION)
  let content: string
  let meta: Record<string, unknown>
  try {
    const r = await aiChat({
      feature: 'campaign_scenario',
      modelHint: 'sql',
      jsonMode: true,
      temperature: 0.2,
      maxTokens: 1500,
      noCache: true,
      messages: [
        { role: 'system', content: systemPrompt(promptLocale(region)) },
        { role: 'user', content: prompt },
      ],
    })
    content = r.content
    meta = { provider: r.provider, model: r.model, latencyMs: r.latencyMs, fallbackUsed: r.fallbackUsed }
  } catch (err) {
    const message = err instanceof AiClientError ? err.message : 'AI request failed'
    await query(
      `INSERT INTO scenario_audit_log (admin_id, action, ai_prompt, result) VALUES ($1, 'ai_filters_failed', $2, $3::jsonb)`,
      [admin.adminId, prompt, JSON.stringify({ error: message })]
    ).catch(() => {})
    return NextResponse.json({ error: message }, { status: 502 })
  }

  let parsed: any
  try {
    parsed = JSON.parse(content)
  } catch {
    return NextResponse.json({ error: 'AI returned unparseable JSON' }, { status: 502 })
  }
  if (!parsed || typeof parsed !== 'object' || !parsed.spec || typeof parsed.spec !== 'object') {
    return NextResponse.json({ error: 'AI response missing filters' }, { status: 502 })
  }

  const spec = normalizeScenarioSpec(parsed.spec)
  const summary = describeScenarioSpec(spec, region.currency)
  const note = !region.isIndia && typeof parsed.note === 'string' ? parsed.note.trim().slice(0, 300) : ''
  const kind = (typeof parsed.kind === 'string' ? parsed.kind : '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32)

  await query(
    `INSERT INTO scenario_audit_log (admin_id, action, ai_prompt, ai_response, result) VALUES ($1, 'ai_filters', $2, $3, $4::jsonb)`,
    [admin.adminId, prompt, content, JSON.stringify({ ...meta, summary })]
  ).catch(() => {})

  return NextResponse.json({
    spec,
    summary,
    name: typeof parsed.name === 'string' ? parsed.name.trim().slice(0, 128) : '',
    kind,
    description: typeof parsed.description === 'string' ? parsed.description.trim().slice(0, 200) : '',
    ...(note ? { note } : {}),
  })
}
