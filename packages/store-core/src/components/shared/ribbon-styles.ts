import type { Ribbon, RibbonTone } from '@/lib/catalog/ribbon'

// Looks of a product's own ribbon (lib/catalog/ribbon.ts), kept under components/ so Tailwind scans them.
// sale is the automatic SALE ribbon's gradient.

export const RIBBON_TONE_CLS: Record<RibbonTone, string> = {
  sale: 'bg-gradient-to-r from-rose-600 to-orange-700 text-white',
  accent: 'bg-accent-500 dark:bg-accent-600 text-white',
  primary: 'bg-primary-500 dark:bg-primary-600 text-white',
  dark: 'bg-black/80 text-white',
  success: 'bg-green-600 text-white',
}

// theme-exempt: corner ribbons keep their own shadow over the photo
const CORNER = 'absolute rotate-45 text-center font-bold whitespace-nowrap shadow-md pointer-events-none select-none z-10'

/** A diagonal band over the photo's top-right corner (its box must clip); longer text sits further in, centred on the corner. */
export function cornerRibbonCls(r: Ribbon): string {
  const n = r.text.length
  const size =
    n <= 8
      ? 'top-7 right-[-28px] w-32 py-1 text-xs'
      : n <= 14
        ? 'top-9 right-[-36px] w-44 py-1.5 text-[11px] leading-4'
        : 'top-[54px] right-[-52px] w-60 py-1.5 text-[10px] leading-4'
  return `${CORNER} ${size} ${RIBBON_TONE_CLS[r.tone]}`
}

/** The owner's ribbon as a card's offer pill: tone and truncation; the card adds its own pill size. */
export const ribbonPillCls = (r: Ribbon) => `ui-badge truncate max-w-[7.5rem] sm:max-w-[12rem] ${RIBBON_TONE_CLS[r.tone]}`
