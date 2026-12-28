import type { UiStyleId } from '@/lib/site/studio/ui-styles'

// What people say of a look or a colour, and the colour set of each kind of business (sketch-copy.ts kindPalette,
// named for minimalist) in the other looks: read by the call's sketch and by the design pick (pick.ts).

export const STYLE_WORDS: [UiStyleId, RegExp][] = [
  ['brutalist', /\b(bold|loud|bright|vibrant|colou?rful|fun|playful|young|street|funky|energetic)\b/i],
  ['glass', /\b(modern|sleek|tech|futuristic|glass|premium|glossy|trendy|stylish)\b/i],
  ['minimalist', /\b(simple|clean|minimal|minimalist|plain|subtle|understated)\b/i],
]

export const PALETTE_WORDS: Record<string, RegExp> = {
  'mono-ink': /\b(black|white|mono|monochrome|grey|gray)\b/i,
  sage: /\b(green|sage|natural|nature|olive|herbal)\b/i,
  sand: /\b(brown|sand|beige|earthy|earth|warm|wood|traditional|heritage|welcoming|homely|cosy|cozy|rustic)\b/i,
  ocean: /\b(blue|navy|ocean|sea)\b/i,
  blush: /\b(pink|rose|blush)\b/i,
  'safety-orange': /\b(orange|saffron)\b/i,
  acid: /\b(lime|neon|green)\b/i,
  cobalt: /\b(blue|cobalt|navy)\b/i,
  tomato: /\b(red|tomato)\b/i,
  lilac: /\b(purple|lilac|violet|lavender)\b/i,
  aurora: /\b(purple|violet|lilac|lavender)\b/i,
  sunset: /\b(red|orange|sunset|coral|warm|earthy|brown|wood|traditional|heritage|welcoming|homely|cosy|cozy|rustic|festive)\b/i,
  lagoon: /\b(blue|sky|lagoon|aqua|navy|ocean|sea)\b/i,
  orchid: /\b(pink|magenta|orchid|rose|blush)\b/i,
  mint: /\b(green|mint|teal|natural|nature|sage|olive|herbal)\b/i,
}

/** The kind-of-business colour sets (named for minimalist) in glass. */
export const GLASS_OF: Record<string, string> = { sand: 'sunset', ocean: 'lagoon', sage: 'mint', blush: 'orchid', 'mono-ink': 'aurora' }

/** Per look, the colour set that suits a kind of business. */
export const KIND_PALETTES: Partial<Record<UiStyleId, Record<string, string>>> = {
  minimalist: { sand: 'sand', ocean: 'ocean', sage: 'sage', blush: 'blush', 'mono-ink': 'mono-ink' },
  glass: GLASS_OF,
}
