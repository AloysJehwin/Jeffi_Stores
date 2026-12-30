// Preset prompt catalog + tenant-aware loader for the AI image/video modals.
// The GET route calls readPresets() to merge DEFAULT_PRESETS with tenant rows from
// public.ai_prompt_presets; the POST route calls writeTenantPreset() to add an override.
// Client components fetch via /api/admin/ai/preset-prompts and never import this module.

import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { getStoreRegion } from '@/lib/region/store-region-server'

export type PresetKind = 'image' | 'video'

export interface Preset {
  kind: PresetKind
  feature?: string
  scenario: string
  prompt: string
  display_order?: number
  source?: 'default' | 'tenant'
}

// Platform defaults. Tenant rows in public.ai_prompt_presets override on
// (kind, feature, scenario); a tenant row with enabled=false hides the default.
// Prompt bodies carry {placeholders}; the chip row fills them (lib/ai/art-direction fillPresetPrompt).
export const DEFAULT_PRESETS: Preset[] = [
  // ----- image: product_image -----
  { kind: 'image', feature: 'product_image', scenario: 'studio_white',
    prompt: 'Premium catalogue photograph of {productName} on a seamless pure-white sweep, three-quarter front angle at eye level, product filling about 70% of the frame and perfectly centred. Large softbox key light from the upper left, a fill card on the right, a subtle rim light to separate the edges, and a soft natural contact shadow beneath. True-to-life colours and materials, every label and texture tack-sharp, 100mm macro lens at f/11, marketplace-ready.' },
  { kind: 'image', feature: 'product_image', scenario: 'lifestyle',
    prompt: 'Aspirational lifestyle photograph of {productName} in use in a bright, modern Indian home, styled with a few tasteful props that tell you who it is for. Warm morning window light with soft shadows, a natural uncluttered setting in warm neutrals with one accent in {brandAccent}. The product is the clear hero in sharp focus, background gently blurred at f/2.8 on a 50mm lens, editorial magazine look.' },
  { kind: 'image', feature: 'product_image', scenario: 'detail_macro',
    prompt: 'Macro close-up of {productName} that shows off {featureHighlight}: extreme detail of material, texture, stitching or finish, raking side light that sculpts the surface, deep blacks and crisp specular highlights, shallow depth of field melting into a dark textured backdrop. Shot on a 100mm macro lens, premium craftsmanship feel.' },
  { kind: 'image', feature: 'product_image', scenario: 'in_use',
    prompt: 'Natural in-hand shot of {productName} being used the way a real customer would, hands well groomed and relaxed, the product angled toward the camera so its key details are visible. Soft daylight, a clean softly blurred everyday setting, authentic and trustworthy, sharp focus on the product, 35mm lens look.' },
  // ----- image: social_image -----
  { kind: 'image', feature: 'social_image', scenario: 'promo_square',
    prompt: 'Bold 1:1 social promo of {productName}: the product hero on the right third, a vibrant colour-blocked background built around {brandAccent} with a soft gradient, playful geometric shapes and a few floating complementary props, clean open space on the left for a headline added later. Bright high-key studio light, crisp shadows, punchy contemporary D2C brand look.' },
  { kind: 'image', feature: 'social_image', scenario: 'story_portrait',
    prompt: 'Story-ready 9:16 vertical of {productName}, centred in the middle third on a soft gradient in {brandAccent}, generous clean space in the top quarter for a caption and the bottom fifth kept clear for the reply bar. Soft glowing key light, subtle reflection under the product, modern premium feel that stops the swipe.' },
  { kind: 'image', feature: 'social_image', scenario: 'aesthetic_flatlay',
    prompt: 'Overhead flat lay of {productName} arranged with curated, on-theme props on a textured linen or stone surface, balanced asymmetric layout with breathing room, soft diffused daylight from one side, a muted cohesive palette with a single accent of {brandAccent}. Instagram-worthy, calm and premium.' },
  // ----- image: hero_image -----
  { kind: 'image', feature: 'hero_image', scenario: 'homepage_banner',
    prompt: 'Cinematic wide homepage hero of {productName}: the product on the right third, lit by a dramatic key light with a glowing rim, set against a deep backdrop with a subtle {brandAccent} haze, light falling off into darkness on the left to leave a large calm area for the headline and button. Premium, confident, launch-campaign feel.' },
  { kind: 'image', feature: 'hero_image', scenario: 'collection_header',
    prompt: 'Editorial collection header showing {colorVariants} of {productName} lined up in a gentle staggered row, uniform soft pastel backdrop, even soft shadows, consistent spacing, the group on one side with clean space on the other for the collection title. Bright, airy, fashion-catalogue styling.' },
  // ----- image: offer_image -----
  { kind: 'image', feature: 'offer_image', scenario: 'discount_badge',
    prompt: 'High-energy sale visual for {productName}: the product hero in the centre, a bold ribbon or burst shape in {brandAccent} behind it, confetti and light streaks for celebration, strong contrast and saturated colour tuned for small mobile screens, clear space above for the offer text added later. Premium, not cheap.' },
  { kind: 'image', feature: 'offer_image', scenario: 'festive',
    prompt: 'Festive Indian season composition around {productName}: warm diyas or fairy lights with soft bokeh, marigold or floral accents, rich gold and {brandAccent} tones, the product glowing as the clear hero, cosy celebratory mood, clean space for the offer headline. Luxurious gifting feel.' },
  // ----- image: homepage_image -----
  { kind: 'image', feature: 'homepage_image', scenario: 'section_banner',
    prompt: 'Homepage section banner for {productName}: a clean editorial composition with the product on one side and calm negative space on the other for a headline, soft directional daylight, a cohesive palette accented with {brandAccent}, minimal premium props, magazine-quality finish.' },
  { kind: 'image', feature: 'homepage_image', scenario: 'story_cover',
    prompt: 'Vertical story cover of {productName}: bold close-up crop that fills the frame, soft gradient in {brandAccent}, glossy highlights and crisp detail, the top quarter kept clear for a caption, striking and premium.' },
  // ----- image: email_hero -----
  { kind: 'image', feature: 'email_hero', scenario: 'newsletter_banner',
    prompt: 'Clean 2:1 email header for {productName}: the product on the left third on a light, airy backdrop with a subtle {brandAccent} gradient, soft even studio light, gentle shadow, a large calm area on the right for the headline, reads clearly even at small sizes on a phone.' },
  // ----- image: ads_image -----
  { kind: 'image', feature: 'ads_image', scenario: 'performance_square',
    prompt: 'Scroll-stopping square ad for {productName} that calls out {featureHighlight}: the product large and isolated on the left half, a clean bold background with a soft {brandAccent} glow, crisp studio lighting with a strong rim, high contrast that reads at thumbnail size, open space on the right for a headline. Performance-marketing creative of a top D2C brand.' },
  { kind: 'image', feature: 'ads_image', scenario: 'landscape_display',
    prompt: 'Wide 1.91:1 display ad of {productName}: the product on the right third in a styled real-world setting that shows the benefit, natural premium light, shallow depth of field, a calm uncluttered left side for the headline, colours that stay vivid but believable. Works across Google Display, Discover and YouTube.' },
  { kind: 'image', feature: 'ads_image', scenario: 'portrait_lifestyle',
    prompt: 'Vertical 4:5 lifestyle ad of {productName}: a relatable customer in a bright everyday Indian setting enjoying the product, genuine smile, product clearly visible and in sharp focus, warm golden-hour light, aspirational yet authentic, clean space at the top for a headline.' },
  { kind: 'image', feature: 'ads_image', scenario: 'benefit_closeup',
    prompt: 'Close-up ad image of {productName} that makes {featureHighlight} obvious at a glance: tight crop on the feature, dramatic side light revealing texture and quality, deep clean background, crisp specular highlights, premium and trustworthy.' },
  // ----- image: meta_ads_image -----
  { kind: 'image', feature: 'meta_ads_image', scenario: 'carousel_slide',
    prompt: 'Carousel-ready 1:1 slide of {productName}: the product centred on a bright pastel wash that matches {brandAccent}, soft drop shadow, one or two minimal props, consistent framing so several slides line up, crisp studio light, clean and premium.' },
  { kind: 'image', feature: 'meta_ads_image', scenario: 'feed_lifestyle',
    prompt: '4:5 Instagram feed ad of {productName} in an aspirational everyday moment: the product in the upper two thirds and in sharp focus, warm natural window light, soft shallow depth of field, cohesive warm palette with a hint of {brandAccent}, room for a caption, polished social-native look.' },
  { kind: 'image', feature: 'meta_ads_image', scenario: 'story_vertical',
    prompt: 'Full-screen 9:16 Stories and Reels ad of {productName}: bold close-up that fills the middle of the frame, vibrant background in {brandAccent}, dynamic light streaks, the top 15% and bottom 20% kept clear for the interface, thumb-stopping energy.' },
  { kind: 'image', feature: 'meta_ads_image', scenario: 'ugc_style',
    prompt: 'Creator-style photo of {productName} as if shot on a phone by a real customer: held in hand in a real home, natural daylight, slightly candid framing, honest and relatable, the product clear and in focus. Authentic user-generated look that blends into the feed.' },
  // ----- image: brand_image, category_image, logo_image -----
  { kind: 'image', feature: 'brand_image', scenario: 'logo_mark',
    prompt: 'Minimal flat logo mark for the brand {productName}: one simple, memorable geometric symbol that hints at what the brand sells, two flat colours with {brandAccent} as the lead, strong silhouette that still reads at 32 pixels, centred on a plain white background with generous padding.' },
  { kind: 'image', feature: 'category_image', scenario: 'category_tile',
    prompt: 'Square category tile for {productName}: three to five best-selling items arranged neatly in a balanced overlapping group, consistent soft studio light, light warm-grey backdrop, gentle shadows, centred so it crops cleanly to a circle or square.' },
  { kind: 'image', feature: 'logo_image', scenario: 'store_logo',
    prompt: 'Minimal modern wordmark logo for the store "{productName}": clean bold geometric sans-serif lettering with balanced spacing, one small distinctive detail, {brandAccent} as the main colour on a plain white background, centred with generous padding, reads clearly at small sizes.' },
  // ----- image: campaign_image, template_image -----
  { kind: 'image', feature: 'campaign_image', scenario: 'push_banner',
    prompt: 'Wide promo banner for {productName}: the product centred and large, bright clean background in {brandAccent} with a soft radial glow, crisp studio light and a gentle shadow, very simple so it reads instantly in a phone notification.' },
  { kind: 'image', feature: 'template_image', scenario: 'whatsapp_header',
    prompt: 'WhatsApp message header for {productName}: clean 1.91:1 composition with the product centred, bright even studio light, a soft {brandAccent} backdrop, uncluttered and readable on a small phone screen.' },
  // ----- image: globals (no feature) -----
  { kind: 'image', scenario: 'brand_mood',
    prompt: 'Brand mood image for {productName}: an artfully arranged still life of textures, materials and small objects in a palette built on {brandAccent}, soft natural side light, editorial and premium, captures the feel of the brand.' },
  { kind: 'image', scenario: 'minimal_flatlay',
    prompt: 'Minimalist overhead flat lay of {productName} with two or three simple geometric props, a muted matte surface, soft shadowless daylight, precise balanced spacing, calm Scandinavian-catalogue aesthetic.' },

  // ----- video: social_video -----
  { kind: 'video', feature: 'social_video', scenario: 'product_spin',
    prompt: 'Smooth 360-degree turntable rotation of {productName} on a seamless backdrop in {brandAccent}, soft studio key light with a moving highlight that glides across the surface, crisp detail, perfectly level camera, seamless loop.' },
  { kind: 'video', feature: 'social_video', scenario: 'lifestyle_vignette',
    prompt: 'Short lifestyle vignette of {productName} being used in a cosy daylit Indian home, gentle handheld camera drifting toward the product, warm natural colour grade, soft depth of field, authentic and aspirational.' },
  { kind: 'video', feature: 'social_video', scenario: 'reveal',
    prompt: 'Dynamic product reveal: a silk cloth slides away to uncover {productName}, a beam of light sweeps across it, subtle particles in {brandAccent}, the camera pushes in slowly to end on a hero frame.' },
  { kind: 'video', feature: 'social_video', scenario: 'unbox',
    prompt: 'Overhead unboxing: hands open a premium box and lift out {productName}, tissue paper folding back, soft daylight, satisfying smooth motion, ends on the product held up to the camera.' },
  { kind: 'video', feature: 'social_video', scenario: 'before_after',
    prompt: 'Before-and-after transition that shows {productName} delivering {featureHighlight}: a clean wipe from the dull before to the bright after, the product appearing as the hero in the after frame, upbeat and clear.' },
  { kind: 'video', feature: 'social_video', scenario: 'macro_zoom',
    prompt: 'Slow macro push-in across {productName}, light raking over the texture and finish to reveal craftsmanship, shallow depth of field shifting focus, dark elegant backdrop, cinematic.' },
  { kind: 'video', feature: 'social_video', scenario: 'testimonial_bg',
    prompt: 'Subtle looping background for a testimonial: {productName} softly out of focus, slow lateral pan, a warm {brandAccent} haze and gentle bokeh, calm and unobtrusive.' },
  { kind: 'video', feature: 'social_video', scenario: 'seasonal_highlight',
    prompt: 'Seasonal highlight of {productName}: petals or confetti in {brandAccent} drifting slowly past the product, warm cinematic grade, gentle push-in, festive and premium.' },
  // ----- video: homepage_video, offer_video -----
  { kind: 'video', feature: 'homepage_video', scenario: 'ambient_loop',
    prompt: 'Calm seamless banner loop of {productName}: a slow band of light drifts across the product, a faint {brandAccent} glow breathes in the background, static camera, no cuts, elegant and premium.' },
  { kind: 'video', feature: 'homepage_video', scenario: 'hero_push_in',
    prompt: 'Slow cinematic push-in on {productName} with soft floating particles, a dark backdrop and a glowing rim light, the product on one side and space for a headline on the other, loopable.' },
  { kind: 'video', feature: 'offer_video', scenario: 'offer_sparkle',
    prompt: 'Festive offer loop around {productName}: sparkles and warm bokeh in {brandAccent} swirl gently around the steady, centred product, soft glow, celebratory and premium.' },
  { kind: 'video', feature: 'offer_video', scenario: 'offer_reveal',
    prompt: 'Quick reveal of {productName}: a bright light sweep crosses the product in a dark studio, the product in the upper two thirds, glossy highlights, ends on a crisp hero frame, loopable.' },
  // ----- video: template_video -----
  { kind: 'video', feature: 'template_video', scenario: 'whatsapp_header_loop',
    prompt: 'Short bright loop of {productName} turning slowly on a clean {brandAccent} backdrop, centred, soft studio light, simple and readable on a phone.' },
  // ----- video: globals (no feature) -----
  { kind: 'video', scenario: 'logo_flourish',
    prompt: 'Elegant brand flourish: ribbons of light in {brandAccent} sweep in and resolve around {productName}, smooth easing, clean background, premium finish.' },
  { kind: 'video', scenario: 'cinematic_pan',
    prompt: 'Cinematic slow pan across {productName} on a dark backdrop with soft god-ray light, film-like 24fps motion, rich contrast and a gentle highlight roll-off.' },
  { kind: 'video', scenario: 'studio_rotate',
    prompt: 'Studio turntable rotation of {productName} on white seamless, soft diffused light, a gentle shadow, steady locked-off camera, clean catalogue look.' },
  { kind: 'video', scenario: 'lifestyle_crowd',
    prompt: 'Lifestyle B-roll of {productName} on a table in a lively cafe, the crowd softly out of focus behind, late-afternoon golden light, slow dolly toward the product.' },
]

export interface ReadPresetsOpts {
  kind: PresetKind
  /** When set, only presets with this feature (or no feature) are returned. */
  feature?: string | null
}

interface Row {
  tenant_id: string | null
  feature: string | null
  scenario: string
  prompt: string
  display_order: number
  enabled: boolean
}

function keyOf(kind: PresetKind, feature: string | null | undefined, scenario: string) {
  return `${kind}|${feature ?? ''}|${scenario}`
}

// Outside India the built-in defaults leave out India's homes and festivals; saved rows stay as written.
const FESTIVE_ABROAD = 'Festive season composition around {productName}: warm fairy lights with soft bokeh, seasonal floral accents, rich gold and {brandAccent} tones, the product glowing as the clear hero, cosy celebratory mood, clean space for the offer headline. Luxurious gifting feel.'

/** A platform default as a store outside India gets it. */
export function presetAbroad(p: Preset): Preset {
  if (p.feature === 'offer_image' && p.scenario === 'festive') return { ...p, prompt: FESTIVE_ABROAD }
  return { ...p, prompt: p.prompt.replace(/ Indian (home|setting)\b/g, ' $1') }
}

/**
 * Return the merged preset list for the resolved tenant. Tenant rows win on
 * (kind, feature, scenario); enabled=false hides the default; display_order sets order.
 * Falls back to DEFAULT_PRESETS when the DB table is missing or the SELECT fails.
 */
export async function readPresets(opts: ReadPresetsOpts): Promise<Preset[]> {
  const { kind, feature = null } = opts
  const [tenantId, region] = await Promise.all([resolveTenantId(), getStoreRegion()])

  const defaults = DEFAULT_PRESETS.filter(
    p => p.kind === kind && (!feature || !p.feature || p.feature === feature),
  ).map(p => (region.isIndia ? p : presetAbroad(p)))

  let rows: Row[] = []
  try {
    const r = await controlPlanePool().query<Row>(
      `SELECT tenant_id, feature, scenario, prompt, display_order, enabled
         FROM public.ai_prompt_presets
        WHERE kind = $1
          AND ($2::text IS NULL OR feature IS NULL OR feature = $2::text)
          AND (tenant_id IS NULL OR tenant_id = $3::uuid)`,
      [kind, feature, tenantId],
    )
    rows = r.rows
  } catch {
    return defaults.map((p, i) => ({ ...p, display_order: p.display_order ?? 100 + i, source: 'default' }))
  }

  // Tenant rows override on (kind, feature, scenario); platform rows feed through.
  const tenantOverride = new Map<string, Row>()
  const platformRows = new Map<string, Row>()
  for (const row of rows) {
    const k = keyOf(kind, row.feature, row.scenario)
    if (row.tenant_id) tenantOverride.set(k, row)
    else platformRows.set(k, row)
  }

  const merged = new Map<string, Preset>()
  defaults.forEach((p, i) => {
    merged.set(keyOf(p.kind, p.feature ?? null, p.scenario), {
      ...p,
      display_order: p.display_order ?? 100 + i,
      source: 'default',
    })
  })
  for (const [k, row] of platformRows) {
    merged.set(k, {
      kind,
      feature: row.feature ?? undefined,
      scenario: row.scenario,
      prompt: row.prompt,
      display_order: row.display_order,
      source: 'default',
    })
  }
  for (const [k, row] of tenantOverride) {
    if (!row.enabled) {
      merged.delete(k)
      continue
    }
    merged.set(k, {
      kind,
      feature: row.feature ?? undefined,
      scenario: row.scenario,
      prompt: row.prompt,
      display_order: row.display_order,
      source: 'tenant',
    })
  }

  return [...merged.values()].sort((a, b) => {
    const da = a.display_order ?? 100
    const db = b.display_order ?? 100
    if (da !== db) return da - db
    return a.scenario.localeCompare(b.scenario)
  })
}

export interface WriteTenantPresetInput {
  kind: PresetKind
  feature?: string | null
  scenario: string
  prompt: string
  display_order?: number
  enabled?: boolean
  createdBy?: string | null
}

/**
 * Upsert a tenant-override row. Requires a resolved tenant; the caller route gates on
 * settings:write. The unique index is on COALESCE(tenant_id,...), kind, COALESCE(feature,''), scenario.
 */
export async function writeTenantPreset(input: WriteTenantPresetInput): Promise<{ id: string }> {
  const tenantId = await resolveTenantId()
  if (!tenantId) throw new Error('No tenant resolved')
  const feature = input.feature ?? null
  const display_order = input.display_order ?? 100
  const enabled = input.enabled ?? true

  // UPDATE first, INSERT when absent. Uses IS NOT DISTINCT FROM so NULL feature compares equal.
  const res = await controlPlanePool().query<{ id: string }>(
    `WITH updated AS (
       UPDATE public.ai_prompt_presets
          SET prompt = $5, display_order = $6, enabled = $7, updated_at = now()
        WHERE kind = $2 AND tenant_id = $1
          AND feature IS NOT DISTINCT FROM $3::text
          AND scenario = $4
        RETURNING id
     ),
     inserted AS (
       INSERT INTO public.ai_prompt_presets (tenant_id, kind, feature, scenario, prompt, display_order, enabled, created_by)
       SELECT $1, $2, $3::text, $4, $5, $6, $7, $8
        WHERE NOT EXISTS (SELECT 1 FROM updated)
       RETURNING id
     )
     SELECT id FROM updated UNION ALL SELECT id FROM inserted`,
    [tenantId, input.kind, feature, input.scenario, input.prompt, display_order, enabled, input.createdBy ?? null],
  )
  return { id: res.rows[0]?.id ?? '' }
}

/** Default interpolator: strip remaining {placeholders}. Client can pass a vars map instead. */
export function interpolatePreset(prompt: string, vars?: Record<string, string | undefined | null>): string {
  if (!vars) return prompt.replace(/\{[a-zA-Z0-9_]+\}/g, '').replace(/\s{2,}/g, ' ').trim()
  return prompt
    .replace(/\{([a-zA-Z0-9_]+)\}/g, (_m, key) => {
      const v = vars[key]
      return v == null || v === '' ? '' : String(v)
    })
    .replace(/\s{2,}/g, ' ')
    .trim()
}
