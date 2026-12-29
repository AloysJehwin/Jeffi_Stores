import 'server-only'
import type { PageDoc, ThemeTokens } from '@jeffi/site-blocks'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import type { ShowcaseBusiness, ShowcaseContent } from '@/lib/showcase/types'
import { revisedSite } from '@controller/lib/showcase-builder/revisions'
import { latestCustom } from './store'
import { customDesignOn } from './switch'
import { paidFor } from './types'
import { photosFirst } from './wishes'

// What the owner's preview draws of a site's custom design: one of its two openings (with its words and the owner's
// photos), the design, or the page it replaces (before it is used, the site as it is; after, the page it had). With the
// switch off, only of a design paid for.

export type PreviewWhich = { opening?: number; old?: boolean }
export type CustomPreview = { kind: 'opening' | 'new' | 'old'; page: PageDoc; theme: ThemeTokens | null; business: ShowcaseBusiness; content: ShowcaseContent }

export function previewWhich(q: { opening?: string; old?: string }): PreviewWhich {
  const n = Number(q.opening)
  if (q.opening != null && Number.isInteger(n) && n >= 0 && n < 4) return { opening: n }
  return q.old === '1' ? { old: true } : {}
}

export async function customPreview(site: ShowcaseSiteRow, which: PreviewWhich): Promise<CustomPreview | null> {
  const d = await latestCustom(site.id)
  if (!d || (!customDesignOn() && !paidFor(d))) return null
  const own = revisedSite(site, { business: d.business ?? undefined, content: d.content ?? undefined })
  if (which.opening != null) {
    const o = d.custom.openings?.[which.opening]
    if (!o?.page) return null
    const content = { ...own.content, pictures: photosFirst(own.content.pictures, d.wishes?.photos ?? []), words: { ...own.content.words, ...o.words } }
    return { kind: 'opening', page: o.page, theme: o.theme ?? null, business: own.business, content }
  }
  if (which.old) {
    const prior = d.prior?.page ? d.prior : null
    const page = prior?.page ?? site.page ?? null
    // After the take-over the site has the new words: the old page reads the ones it had.
    const content = prior?.content ? revisedSite(site, { content: prior.content }).content : site.content
    return page ? { kind: 'old', page, theme: (prior ? prior.theme : site.theme) ?? null, business: site.business, content } : null
  }
  return d.page ? { kind: 'new', page: d.page, theme: d.theme, ...own } : null
}
