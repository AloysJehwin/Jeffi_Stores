// Art direction added to every image and video prompt before it reaches the gateway, so a short idea
// still comes back as an ad-grade picture. The admin's own words lead; the brief and the quality line
// follow, and the negative prompt names the usual model faults. Pure: the client imports fillPresetPrompt.

export const IMAGE_BRIEFS: Record<string, string> = {
  product_image:
    'Premium e-commerce product photograph. The product is the hero and is rendered true to life: exact shape, proportions, materials, colours, labels and finish, tack-sharp from front to back with clean edges. Soft large-source studio lighting, a gentle natural contact shadow, controlled reflections, neutral white balance, professionally retouched, catalogue and marketplace ready.',
  ads_image:
    'High-converting Google Ads creative. One clear focal subject that reads instantly at thumbnail size, bold uncluttered composition on the rule of thirds, generous clean negative space for a headline overlay, strong subject-to-background contrast, vivid but natural colour grade, commercial studio-quality lighting, full-frame camera look with an 85mm lens and shallow depth of field, magazine-grade retouching.',
  meta_ads_image:
    'Scroll-stopping Facebook and Instagram feed ad. A thumb-stopping hero subject in the upper two thirds, authentic aspirational lifestyle feel, warm natural light with soft highlights, rich but believable colours, a simple background that makes the subject pop, room for a caption, polished social-native look of a premium D2C brand.',
  social_image:
    'Social-media-native visual for Instagram and Facebook. Eye-catching and on-trend, aspirational styling, one hero subject in a clean modern composition, bright flattering light, a cohesive colour palette, crisp detail, the look of a premium brand feed.',
  hero_image:
    'Wide website hero banner. Cinematic, premium mood, the subject placed on one side with a large calm area of negative space on the other for a headline and button, layered lighting with depth, rich tonal range, a sharp subject against a background that falls off softly.',
  offer_image:
    'Promotional sale visual that feels premium, not cheap. The hero product is clearly visible, energetic and celebratory styling, bold colour blocking, dynamic lighting with sparkle, clean space left for the offer text to be added later.',
  email_hero:
    'Email header image. Clean, light and airy, a simple composition that still reads at small sizes, one clear subject, soft even lighting, calm space for a headline, colours that sit well on a white email body.',
  homepage_image:
    'Homepage section image. Editorial product or lifestyle styling, balanced composition with space for a headline, natural directional light, a cohesive palette, high detail, the look of a premium brand website.',
  campaign_image:
    'Marketing campaign banner for push notifications and messages. Simple bold composition that reads on a phone, one clear subject centred, bright high-contrast lighting, an uncluttered background.',
  template_image:
    'Message header image for WhatsApp and email templates. Clean composition that survives a 1.91:1 crop, one clear subject, bright even lighting, an uncluttered background, legible on a small phone screen.',
  category_image:
    'Category tile. A curated, neatly styled arrangement that instantly signals the category, consistent soft studio light, a light uncluttered backdrop, centred composition that crops well to a square.',
  brand_image:
    'Professional brand mark. A simple, memorable vector-style symbol with flat colours (two or three at most), a strong silhouette that works small and in one colour, balanced geometry, centred on a plain background with ample padding.',
  logo_image:
    'Professional store logo. A simple, memorable vector-style mark or wordmark with flat colours (two or three at most), a strong silhouette that works small and in one colour, balanced geometry and spacing, centred on a plain background with ample padding.',
  generate_image:
    'Professional, high-end visual with deliberate composition, flattering light, a cohesive colour palette and crisp detail.',
}

export const VIDEO_BRIEFS: Record<string, string> = {
  social_video: 'Vertical-first social clip that hooks in the first second: energetic but smooth, the subject clearly visible throughout.',
  homepage_video: 'Calm, seamless loop for a website banner: slow continuous motion, no cuts, the last frame flows back into the first, calm space for a headline.',
  offer_video: 'Festive promotional loop: lively light and sparkle around a steady, clearly visible hero product.',
  template_video: 'Short header clip for a WhatsApp message: one simple motion, the subject centred and readable on a phone.',
}

const VECTOR = new Set(['brand_image', 'logo_image'])

const PHOTO_QUALITY =
  'Photorealistic, ultra-detailed, high dynamic range, accurate true-to-life colours, professional colour grading and retouching. Any person shown has natural anatomy: exactly one head and one face, natural eyes, two arms and natural hands with five fingers. Every hand in the frame belongs to a visible person, and each object appears once.'
const VECTOR_QUALITY = 'Crisp vector-clean edges, flat colour, no photographic effects, no 3D render, no mockup.'
const NO_TEXT = 'No text, letters, numbers, logos or watermarks anywhere in the image.'
const CUTOUT = 'Isolated subject on a plain, evenly lit seamless background with a clean, crisp silhouette and nothing touching it.'
const REFERENCE = 'Keep the product exactly as in the reference image: the same shape, colours, labels, logo and details; change only the scene, light and styling.'

const PHOTO_NEGATIVE =
  'blurry, out of focus, low resolution, pixelated, noise, jpeg artifacts, two heads, duplicate face, extra face, merged or overlapping people, deformed face, extra arms, extra limbs, disembodied or floating hands, hands reaching in from the frame edge, duplicated phone or device, overexposed, underexposed, washed-out colours, oversaturated, distorted or warped product, wrong proportions, melted shapes, extra or missing parts, deformed hands, extra fingers, duplicated objects, cluttered background, harsh unflattering shadows, cheap stock-photo look, frame, border, collage, split screen'
const VECTOR_NEGATIVE = 'photograph, photorealistic, 3d render, mockup, gradient mesh, drop shadow, busy detail, clip art, blurry, pixelated, jpeg artifacts, frame, border'
const TEXT_NEGATIVE = 'text, watermark, signature, garbled letters, misspelled words, random characters'

const VIDEO_QUALITY =
  'Commercial-grade footage: smooth, stabilised, deliberate camera motion; the subject keeps the same shape, colours and identity throughout; realistic physics and natural motion blur; cinematic lighting with depth; rich but natural colour grade; crisp detail; premium brand-film feel.'
const VIDEO_AVOID = 'Avoid morphing, flicker, jitter, warped or melting shapes, sudden cuts, and any on-screen text, logos or watermarks.'
const VIDEO_IMAGE = 'Animate the supplied image faithfully: keep the product exactly as shown.'

// Imagen takes about 480 tokens; the added direction is trimmed to fit, the admin's words never are.
const MAX_PROMPT = 1800

/** True when the prompt asks for words drawn in the picture (quoted text, a wordmark); "space for a headline" is not one. */
export function wantsText(prompt: string): boolean {
  if (/\bno (?:text|words|lettering|typography)\b/i.test(prompt)) return false
  return /["“][^"”]{2,}["”]/.test(prompt) || /\b(?:typography|lettering|wordmark|monogram|text (?:that )?(?:says|reads|saying|reading)|with the (?:words?|text))\b/i.test(prompt)
}

function fit(base: string, extras: string[]): string {
  let out = base
  for (const e of extras) {
    if (!e) continue
    const next = `${out} ${e}`
    if (next.length > MAX_PROMPT) continue
    out = next
  }
  return out
}

const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`)

export interface DirectImageInput {
  prompt: string
  feature: string
  negativePrompt?: string
  transparent?: boolean
  hasReference?: boolean
  /** False when the caller already wrote the placement brief (hero and offer routes). */
  brief?: boolean
}

export function directImagePrompt(i: DirectImageInput): { prompt: string; negativePrompt: string } {
  const vector = VECTOR.has(i.feature)
  const text = wantsText(i.prompt)
  const brief = i.brief === false ? '' : (IMAGE_BRIEFS[i.feature] ?? IMAGE_BRIEFS.generate_image)
  const prompt = fit(sentence(i.prompt), [
    i.hasReference ? REFERENCE : '',
    i.transparent ? CUTOUT : '',
    brief,
    vector ? VECTOR_QUALITY : PHOTO_QUALITY,
    text ? '' : NO_TEXT,
  ])
  const negative = [i.negativePrompt?.trim(), vector ? VECTOR_NEGATIVE : PHOTO_NEGATIVE, text ? '' : TEXT_NEGATIVE].filter(Boolean).join(', ')
  return { prompt, negativePrompt: negative }
}

export function directVideoPrompt(i: { prompt: string; feature: string; hasImage?: boolean }): string {
  return fit(sentence(i.prompt), [i.hasImage ? VIDEO_IMAGE : '', VIDEO_BRIEFS[i.feature] ?? '', VIDEO_QUALITY, wantsText(i.prompt) ? '' : VIDEO_AVOID])
}

/** Fills a sample prompt's placeholders; without a subject they become plain words the admin can edit. */
export function fillPresetPrompt(prompt: string, ctx: { subject?: string | null } = {}): string {
  const subject = ctx.subject?.trim() || 'the product'
  return prompt
    .replace(/\{productName\}/g, subject)
    .replace(/\{brandAccent\}/g, "the brand's accent colour")
    .replace(/\{featureHighlight\}/g, 'its standout feature')
    .replace(/\{colorVariants\}/g, 'the colour options')
    .replace(/\{[a-zA-Z_]+\}/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}
