// What the order confirmation adds for a shopper of a store in Europe: that mail is the contract on a durable medium
// (Art. 8(7) of Directive 2011/83/EU, § 312f (2) BGB), where a link does not count (Court of Justice, C-49/11). So
// the seller, the right of withdrawal with its model form and the terms go in as text, from the store's own policies.
import 'server-only'
import { getAppRegion } from '@/lib/i18n/store-formatters'
import { isEuropeanStore, LEGAL_NOTICE } from '@/lib/legals/europe'
import type { Section } from '@/lib/legals/policies'
import { queryOne } from '@/lib/shared/db'
import type { Mail } from './recipient'
import { escapeHtml } from './shared'

const RETURNS = 'return-refund-policy'
const TERMS = 'terms-and-conditions'

export interface OrderContract {
  /** The day the goods are expected, 'YYYY-MM-DD'; null when nothing is shipped. */
  due: string | null
  /** The terms, for the end of the mail. */
  html: string
}

async function contractSections(locale: string): Promise<Section[]> {
  const [{ getStorePolicies }, { WITHDRAWAL }, { localizePolicies }, { contentLocaleFor }] = await Promise.all([
    import('@/lib/legals/store-policies'),
    import('@/lib/legals/international'),
    import('@/lib/i18n/content/site-content'),
    import('@/lib/i18n/content/overlay'),
  ])
  const own = (await getStorePolicies()).filter(p => [LEGAL_NOTICE, RETURNS, TERMS].includes(p.slug))
  // Only a store in Europe's own policies have the notice; without it these are the flagship's Indian terms.
  if (!own.some(p => p.slug === LEGAL_NOTICE)) return []
  const shown = await localizePolicies(own, await contentLocaleFor(locale))
  const sections = (slug: string) => shown.find(p => p.slug === slug)?.sections ?? []
  // By its place: a translation changes the heading.
  const withdrawal = own.find(p => p.slug === RETURNS)?.sections.findIndex(s => s.heading === WITHDRAWAL.heading) ?? -1
  return [...sections(LEGAL_NOTICE), ...sections(RETURNS).filter((_, i) => i === withdrawal), ...sections(TERMS)]
}

const sectionHtml = (s: Section) =>
  `<h4 style="margin: 16px 0 4px;">${escapeHtml(s.heading)}</h4>${[s.body].flat().map(line => `<p style="margin: 4px 0;">${escapeHtml(line)}</p>`).join('')}`

/** null outside Europe and for a business buyer, whom these rules do not cover. Never throws: the mail goes out anyway. */
export async function orderContract(order: { id?: string | null } | null, m: Mail): Promise<OrderContract | null> {
  const region = await getAppRegion().catch(() => null)
  if (!isEuropeanStore(region?.country)) return null
  const row = order?.id
    ? await queryOne<{ due: string | null; user_type: string | null }>(
        `SELECT o.estimated_delivery_date::text AS due, u.user_type
           FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = $1`,
        [order.id]
      ).catch(() => null)
    : null
  if (row?.user_type === 'business') return null
  const sections = await contractSections(m.locale).catch(err => {
    console.error('[order-confirmation] no contract terms:', (err as Error).message)
    return [] as Section[]
  })
  return {
    due: row?.due ?? null,
    html: sections.length
      ? `<div class="card" style="font-size: 12px; color: #555;"><h3>${m.t('orderConfirmation.contractTitle')}</h3><p>${m.t('orderConfirmation.contractKeep')}</p>${sections.map(sectionHtml).join('')}</div>`
      : '',
  }
}
