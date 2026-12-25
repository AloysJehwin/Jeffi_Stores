// Noto Sans for the Indian scripts and Arabic, behind the fonts a page already uses. Nothing is preloaded and a page
// only gets the stack for its own language, so English pages download none of it. next/font copies the files into the
// build, so they come from the store's own host, never Google's: a European shop needs no self-hosted-fonts route.
import {
  Noto_Sans_Arabic,
  Noto_Sans_Bengali,
  Noto_Sans_Devanagari,
  Noto_Sans_Gujarati,
  Noto_Sans_Kannada,
  Noto_Sans_Malayalam,
  Noto_Sans_Tamil,
  Noto_Sans_Telugu,
} from 'next/font/google'
import { asLocale, type Locale } from '@jeffi/i18n'

// next/font reads these calls at build time: literal options only. No metric fallback, which would take Latin text.
const devanagari = Noto_Sans_Devanagari({ subsets: ['devanagari'], display: 'swap', preload: false, adjustFontFallback: false })
const tamil = Noto_Sans_Tamil({ subsets: ['tamil'], display: 'swap', preload: false, adjustFontFallback: false })
const telugu = Noto_Sans_Telugu({ subsets: ['telugu'], display: 'swap', preload: false, adjustFontFallback: false })
const kannada = Noto_Sans_Kannada({ subsets: ['kannada'], display: 'swap', preload: false, adjustFontFallback: false })
const malayalam = Noto_Sans_Malayalam({ subsets: ['malayalam'], display: 'swap', preload: false, adjustFontFallback: false })
const bengali = Noto_Sans_Bengali({ subsets: ['bengali'], display: 'swap', preload: false, adjustFontFallback: false })
const gujarati = Noto_Sans_Gujarati({ subsets: ['gujarati'], display: 'swap', preload: false, adjustFontFallback: false })
const arabic = Noto_Sans_Arabic({ subsets: ['arabic'], display: 'swap', preload: false, adjustFontFallback: false })

const SCRIPT_FONTS: Partial<Record<Locale, { style: { fontFamily: string } }>> = {
  hi: devanagari,
  mr: devanagari,
  ta: tamil,
  te: telugu,
  kn: kannada,
  ml: malayalam,
  bn: bengali,
  gu: gujarati,
  ar: arabic,
}

// The Noto files carry Latin too, so each stack names its own fonts first. `:root` out-ranks the single-class rules
// whatever order the stylesheets load in.
const STACKS = [
  [':root body,:root .font-sans', 'ui-sans-serif,system-ui,var(--font-script),sans-serif'],
  [':root body.site-theme', 'var(--font-body),var(--font-script),system-ui,sans-serif'],
  [':root .font-display', 'var(--font-display),var(--font-script),Georgia,serif'],
  [':root .font-inter', '"Inter",var(--font-script),sans-serif'],
  [':root .font-bebas', '"Bebas Neue",var(--font-script),cursive'],
]

/** The CSS that puts this language's script into the page's font stacks; null for a Latin one. */
export function scriptFontCss(locale: string): string | null {
  const font = SCRIPT_FONTS[asLocale(locale)]
  if (!font) return null
  const rules = STACKS.map(([selector, stack]) => `${selector}{font-family:${stack}}`).join('')
  return `:root{--font-script:${font.style.fontFamily}}${rules}`
}
