import 'server-only'
import { isFactLabel } from '@/lib/site/studio/facts'
import type { WordSection, WordSlot } from '@/lib/site/studio'
import { wordy, wrongScript } from '@/lib/site/studio/script-check'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import { controlPlanePool } from '@/lib/tenant-registry'

// The site's own texts (its details and lists, which the page's parts show) in another script than its language's: the
// words pass writes them again in it beside the page's words, so a language chosen late counts for what was written
// before. Reviews are the reviewers' words and stay; so do names, addresses, hours and the listing's numbers.

export const CONTENT_SECTION = 'site-details'

const BUSINESS = { tagline: 'Tagline', about: 'About the business', profession: 'Kind of business' } as const
const LISTS = {
  services: { title: 'Service name', description: 'Service description' },
  faqs: { question: 'Question', answer: 'Answer' },
  stats: { label: 'What the number counts' },
  pictures: { alt: 'Picture description', caption: 'Picture caption' },
} as const

type SiteTexts = Pick<ShowcaseSiteRow, 'business' | 'content'>

/** Every text of the site's details and lists the words pass may write, by its place ("services.0.title"). */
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

/** Those not in the script of the site's language (`locale`, English when none), as one section of the words pass. */
export function contentSection(site: SiteTexts, locale?: string | null): WordSection | null {
  const words = siteTexts(site).filter(w => wrongScript(w.value, locale))
  return words.length ? { id: CONTENT_SECTION, label: "The business's details, shown by the page's parts", words } : null
}

/** Writes the new texts in, each only where it still reads as when the pass began (a starter list may land meanwhile); how many changed. */
export async function applyContentWords(siteId: string, slots: WordSlot[], words: Record<string, string>): Promise<number> {
  let changed = 0
  for (const s of slots) {
    const to = words[s.id]
    if (!to || to === s.value) continue
    const [where, ...rest] = s.id.split('.')
    const column = where === 'business' ? 'business' : 'content'
    const path = where === 'business' ? rest : [where, ...rest]
    const r = await controlPlanePool().query(
      `UPDATE showcase_sites SET ${column} = jsonb_set(${column}, $2::text[], to_jsonb($3::text)), updated_at = now() WHERE id = $1 AND ${column} #>> $2::text[] = $4`,
      [siteId, path, to, s.value]
    )
    changed += r.rowCount ?? 0
  }
  return changed
}
