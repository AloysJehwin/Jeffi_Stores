// The ribbon on a product's photos and cards (products.ribbon_*): the automatic sale/offer label, the owner's own
// text, or none. Safe for client components. Tone classes live in components/shared/ribbon-styles.ts (Tailwind
// does not scan lib/).

export const RIBBON_MODES = ['auto', 'custom', 'none'] as const
export type RibbonMode = (typeof RIBBON_MODES)[number]

export const RIBBON_TONES = ['sale', 'accent', 'primary', 'dark', 'success'] as const
export type RibbonTone = (typeof RIBBON_TONES)[number]

export const RIBBON_TEXT_MAX = 24

export interface Ribbon {
  text: string
  tone: RibbonTone
}

/** The ribbon columns of a products row. */
export interface RibbonFields {
  ribbon_mode?: string | null
  ribbon_text?: string | null
  ribbon_tone?: string | null
}

export const isRibbonMode = (v: unknown): v is RibbonMode => RIBBON_MODES.includes(v as RibbonMode)
export const isRibbonTone = (v: unknown): v is RibbonTone => RIBBON_TONES.includes(v as RibbonTone)

/** The owner's choice: undefined keeps the automatic label, null shows none, else their own ribbon. */
export function ownerRibbon(row: RibbonFields | null | undefined): Ribbon | null | undefined {
  if (row?.ribbon_mode === 'none') return null
  if (row?.ribbon_mode !== 'custom') return undefined
  const text = String(row?.ribbon_text ?? '').trim().slice(0, RIBBON_TEXT_MAX)
  if (!text) return undefined
  const tone = row?.ribbon_tone
  return { text, tone: isRibbonTone(tone) ? tone : 'sale' }
}

/** The ribbon to show: the automatic one unless the owner set their own or turned it off. */
export function resolveRibbon(row: RibbonFields | null | undefined, auto: Ribbon | null): Ribbon | null {
  const own = ownerRibbon(row)
  return own === undefined ? auto : own
}

export interface RibbonColumns {
  ribbon_mode: RibbonMode
  ribbon_text: string | null
  ribbon_tone: RibbonTone | null
}

export type RibbonError = 'mode' | 'textRequired' | 'textTooLong' | 'tone'

/**
 * Posted ribbon fields (a form or a draft's fields) as the columns to store; undefined when none were posted.
 * Text and tone are kept under auto/none so switching back restores them. On an error the value falls back to auto.
 */
export function parseRibbon(get: (key: string) => unknown): { value: RibbonColumns; error: RibbonError | null } | undefined {
  const rawMode = get('ribbon_mode')
  if (rawMode == null) return undefined
  const mode = String(rawMode).trim() || 'auto'
  const text = String(get('ribbon_text') ?? '').trim()
  const rawTone = String(get('ribbon_tone') ?? '').trim()
  const tone = isRibbonTone(rawTone) ? rawTone : null
  let error: RibbonError | null = null
  if (!isRibbonMode(mode)) error = 'mode'
  else if (mode === 'custom') {
    if (!text) error = 'textRequired'
    else if (text.length > RIBBON_TEXT_MAX) error = 'textTooLong'
    else if (rawTone && !tone) error = 'tone'
  }
  const ribbonMode: RibbonMode = !error && isRibbonMode(mode) ? mode : 'auto'
  return {
    value: {
      ribbon_mode: ribbonMode,
      ribbon_text: text ? text.slice(0, RIBBON_TEXT_MAX) : null,
      ribbon_tone: tone ?? (ribbonMode === 'custom' ? 'sale' : null),
    },
    error,
  }
}
