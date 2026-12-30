import type { UiStyleId } from '../../studio/ui-styles'
import type { Trade } from '@/lib/showcase/words'

// The ready-made Showcase designs: a design is a list of section versions of one look, each version a section written
// once (infra/scripts/site-themes/showcase/<look>/<kind>.<variant>.jsx) that reads every word through <Words>. A version
// may need something of the business (a photo, three works, prices); a page is made only of versions whose needs it
// meets, so no picture place stays empty and no row stays half full.

export const SECTION_KINDS = ['header', 'opening', 'services', 'why', 'story', 'numbers', 'work', 'reviews', 'steps', 'questions', 'visit', 'call', 'contact', 'footer'] as const
export type SectionKind = (typeof SECTION_KINDS)[number]
export const isSectionKind = (v: unknown): v is SectionKind => (SECTION_KINDS as readonly unknown[]).includes(v)

/** Kinds every page keeps: the header, the opening and the contact section (it holds the form). */
export const KEPT_KINDS: readonly SectionKind[] = ['header', 'opening', 'contact']

/**
 * What a version can need of the business. photo: a picture for the page (a work photo or one added); photos3: three;
 * work3: three works; reviews2: two reviews; rating: a review with its rating; hours; map: an address to find;
 * prices: most services priced (two at least); services3: three services; story: a story of its own (about, or the
 * story word); numbers2: two numbers.
 */
export const NEEDS = ['photo', 'photos3', 'work3', 'reviews2', 'rating', 'hours', 'map', 'prices', 'services3', 'story', 'numbers2'] as const
export type Need = (typeof NEEDS)[number]
export const isNeed = (v: unknown): v is Need => (NEEDS as readonly unknown[]).includes(v)

/** The business's facts a version shows: each is shown once on a page. */
export const FACTS = ['phone', 'email', 'address', 'hours'] as const
export type Fact = (typeof FACTS)[number]
export const isFact = (v: unknown): v is Fact => (FACTS as readonly unknown[]).includes(v)

export interface SectionVersion {
  /** `glass/opening.photo` */
  id: string
  look: UiStyleId
  kind: SectionKind
  variant: string
  /** What the owner sees in the section list. */
  label: string
  needs: Need[]
  /** The facts it shows (each fact is shown by one section of a page). */
  facts: Fact[]
  source: string
}

export interface ShowcaseDesign {
  /** `glass-local` */
  id: string
  look: UiStyleId
  /** The approach it follows (studio/plan-showcase.ts SHOWCASE_APPROACHES). */
  plan: string
  name: string
  /** Version ids in page order: the header first, the footer last. */
  sections: string[]
  /** The trades it suits best (any trade may wear it). */
  trades: Trade[]
  /** What it needs to look as meant: a business without it is offered other designs first. */
  needs: Need[]
  /** Kinds of business it was made for (trades.ts), offered to them first. */
  kinds?: string[]
}

/** A look's versions as the generator writes them (versions/<look>.json). */
export interface ShowcaseVersionFile {
  version: 1
  look: UiStyleId
  versions: SectionVersion[]
}
