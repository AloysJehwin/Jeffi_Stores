// Client-safe labels for ai_usage.feature keys (Finance AI costs, wallet notes). The English here is the fallback;
// `aiFeatureText` and `aiCapabilityText` read the reader's language from admin.core `aiFeatures` / `aiCapabilities`.
import { codeLabel, spellOut, type CodeTranslator } from '@/lib/i18n/code-label'

const LABELS: Record<string, string> = {
  text: 'Text (other)',
  embed: 'Search embeddings',
  social_caption: 'Social caption',
  social_hashtags: 'Social hashtags',
  social_image: 'Social image',
  social_video: 'Social video',
  product_image: 'Product image',
  product_copy: 'Product copy',
  enrichment: 'Catalog enrichment',
  content_translation: 'Content translation',
  ads_image: 'Ad image',
  email_hero: 'Email hero image',
  email_copy: 'Email copy',
  hero_image: 'Homepage hero image',
  offer_image: 'Offer banner image',
  meta_ads_image: 'Meta ad image',
  generate_image: 'Image generation',
  homepage_image: 'Homepage image',
  homepage_video: 'Homepage video',
  offer_video: 'Offer video',
  brand_image: 'Brand logo',
  category_image: 'Category image',
  logo_image: 'Store logo',
  campaign_image: 'Campaign image',
  template_image: 'Template header image',
  template_video: 'Template header video',
  admin_agent: 'Admin agent',
  storefront_assistant: 'Storefront assistant',
  storefront_pitch: 'Product page pitch',
  storefront_cart_insight: 'Cart insight',
  storefront_recap: 'Checkout recap',
  storefront_affirmation: 'Order confirmation note',
  review_draft: 'Review draft',
  recommendations: 'Recommendations',
  customer_summary: 'Customer summary',
  daily_briefing: 'Daily briefing',
  icon_suggest: 'Category icon',
  support_agent: 'Support assistant',
  support_translate: 'Support translation',
  owner_support_draft: 'Owner support reply draft',
  ecom_ads_ai: 'Ecom Google Ads AI',
  reply_reader: 'Customer reply reading',
  campaign_scenario: 'Campaign scenario',
  form_fill: 'AI form fill',
  site_builder: 'Site Builder AI',
  outreach_call: 'Outreach calls',
  outreach_sketch_image: 'Outreach sketch pictures',
  site_generation: 'Site generation',
  showcase_generation: 'Showcase generation',
  showcase_picture: 'Showcase pictures',
  showcase_translation: 'Showcase translation',
  vision: 'Vision / OCR',
  quotation_ocr: 'Quotation OCR',
  wa_inbox_analyze: 'WhatsApp inbox: reading messages',
  wa_inbox_transcribe: 'WhatsApp inbox: voice notes',
  wa_inbox_vision: 'WhatsApp inbox: images',
  wa_inbox_reply: 'WhatsApp inbox: suggested replies',
  wa_inbox_summary: 'WhatsApp inbox: chat summary',
  wa_inbox_followup: 'WhatsApp inbox: follow-ups',
  wa_inbox_quote: 'WhatsApp inbox: quotation from chat',
}

export function aiFeatureLabel(feature: string | null | undefined): string {
  if (!feature) return 'AI'
  return LABELS[feature] ?? feature.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())
}

/** The feature name in the reader's language; a feature the catalog does not know reads as the English label. */
export const aiFeatureText = (t: CodeTranslator, feature: string | null | undefined): string =>
  feature ? codeLabel(t, 'aiFeatures', feature, aiFeatureLabel(feature)) : aiFeatureLabel(feature)

/** The providers in ai_usage.provider; `auto` is a call that failed before one was chosen, `platform` the price of a generation. */
export const AI_PROVIDER_LABEL: Record<string, string> = {
  anthropic: 'Anthropic (Claude)',
  ollama: 'Razer (Ollama)',
  razer: 'Razer (SD)',
  google: 'Google',
  replicate: 'Replicate',
  openai: 'OpenAI',
  azure: 'Azure',
  sarvam: 'Sarvam',
  platform: 'Fixed price',
  auto: 'Unknown',
}
export const aiProviderLabel = (provider: string): string => AI_PROVIDER_LABEL[provider] ?? spellOut(provider)

export const AI_CAPABILITY_LABEL: Record<string, string> = {
  text: 'Text',
  embed: 'Embeddings',
  vision: 'Vision',
  image: 'Images',
  video: 'Video',
  audio: 'Audio',
}

export const aiCapabilityText = (t: CodeTranslator, key: string): string => codeLabel(t, 'aiCapabilities', key, AI_CAPABILITY_LABEL[key] ?? key)

/** Readable wallet note for an 'ai' ledger entry; billing writes 'AI: <label>', older rows 'AI <key>'. */
export function aiLedgerNote(note: string | null | undefined): string {
  if (!note) return 'AI usage'
  const m = note.match(/^AI[: ]\s*([a-z0-9_]+)$/)
  return m ? `AI: ${aiFeatureLabel(m[1])}` : note
}
