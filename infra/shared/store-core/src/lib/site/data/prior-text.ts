import { getLocale, getTranslations } from 'next-intl/server'
import { priorDate, type PriorText } from './format'

/** The prior price's line (common.priorPrice) in the visitor's language; undefined outside a request. `timeZone`: the
 *  store's (siteFormat), India's when left out. */
export async function priorText(timeZone?: string): Promise<PriorText | undefined> {
  try {
    const [t, locale] = await Promise.all([getTranslations('common.priorPrice'), getLocale()])
    return (p, price) => (p.since ? t('since', { date: priorDate(p.since, locale, timeZone), price }) : t('label', { price }))
  } catch {
    return undefined
  }
}
