import { getLocale, getTranslations } from 'next-intl/server'
import { priorDate, type PriorText } from './format'

/** The prior price's line (common.priorPrice) in the visitor's language; undefined outside a request. */
export async function priorText(): Promise<PriorText | undefined> {
  try {
    const [t, locale] = await Promise.all([getTranslations('common.priorPrice'), getLocale()])
    return (p, price) => (p.since ? t('since', { date: priorDate(p.since, locale), price }) : t('label', { price }))
  } catch {
    return undefined
  }
}
