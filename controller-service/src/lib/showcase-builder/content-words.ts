import 'server-only'
import { isFactLabel } from '@/lib/site/studio/facts'
import type { WordSection, WordSlot } from '@/lib/site/studio'
import { wordy, wrongScript } from '@/lib/site/studio/script-check'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'

// The site's own texts (its details and lists, which the page's parts show), for the page check to find those in another
// script than its language's. Reviews are the reviewers' words and stay; so do names, addresses, hours and the
// listing's numbers.

export const CONTENT_SECTION = 'site-details'

const BUSINESS = { tagline: 'Tagline', about: 'About the business', profession: 'Kind of business' } as const
const LISTS = {
  services: { title: 'Service name', description: 'Service description' },
  faqs: { question: 'Question', answer: 'Answer' },
  stats: { label: 'What the number counts' },
  pictures: { alt: 'Picture description', caption: 'Picture caption' },
} as const

type SiteTexts = Pick<ShowcaseSiteRow, 'business' | 'content'>

/** Every text of the site's details and lists, by its place ("services.0.title"). */
export function siteTexts(site: SiteTexts): WordSlot[] {
  const out: WordSlot[] = []
  for (const [k, label] of Object.entries(BUSINESS)) {
    const v = (site.business as unknown as Record<string, unknown>)?.[k]
    if (typeof v === 'string' && wordy(v)) out.push({ id: `business.${k}`, label, value: v })
  }
  for (const [list, fields] of Object.entries(LISTS)) {
    const items = ((site.content as unknown as Record<string, unknown>)?.[list] ?? []) as Record<string, unknown>[]
    if (!Array.isArray(items)) continue
    items.forEach((item, i) => {
      // A number the listing gave is written again in the site's language by its own code (factStats).
      if (list === 'stats' && typeof item?.label === 'string' && isFactLabel(item.label)) return
      for (const [f, label] of Object.entries(fields)) {
        const v = item?.[f]
        if (typeof v === 'string' && wordy(v)) out.push({ id: `${list}.${i}.${f}`, label, value: v })
      }
    })
  }
  return out
}

/** Those not in the script of the site's language (`locale`, English when none), as one section. */
export function contentSection(site: SiteTexts, locale?: string | null): WordSection | null {
  const words = siteTexts(site).filter(w => wrongScript(w.value, locale))
  return words.length ? { id: CONTENT_SECTION, label: "The business's details, shown by the page's parts", words } : null
}
