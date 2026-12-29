import { randomBytes } from 'crypto'
import { checkShowcaseSlug, createShowcaseDraft, type ShowcaseSiteRow } from '@/lib/showcase/store'
import { themeIdOf, themeOfDirection } from '@/lib/site/themes/catalog'
import type { ShowcaseBusiness } from '@/lib/showcase/types'

// The call's draft. A new draft wears a ready-made design (showcase-builder/pick.ts); a site made before it may still
// wear an older theme look, which wornTheme names.

/** The theme a studio direction wears (`style.palette`), when it came from one. */
export function wornTheme(direction: unknown): string | null {
  const t = themeOfDirection(direction)
  return t ? themeIdOf(t.style, t.palette.id) : null
}

const slugBase = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')

/** A free site address from the business name (then with the city, then a short random tail). */
export async function freeSlug(name: string, city?: string | null): Promise<string> {
  const base = slugBase(name).length >= 3 ? slugBase(name) : `biz-${slugBase(name) || 'site'}`.slice(0, 40)
  const tries = [base, ...(city ? [`${base}-${slugBase(city)}`.slice(0, 58)] : []), ...Array.from({ length: 4 }, () => `${base}-${randomBytes(3).toString('hex')}`)]
  for (const slug of tries) if ((await checkShowcaseSlug(slug)).ok) return slug
  return `site-${randomBytes(6).toString('hex')}`
}

/** A new draft held by the outreach owner. */
export async function createOutreachDraft(ownerId: string, business: ShowcaseBusiness, city?: string | null): Promise<ShowcaseSiteRow> {
  for (let i = 0; i < 3; i++) {
    const r = await createShowcaseDraft({ ownerId, tenantId: null, slug: await freeSlug(business.name, city), business })
    if (r.ok) return r.site
  }
  throw new Error('No free site address for this business')
}
