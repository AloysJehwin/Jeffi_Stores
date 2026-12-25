import { aiEnrich } from '@/lib/ai/enrich-client'
import { parseAiJson } from '@/lib/auth/ai-scope'
import { storeLocaleForPrompt } from '@/lib/catalog/brand'
import { BUILTIN_TEMPLATE_VARIABLES, type TemplateVariableDef } from '@/lib/templates/variables-shared'
import { AD_CRAFT, COPY_CRAFT } from './copy-craft'

// "Enrich with AI" for one form field. Format-aware (plain · subject · label · sms · whatsapp · html,
// ad headlines and ad text, plus image/video generation prompts), keeps every merge variable in place, and can write from
// scratch when the field is empty.

export type EnrichFormat = 'plain' | 'subject' | 'label' | 'sms' | 'whatsapp' | 'html' | 'ad_headline' | 'ad_text' | 'image_prompt' | 'video_prompt'
export const ENRICH_FORMATS: EnrichFormat[] = ['plain', 'subject', 'label', 'sms', 'whatsapp', 'html', 'ad_headline', 'ad_text', 'image_prompt', 'video_prompt']

export interface EnrichInput {
  store: string // store descriptor for the prompt
  fieldLabel: string
  value: string
  context?: string
  format?: EnrichFormat
  variables?: string[] // extra variable names the caller's template fills
  maxLength?: number
  write?: boolean // allowed to draft when value is empty
  builtins?: TemplateVariableDef[] // defaults to BUILTIN_TEMPLATE_VARIABLES
  broadcast?: boolean // no order context → drop order variables
  literal?: boolean // sent as written: no merge variables
  country?: string // the audience of ad copy and pictures, the country's name; the store's when not given
}

const TOKEN_RULES = `MERGE VARIABLES — the text may contain tokens like {first_name}, {{store_name}}, numbered WhatsApp slots {{1}} {{2}}, and conditional blocks {#if couponCode}…{/if}. Keep every token EXACTLY as written (same braces, same name, same number) and in a sensible place; never invent new tokens, never write a token's value out, never put a token inside a URL or a button label.`

const FORMAT_RULES: Record<EnrichFormat, string> = {
  plain: 'Plain text only — no HTML, no markdown.',
  subject: 'An email subject line: one line, at most 9 words, no trailing punctuation, no ALL CAPS, no emoji unless the current value has one.',
  label: 'A button label: 1–3 words, at most 25 characters, no punctuation, no emoji.',
  sms: 'An SMS: plain text, GSM-7 characters only (no emoji, no smart quotes), ideally under 160 characters; keep any URL or {short_url} token.',
  whatsapp: 'A WhatsApp template body (Meta reviews it): plain text, *bold* _italic_ allowed, under 1024 characters, no URLs in the body, numbered slots {{1}} {{2}}… must all remain in order; {{brand_name}} is the store name and stays on the closing line; friendly but not spammy; no promotional ALL CAPS.',
  html: 'An email body fragment: valid HTML with inline styles only (no <html>/<head>/<body>/<style>), keep all existing links, images and the call-to-action button markup; paragraphs as <p>, headings as <h2>; do not set text colours or fonts.',
  ad_headline: 'An ad headline: one line, benefit-led and specific, Title Case, no exclamation mark, no ALL CAPS words, no emoji, no merge tokens.',
  ad_text: 'Ad text (primary text or a description): plain text that opens with a hook in the first few words, gives one concrete benefit or detail from the context and ends with a clear call to action; no hashtags, no ALL CAPS words, no merge tokens, no emoji unless the current value has one.',
  image_prompt: 'A brief for an AI image generator that must produce an advertising-grade picture: one paragraph of plain descriptive text (no lists, no quotes, no preamble), roughly 80–160 words. Keep the user\'s subject and intent and lead with the subject. Then direct it like a commercial photographer: the hero subject and its key visible details (material, colour, finish), the shot type and angle, composition (rule of thirds, where the subject sits, clean negative space for a headline when it is an ad or banner), the setting or backdrop and two or three purposeful props at most, lighting (key, fill, rim; softbox, window or golden-hour light) and shadows, mood, a cohesive colour palette, the lens and depth of field for a photo (e.g. 85mm, f/2.8), and the finish (photorealistic, magazine-grade retouching). Aim for a premium brand look that would run as a paid ad in India. No text, words, logos or watermarks in the image unless the user asked for them.',
  video_prompt: 'A brief for an AI video generator (one 4–8 second shot) that must look like a premium brand commercial: one paragraph of plain descriptive text (no lists, no quotes, no preamble), roughly 60–120 words. Keep the user\'s subject and intent and lead with the subject. Describe the setting, the one main action or motion, the camera move (slow push-in, orbit, dolly, locked-off) and its pace, lighting and how it changes, mood, colour grade and the finish (cinematic, smooth, stabilised). The subject keeps the same shape and colours throughout. No cuts, no on-screen text or logos unless the user asked for them.',
}

const MEDIA_FORMATS = new Set<EnrichFormat>(['image_prompt', 'video_prompt'])
const AD_FORMATS = new Set<EnrichFormat>(['ad_headline', 'ad_text'])
// Customer-facing marketing text gets the shared copywriting rules too.
const COPY_FORMATS = new Set<EnrichFormat>(['subject', 'label', 'sms', 'whatsapp', 'html'])

// Ad copy has no merge variables: a headline never carries a customer's name.
function buildAdMessages(i: EnrichInput, format: EnrichFormat) {
  const empty = !i.value.trim()
  const system = `You write ad copy for ${i.store}, for an audience in ${i.country ?? 'India'}.
${empty ? 'Write the field from the context given.' : 'Rewrite the given text into stronger ad copy: keep its offer, facts and language; sharpen the benefit and the call to action.'}
FORMAT — ${FORMAT_RULES[format]}${i.maxLength ? ` Hard limit: ${i.maxLength} characters, spaces included.` : ''}
Only use prices, discounts, delivery or return terms that appear in the text or context. Never invent claims, awards or ratings.

${AD_CRAFT}
Return ONLY JSON: {"result":"<text>"} — no explanation, no markdown fences.`
  const user = [
    i.context ? `Context: ${i.context}` : null,
    `Field: ${i.fieldLabel}`,
    empty ? 'Current value: (empty — write it)' : `Current value: ${i.value}`,
  ].filter(Boolean).join('\n')
  return [{ role: 'system' as const, content: system }, { role: 'user' as const, content: user }]
}

const PLACEMENT = `WHERE VARIABLES BELONG: a first-name token only in the greeting; {couponCode}/{discountPercent} only inside {#if couponCode}…{/if}; store name/contact tokens in sign-offs and contact lines; date tokens as plain text.`

function buildMediaPromptMessages(i: EnrichInput, format: EnrichFormat) {
  const empty = !i.value.trim()
  const rules = FORMAT_RULES[format].replace('a paid ad in India', () => `a paid ad in ${i.country ?? 'India'}`)
  const system = `You write prompts for generative ${format === 'video_prompt' ? 'video' : 'image'} models for ${i.store}.
${empty ? 'Write a prompt from the context given.' : 'Rewrite the rough idea into a detailed, production-ready prompt. Do not change what is being depicted.'}
The result is used for marketing and advertising, so it must read like an art director's brief for a high-end campaign: specific, visual and concrete, never vague words like "nice" or "beautiful" on their own.
FORMAT — ${rules}${i.maxLength ? ` Hard limit: ${i.maxLength} characters.` : ''}
Do not invent product facts, brand names or claims that are not in the idea or context.
Return ONLY JSON: {"result":"<prompt>"} — no explanation, no markdown fences.`
  const user = [
    i.context ? `Context: ${i.context}` : null,
    empty ? 'Idea: (empty — write one that suits the context)' : `Idea: ${i.value}`,
  ].filter(Boolean).join('\n')
  return [{ role: 'system' as const, content: system }, { role: 'user' as const, content: user }]
}

// Plain text and labels are message templates only when the caller says so (variables, a broadcast) or the text
// already holds a token; a brief, a note or an FAQ answer must not grow {placeholders}. Literal text never does.
function templated(i: EnrichInput): boolean {
  const format = i.format ?? 'plain'
  if (i.literal) return false
  return (format !== 'plain' && format !== 'label') || !!i.variables?.length || !!i.broadcast || tokens(i.value).length > 0
}

export function buildEnrichMessages(i: EnrichInput) {
  const format = i.format ?? 'plain'
  if (MEDIA_FORMATS.has(format)) return buildMediaPromptMessages(i, format)
  if (AD_FORMATS.has(format)) return buildAdMessages(i, format)
  const defs = (i.builtins ?? BUILTIN_TEMPLATE_VARIABLES).filter(d => !i.broadcast || d.group !== 'order')
  const extra = (i.variables ?? []).filter(k => /^[a-zA-Z][a-zA-Z0-9_]{0,40}$/.test(k) && !defs.some(d => d.key === k)).slice(0, 40)
  const vars = [
    ...defs.map(d => `  {${d.key}} — ${d.label}${d.description ? `: ${d.description}` : ''}`),
    ...extra.map(k => `  {${k}} — filled for this message`),
  ].join('\n')
  const empty = !i.value.trim()
  const system = `You are a copywriting assistant for ${i.store}.
${empty ? 'Write the field from the context given.' : 'Improve the given field value: clearer, more professional, more useful — keep its meaning, facts and length class (brief stays brief).'}
FORMAT — ${FORMAT_RULES[format]}${i.maxLength ? ` Hard limit: ${i.maxLength} characters.` : ''}
${templated(i) ? `${TOKEN_RULES}
${PLACEMENT}
AVAILABLE VARIABLES (use one instead of writing a value that would differ per customer):
${vars}` : 'This text is shown exactly as written: no merge variables, {placeholders} or template tokens.'}
Do not assume a product category or industry the store has not described. Do not change factual data, and add no numbers, percentages, prices, targets, dates or deadlines that are not in the value or context.${COPY_FORMATS.has(format) ? `\n\n${COPY_CRAFT}` : ''}
Return ONLY JSON: {"result":"<text>"} — no explanation, no markdown fences.`
  const user = [
    i.context ? `Context: ${i.context}` : null,
    `Field: ${i.fieldLabel}`,
    empty ? 'Current value: (empty — write it)' : `Current value: ${i.value}`,
    empty ? 'Write this field.' : 'Enrich this field value.',
  ].filter(Boolean).join('\n')
  return [{ role: 'system' as const, content: system }, { role: 'user' as const, content: user }]
}

// Dotted paths too: a workflow's {{input.name}} or {{nodes.step-1.items[0]}}.
const TOKEN = /\{\{?\s*(#if\s+[a-zA-Z_]\w*|\/if|[a-zA-Z_]\w*(?:\.[\w-]+|\[\d+\])*|\d+)\s*\}?\}/g
const tokens = (t: string) => [...t.matchAll(TOKEN)].map(m => ({ raw: m[0], key: m[1].replace(/\s+/g, ' ') }))

/**
 * Models drift on merge tags (brace style, dropped slots, invented tokens). Put every original token
 * back in its exact form; report what cannot be repaired so the caller can retry or fail.
 */
export function preserveTokens(original: string, result: string, allowed: Set<string>): { text: string; problems: string[] } {
  const want = tokens(original)
  let text = result
  const problems: string[] = []
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Exact form only: "{x}" inside "{{x}}" does not count.
  const exact = (raw: string) => new RegExp(`(?<!\\{)${esc(raw)}(?!\\})`).test(text)
  for (const t of want) {
    if (exact(t.raw)) continue
    // Same key, different braces → normalise back.
    const alt = text.match(new RegExp(`\\{\\{?\\s*${esc(t.key)}\\s*\\}?\\}`))
    if (alt) text = text.replace(alt[0], t.raw)
    else problems.push(`missing ${t.raw}`)
  }
  // Case-insensitive match: 'ProductName' vs 'product_name' both count as the same key.
  const wantKeys = new Set(want.map(t => t.key.toLowerCase()))
  const allowedLc = new Set([...allowed].map(k => k.toLowerCase()))
  for (const t of tokens(text)) {
    const lc = t.key.toLowerCase()
    if (wantKeys.has(lc) || allowedLc.has(lc) || /^(#if|\/if)/.test(t.key)) continue
    problems.push(`invented ${t.raw}`)
  }
  return { text, problems }
}

/** Extract the "result" string from a model response, forgiving of common formatting slips:
 *  bare JSON, code-fenced JSON, embedded JSON object, or prose. Returns null when nothing usable. */
export function extractResult(content: string): string | null {
  if (!content) return null
  const tryParse = (s: string): string | null => {
    const obj = parseAiJson<{ result?: unknown }>(s)
    if (obj && typeof obj.result === 'string' && obj.result.trim()) return obj.result.trim()
    return null
  }
  // (a) bare parse
  let r = tryParse(content)
  if (r) return r
  // (b) strip markdown code fence, retry
  const fenced = content.match(/```(?:json|JSON)?\s*([\s\S]*?)\s*```/)
  if (fenced?.[1]) {
    r = tryParse(fenced[1])
    if (r) return r
  }
  // (c) greedy {...} match, retry
  const obj = content.match(/\{[\s\S]*\}/)
  if (obj) {
    r = tryParse(obj[0])
    if (r) return r
  }
  // (d) direct-string mode: model answered in prose; use the whole thing (trim fences / quotes / backticks)
  const bare = content.replace(/^```[a-zA-Z]*\s*|\s*```$/g, '').replace(/^["']|["']$/g, '').trim()
  return bare || null
}

/** Runs the model and returns the enriched text (throws with a user-facing message on failure). */
export async function enrichField(i: EnrichInput): Promise<string> {
  if (!i.write && i.value.trim().length < 2) throw Object.assign(new Error('Value too short to enrich'), { status: 400 })
  const allowed = new Set([...(i.builtins ?? BUILTIN_TEMPLATE_VARIABLES).map(d => d.key), ...(i.variables ?? [])])
  // WhatsApp bodies: only the numbered slots that already exist may be used; ad copy and non-template text take none.
  if (i.format === 'whatsapp' || AD_FORMATS.has(i.format ?? 'plain') || !templated(i)) allowed.clear()
  const local = (AD_FORMATS.has(i.format ?? 'plain') || i.format === 'image_prompt') && !i.country
  const messages = buildEnrichMessages(local ? { ...i, country: (await storeLocaleForPrompt()).country } : i)
  let strict = ''
  let lastRaw = ''
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await aiEnrich({
      feature: 'enrichment',
      jsonMode: true,
      temperature: i.value.trim() ? 0.3 : 0.6,
      noCache: true,
      messages: strict ? [...messages, { role: 'user' as const, content: strict }] : messages,
    })
    const raw = extractResult(r.content) ?? ''
    if (!raw) {
      strict = 'Return a single JSON object exactly like {"result":"…"}, nothing else — no code fences, no commentary.'
      continue
    }
    lastRaw = raw
    const { text, problems } = preserveTokens(i.value, raw, allowed)
    if (!problems.length) return i.maxLength && text.length > i.maxLength ? text.slice(0, i.maxLength) : text
    strict = `Your previous answer broke the merge-variable rules (${problems.join(', ')}). Rewrite it: keep every original token exactly as written and add no new tokens. Return only {"result":"…"}.`
  }
  if (!lastRaw) throw Object.assign(new Error('AI returned an empty result'), { status: 502 })
  throw Object.assign(new Error('AI kept changing the merge variables — try again or edit by hand'), { status: 502 })
}

export function parseEnrichBody(body: any) {
  return {
    fieldLabel: typeof body?.fieldLabel === 'string' ? body.fieldLabel.slice(0, 120) : 'field',
    value: typeof body?.value === 'string' ? body.value.slice(0, 20000) : '',
    context: typeof body?.context === 'string' ? body.context.slice(0, 2000) : undefined,
    format: ENRICH_FORMATS.includes(body?.format) ? (body.format as EnrichFormat) : 'plain',
    variables: Array.isArray(body?.variables) ? body.variables.filter((v: unknown) => typeof v === 'string') : [],
    maxLength: Number.isFinite(Number(body?.maxLength)) && Number(body.maxLength) > 0 ? Math.min(Number(body.maxLength), 20000) : undefined,
    write: body?.write === true,
    broadcast: body?.broadcast === true,
    literal: body?.literal === true,
  }
}
