import { generateAiJson, type AiJsonResult } from '@/lib/campaigns/ai-json'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { cleanRules, fieldCatalog, RuleError } from './segments'
import { pool } from './suppression'
import { RULE_OPS, STEP_CONDITIONS, type Rules } from './types'

// AI for ecom campaigns, all through the gateway: email copy, subject lines, a whole sequence, WhatsApp/SMS slot
// values and an audience from a description. The copy sells Jeffi Commerce (ecom's plans, apps and features), not a store's goods.

const FEATURE = 'email_copy'
const MERGE = '{firstName}, {name}, {company}, {city}, {ctaUrl}'

async function offering(): Promise<string> {
  const plans = await pool()
    .query(`SELECT name, monthly_price_inr FROM plans WHERE is_active AND product = 'store' ORDER BY tier`)
    .then(r => r.rows.map(p => `${p.name} (₹${Number(p.monthly_price_inr).toFixed(0)}/month)`).join(', '))
    .catch(() => '')
  return [
    `Jeffi Commerce (${ecomOrigin()}) gives Indian merchants their own online store: website, catalogue, orders, payments, WhatsApp and SMS messaging, marketplaces, invoices and apps.`,
    plans ? `Plans: ${plans}.` : '',
  ].filter(Boolean).join(' ')
}

const brief = (b: { goal?: string; audience?: string; tone?: string; offer?: string }) =>
  [
    `Goal: ${b.goal || 'get merchants to start or upgrade a store'}`,
    b.audience ? `Audience: ${b.audience}` : '',
    b.offer ? `Offer: ${b.offer}` : '',
    `Tone: ${b.tone || 'friendly, plain, confident'}`,
  ].filter(Boolean).join('\n')

const rules = (o: string) =>
  `${o}\nWrite for Indian small-business owners. Merge fields available: ${MERGE} (and custom fields). Never invent prices, discounts or deadlines that the brief does not give. No emoji. Answer with one JSON object only.`

export interface EmailCopy {
  subject: string
  preheader: string
  body: string
  ctaLabel: string
}

export async function aiEmailCopy(b: { goal?: string; audience?: string; tone?: string; offer?: string; current?: string }): Promise<AiJsonResult<EmailCopy>> {
  return generateAiJson<EmailCopy>({
    feature: FEATURE,
    system: rules(await offering()),
    user: `${brief(b)}\n${b.current ? `Improve this draft:\n${b.current.slice(0, 4000)}\n` : ''}Write a marketing email. Body: plain text paragraphs separated by blank lines, under 160 words, greeting with {firstName}. JSON: {"subject": "...", "preheader": "...", "body": "...", "ctaLabel": "2-4 words"}`,
    accept: c => !!(c?.subject && c?.body),
  })
}

export async function aiSubjects(b: { goal?: string; body?: string; count?: number }): Promise<AiJsonResult<{ subjects: string[] }>> {
  const n = Math.min(10, Math.max(3, b.count ?? 6))
  return generateAiJson<{ subjects: string[] }>({
    feature: FEATURE,
    system: rules(await offering()),
    user: `${brief(b)}\n${b.body ? `Email body:\n${b.body.slice(0, 3000)}\n` : ''}Give ${n} distinct subject lines under 60 characters (curiosity, benefit, question, urgency without false deadlines, personal with {firstName}). JSON: {"subjects": ["..."]}`,
    accept: c => Array.isArray(c?.subjects) && c.subjects.filter(s => typeof s === 'string' && s.trim()).length >= 3,
    temperature: 0.8,
  })
}

export interface SequencePlan {
  name: string
  steps: { delayHours: number; when: string; subject: string; preheader?: string; body: string; ctaLabel?: string }[]
}

export async function aiSequence(b: { goal?: string; audience?: string; tone?: string; offer?: string; kind?: string; steps?: number }): Promise<AiJsonResult<SequencePlan>> {
  const n = Math.min(6, Math.max(2, b.steps ?? 3))
  const r = await generateAiJson<SequencePlan>({
    feature: FEATURE,
    system: rules(await offering()),
    user: `${brief(b)}\nPlan a ${b.kind === 'reengagement' ? 're-engagement' : b.kind === 'follow_up' ? 'follow-up' : 'drip'} email sequence of ${n} steps. The first step has delayHours 0 and when "all"; later steps wait delayHours after the step before and go to "all", "not_opened" or "not_clicked". Each body under 140 words. JSON: {"name": "...", "steps": [{"delayHours": 0, "when": "all", "subject": "...", "preheader": "...", "body": "...", "ctaLabel": "..."}]}`,
    accept: c => Array.isArray(c?.steps) && c.steps.length >= 2 && c.steps.every(s => s?.subject && s?.body),
    maxTokens: 3500,
  })
  if (!r.ok) return r
  r.value.steps = r.value.steps.slice(0, n).map((s, i) => ({
    ...s,
    delayHours: i === 0 ? 0 : Math.min(2160, Math.max(1, Math.round(Number(s.delayHours) || 48))),
    when: i > 0 && (STEP_CONDITIONS as readonly string[]).includes(s.when) ? s.when : 'all',
  }))
  return r
}

export async function aiTemplateVars(b: { goal?: string; body: string; slots: string[] }): Promise<AiJsonResult<{ vars: Record<string, string> }>> {
  return generateAiJson<{ vars: Record<string, string> }>({
    feature: FEATURE,
    system: rules(await offering()),
    user: `${brief(b)}\nThis approved message template has numbered slots:\n${b.body.slice(0, 1500)}\nFill slots ${b.slots.map(s => `{{${s}}}`).join(', ')} with short values (merge fields allowed, e.g. {firstName}). JSON: {"vars": {"1": "..."}}`,
    accept: c => !!c?.vars && b.slots.every(s => typeof c.vars[s] === 'string' && c.vars[s].trim()),
  })
}

export async function aiAudience(b: { prompt: string; datasetIds: string[] }): Promise<AiJsonResult<{ name: string; rules: Rules; explanation: string }>> {
  const cat = await fieldCatalog(b.datasetIds)
  const fields = [
    'name, email, phone, company, city, consent (opted_in|unknown|opted_out): eq, neq, contains, not_contains, empty, not_empty',
    'tags: has_tag, not_tag, empty, not_empty',
    'email_valid, phone_valid: eq "true" or "false"',
    'created_at: older_than_days, within_days (value = days)',
    'dataset: eq, neq (value = dataset id)',
    ...cat.custom.map(f => `fields.${f.key}: any op incl. gt, lt, older_than_days, within_days. Samples: ${f.samples.join(' | ')}`),
  ]
  const ctx = [
    `Datasets: ${cat.datasets.map(d => `${d.name} = ${d.id}`).join('; ') || 'none'}`,
    `Tags: ${cat.tags.map(t => t.tag).join(', ') || 'none'}`,
    `Cities: ${cat.cities.map(c => c.city).join(', ') || 'none'}`,
    `Fields and operators:\n- ${fields.join('\n- ')}`,
  ].join('\n')
  let lastError = ''
  const r = await generateAiJson<{ name: string; rules: Rules; explanation: string }>({
    feature: FEATURE,
    system: `You turn a marketer's description of an audience into filter rules over a contacts table. Use only the fields, operators and values listed. Allowed ops: ${RULE_OPS.join(', ')}. Answer with one JSON object only.`,
    user: `${ctx}\n\nAudience wanted: ${b.prompt.slice(0, 1000)}\nJSON: {"name": "short segment name", "rules": {"match": "all" | "any", "conditions": [{"field": "...", "op": "...", "value": "..."}]}, "explanation": "one sentence"}`,
    accept: c => {
      try {
        c.rules = cleanRules(c?.rules)
        return c.rules.conditions.length > 0 && !!c.name
      } catch (e) {
        lastError = e instanceof RuleError ? e.message : 'invalid rules'
        return false
      }
    },
    temperature: 0.2,
  })
  return r.ok || !lastError ? r : { ok: false, error: `AI suggested an invalid rule: ${lastError}` }
}
