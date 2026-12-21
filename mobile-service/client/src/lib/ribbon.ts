// A product's own ribbon (products.ribbon_*). The web's lib/catalog/ribbon.ts ownerRibbon, for the app.

export type RibbonTone = 'sale' | 'accent' | 'primary' | 'dark' | 'success'

export interface Ribbon {
  text: string
  tone: RibbonTone
}

const TONES: RibbonTone[] = ['sale', 'accent', 'primary', 'dark', 'success']

/** The owner's choice: undefined keeps the automatic label, null shows none, else their own ribbon. */
export function ownerRibbon(row: { ribbon_mode?: string | null; ribbon_text?: string | null; ribbon_tone?: string | null } | null | undefined): Ribbon | null | undefined {
  if (row?.ribbon_mode === 'none') return null
  if (row?.ribbon_mode !== 'custom') return undefined
  const text = String(row?.ribbon_text ?? '').trim().slice(0, 24)
  if (!text) return undefined
  const tone = row?.ribbon_tone as RibbonTone
  return { text, tone: TONES.includes(tone) ? tone : 'sale' }
}
