import { asLocale, isLocale, LOCALE_COOKIE } from '@jeffi/i18n'

// The fault page's texts (common.fault) for global-error, which draws outside every provider: those FaultWatch kept
// from the page, else the person's language loaded on demand (one small file, only when that page shows).

export type FaultTexts = Record<string, string>

/** English when no file of words loads at all (no network): en/common.json's fault, kept equal by a test. */
export const FAULT_EN: FaultTexts = {
  title: 'Something went wrong',
  body: "This page couldn't be shown just now. Try again, or go back to where you were.",
  retry: 'Try again',
  back: 'Back',
  reference: 'Reference',
  copy: 'Copy the reference',
  copied: 'Copied',
  updatedTitle: 'This page has been updated',
  updatedBody: 'A newer version is ready. Reload the page to carry on.',
  reload: 'Reload',
}

let kept: { locale: string; texts: FaultTexts } | null = null

export function rememberFaultTexts(locale: string, texts: unknown): void {
  if (texts && typeof texts === 'object') kept = { locale, texts: texts as FaultTexts }
}

export const keptFaultTexts = () => kept

/** The language to show: the page's, else the one chosen in this browser, else the browser's own, else English. */
export function faultLocale(): string {
  if (kept) return kept.locale
  if (typeof document === 'undefined') return 'en'
  const chosen = document.cookie.split(/;\s*/).find(c => c.startsWith(`${LOCALE_COOKIE}=`))?.slice(LOCALE_COOKIE.length + 1)
  if (chosen && isLocale(chosen)) return chosen
  for (const tag of navigator.languages ?? []) {
    const code = tag.toLowerCase().split('-')[0]
    if (isLocale(code)) return code
  }
  return asLocale(null)
}

export async function loadFaultTexts(locale: string): Promise<FaultTexts | null> {
  if (kept?.locale === locale) return kept.texts
  if (!isLocale(locale)) return null
  try {
    const mod = (await import(`../../../../i18n/messages/${locale}/common.json`)) as { default?: { fault?: FaultTexts }; fault?: FaultTexts }
    return (mod.default ?? mod).fault ?? null
  } catch {
    return null
  }
}

/** A text with its {name} placeholders filled (the fault texts have no plurals). */
export const fill = (s: string | undefined, values: Record<string, string> = {}): string =>
  (s ?? '').replace(/\{(\w+)\}/g, (all, k: string) => values[k] ?? all)

