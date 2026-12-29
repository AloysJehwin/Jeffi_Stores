import type { PageDoc, ThemeTokens } from '@jeffi/site-blocks'
import type { ShowcaseWords } from '@/lib/showcase/words'
import type { RevisionMade } from '@controller/lib/showcase-builder/revisions'

// A custom design of a Showcase: made for one business from its owner's wishes, for a price, beside the live page.
// Stages, in order: wishes (asking) → openings (paying while two openings are made) → choose → building (the rest in
// the chosen style) → checking (the look check) → ready (new beside old) → taken (the new one on the site), with
// changing (the included round of changes) from ready or taken; failed (could not be made, paid back) and dropped
// (set aside by the owner) end it.

export type CustomStage = 'wishes' | 'openings' | 'choose' | 'building' | 'checking' | 'ready' | 'changing' | 'taken' | 'failed' | 'dropped'

/** Stages a background worker runs. */
export const WORKING_STAGES: readonly CustomStage[] = ['openings', 'building', 'checking', 'changing']

/** Stages past the confirm, paid for (held while the openings are made): with the switch off they go on and stay their owner's. */
export const PAID_STAGES: readonly CustomStage[] = ['openings', 'choose', 'building', 'checking', 'ready', 'changing', 'taken']
export const paidFor = (d: { stage: CustomStage } | null): boolean => !!d && PAID_STAGES.includes(d.stage)

/** What the owner asked for (wishes.ts cleans it). */
export interface CustomWishes {
  /** What the site should bring them: one sentence is enough. */
  text: string
  /** The looks they tapped (LOOKS ids). */
  looks: string[]
  /** Colours they want, as #rrggbb. */
  colours: string[]
  /** Up to three https addresses of pages they like. */
  likes: string[]
  /** What must be on it. */
  must: string
  /** What must not. */
  mustNot: string
  /** Their own photos (addresses of pictures they uploaded). */
  photos: string[]
}

/** One of the two openings: the top of the page in one look. */
export interface CustomOpening {
  /** A short name for the look. */
  name: string
  /** The one idea only this business could have. */
  idea: string
  /** DesignDirection of the studio. */
  direction: unknown
  theme: ThemeTokens
  /** The header and opening sections, drawn for the choice. */
  page: PageDoc
  /** The UI style it is drawn in, when the owner picked one. */
  look?: string | null
  /** The opening's words, shown over the site's own in its preview. */
  words?: ShowcaseWords
}

/** The checked look: what was found and what was repaired. */
export interface CustomLook {
  /** pictures: the page was looked at in a browser; code: measured from the code only. */
  checked: 'pictures' | 'code'
  findings: { section: string; problem: string; severity: 'high' | 'medium' | 'low' }[]
  repaired: string[]
  at: string
}

/** An amount with its currency (ISO 4217, upper case), as shown and charged: never converted. */
export interface Price {
  amount: number
  currency: string
}

/** The one included round of changes. */
export interface CustomChanges {
  wishes: string[]
  from: 'ready' | 'taken'
  at: string
  done: boolean
}

export interface CustomData {
  brief?: unknown
  plan?: unknown
  answers?: Record<string, unknown>
  openings?: CustomOpening[]
  chosen?: number
  look?: CustomLook
  changes?: CustomChanges
  /** After it was taken, what the site shows: this design, the one it replaced, or another from the design list. */
  live?: 'new' | 'old' | 'other'
  /** The price the owner confirmed: held while the openings are made, taken when they are ready. */
  price?: Price
  /** Why the last try failed, for the owner (a code the page words). */
  code?: string
  /** Paid tries of the openings so far: each holds the price under its own ref, so none is ever reused. */
  tries?: number
}

/** The site's design before it was taken over, to go back to. */
export interface CustomPrior {
  page: PageDoc | null
  theme: ThemeTokens | null
  studio?: RevisionMade['studio'] | null
  /** The words the site had, kept again each time the owner leaves it (its pictures and details stay with the site). */
  content?: { words?: ShowcaseWords } | null
}

export interface CustomDesign {
  id: string
  siteId: string
  ownerId: string | null
  tenantId: string | null
  stage: CustomStage
  wishes: CustomWishes
  custom: CustomData
  page: PageDoc | null
  theme: ThemeTokens | null
  business: RevisionMade['business'] | null
  content: RevisionMade['content'] | null
  studio: RevisionMade['studio'] | null
  prior: CustomPrior | null
  chargeRef: string | null
  /** What the owner paid, in the currency paid; a refund gives back exactly this. */
  charged: Price | null
  refundedAt: string | null
  attempts: number
  workerId: string | null
  /** A worker said it was alive within the lease. */
  working: boolean
  spentInr: number
  error: string | null
  createdAt: string
  updatedAt: string
  readyAt: string | null
}

/** What the owner's page shows. */
export interface CustomView {
  id: string
  stage: CustomStage
  working: boolean
  wishes: CustomWishes
  /** What it costs; null where there is no price in the wallet's currency yet. */
  price: Price | null
  paid: Price | null
  refunded: boolean
  openings: { name: string; idea: string }[]
  chosen: number | null
  /** 1 while the included round of changes is unused. */
  changesLeft: number
  changes: string[]
  live: 'new' | 'old' | 'other' | null
  look: { checked: 'pictures' | 'code'; repaired: number } | null
  /** Why the last try failed: wallet_low, ai_down, openings_failed, cannot_make, changes_failed, changes_unclear, busy. */
  code: string | null
  createdAt: string
  readyAt: string | null
}
