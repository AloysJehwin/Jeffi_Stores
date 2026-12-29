import type { UiStyleId } from '@/lib/site/studio/ui-styles'

// What people say of a look or a colour, and the colour set of each kind of business (sketch-copy.ts kindPalette,
// named for minimalist) in the other looks: read by the call's sketch, the design pick (pick.ts) and a change asked
// for (change-site.ts), so every look's designs and colours can be asked for in words, without AI. The first look
// whose words match wins.

export const STYLE_WORDS: [UiStyleId, RegExp][] = [
  ['luxury', /\b(luxury|luxurious|elegant|classy|posh|upscale|high[- ]end|lavish|opulent|royal)\b/i],
  ['editorial', /\b(editorial|magazine|newspaper|journal|refined|sophisticated|classic)\b/i],
  ['playful', /\b(fun|playful|cheerful|cute|happy|kids?|whimsical)\b/i],
  ['soft', /\b(soft|pastel|calm|gentle|soothing|dreamy|airy)\b/i],
  ['crafted', /\b(crafted|handmade|hand[- ]made|artisan\w*|homemade|home[- ]made|handcrafted)\b/i],
  ['bazaar', /\b(bazaar|market|marketplace|desi|busy|crowded)\b/i],
  ['poster', /\b(poster|striking|eye[- ]catching|graphic|pop)\b/i],
  ['brutalist', /\b(bold|loud|bright|vibrant|colou?rful|young|street|funky|energetic|edgy)\b/i],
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
  newsprint: /\b(black|white|mono|monochrome|grey|gray|newsprint)\b/i,
  oxblood: /\b(red|maroon|oxblood|wine)\b/i,
  forest: /\b(green|forest)\b/i,
  navy: /\b(blue|navy)\b/i,
  plum: /\b(purple|plum|violet)\b/i,
  signal: /\b(red|signal)\b/i,
  ultramarine: /\b(blue|ultramarine)\b/i,
  jungle: /\b(green|jungle)\b/i,
  magenta: /\b(pink|magenta)\b/i,
  tangerine: /\b(orange|tangerine)\b/i,
  terracotta: /\b(terracotta|clay|brick|earthy|earth|rustic|brown)\b/i,
  olive: /\b(green|olive)\b/i,
  'indigo-dye': /\b(blue|indigo)\b/i,
  'clay-rose': /\b(pink|rose|red)\b/i,
  honey: /\b(honey|amber|gold|golden|yellow|warm)\b/i,
  marigold: /\b(orange|marigold|saffron|festive)\b/i,
  peacock: /\b(blue|teal|peacock)\b/i,
  chilli: /\b(red|chilli|chili)\b/i,
  emerald: /\b(green|emerald)\b/i,
  royal: /\b(purple|violet)\b/i,
  lavender: /\b(purple|lavender|lilac)\b/i,
  coral: /\b(orange|coral|peach)\b/i,
  sky: /\b(blue|sky)\b/i,
  rose: /\b(pink|rose)\b/i,
  'noir-gold': /\b(black|gold|golden|noir)\b/i,
  ivory: /\b(white|ivory|cream|beige)\b/i,
  burgundy: /\b(red|maroon|burgundy|wine)\b/i,
  midnight: /\b(blue|navy|midnight|dark)\b/i,
  bubblegum: /\b(pink|bubblegum)\b/i,
  candy: /\b(purple|violet|candy)\b/i,
  citrus: /\b(orange|citrus|lime)\b/i,
  mango: /\b(yellow|mango)\b/i,
}

/** The kind-of-business colour sets (named for minimalist) in glass. */
export const GLASS_OF: Record<string, string> = { sand: 'sunset', ocean: 'lagoon', sage: 'mint', blush: 'orchid', 'mono-ink': 'aurora' }

/** Per look, the colour set that suits a kind of business: warm (sand), blue (ocean), green (sage), pink (blush), dark (mono-ink). */
export const KIND_PALETTES: Partial<Record<UiStyleId, Record<string, string>>> = {
  minimalist: { sand: 'sand', ocean: 'ocean', sage: 'sage', blush: 'blush', 'mono-ink': 'mono-ink' },
  glass: GLASS_OF,
  brutalist: { sand: 'safety-orange', ocean: 'cobalt', sage: 'acid', blush: 'lilac', 'mono-ink': 'tomato' },
  luxury: { sand: 'noir-gold', ocean: 'midnight', sage: 'emerald', blush: 'burgundy', 'mono-ink': 'ivory' },
  playful: { sand: 'mango', ocean: 'sky', sage: 'citrus', blush: 'bubblegum', 'mono-ink': 'candy' },
  editorial: { sand: 'oxblood', ocean: 'navy', sage: 'forest', blush: 'plum', 'mono-ink': 'newsprint' },
  poster: { sand: 'tangerine', ocean: 'ultramarine', sage: 'jungle', blush: 'magenta', 'mono-ink': 'signal' },
  crafted: { sand: 'honey', ocean: 'indigo-dye', sage: 'olive', blush: 'clay-rose', 'mono-ink': 'terracotta' },
  bazaar: { sand: 'marigold', ocean: 'peacock', sage: 'emerald', blush: 'royal', 'mono-ink': 'chilli' },
  soft: { sand: 'coral', ocean: 'sky', sage: 'sage', blush: 'rose', 'mono-ink': 'lavender' },
}
