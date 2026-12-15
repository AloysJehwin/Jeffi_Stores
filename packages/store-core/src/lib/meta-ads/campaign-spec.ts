import { z } from 'zod'
import { CTA_TYPES, TEXT_LIMITS } from './creative-spec'

// Client-safe shape of a new Meta campaign (the wizard, its drafts and the route share it), and the
// changes the console makes to existing campaigns, ad sets and ads. Everything is created PAUSED;
// only Launch sets it running.

export const OBJECTIVES = ['OUTCOME_SALES', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT'] as const
export type Objective = (typeof OBJECTIVES)[number]

/** Optimisation goals per objective; the first is the default. */
export const GOALS = {
  OUTCOME_SALES: ['OFFSITE_CONVERSIONS', 'LANDING_PAGE_VIEWS', 'LINK_CLICKS'],
  OUTCOME_TRAFFIC: ['LANDING_PAGE_VIEWS', 'LINK_CLICKS', 'REACH'],
  OUTCOME_ENGAGEMENT: ['POST_ENGAGEMENT', 'REACH'],
} as const satisfies Record<Objective, readonly string[]>
export const ALL_GOALS = ['OFFSITE_CONVERSIONS', 'LANDING_PAGE_VIEWS', 'LINK_CLICKS', 'REACH', 'POST_ENGAGEMENT'] as const
export type Goal = (typeof ALL_GOALS)[number]

export const BID_STRATEGIES = ['LOWEST_COST_WITHOUT_CAP', 'COST_CAP'] as const
export const BUDGET_LEVELS = ['campaign', 'adset'] as const
export const BUDGET_TYPES = ['daily', 'lifetime'] as const
export const PLATFORMS = ['facebook', 'instagram'] as const
export const GENDERS = ['all', 'male', 'female'] as const
export const GEO_TYPES = ['country', 'region', 'city'] as const

/** Meta refuses smaller daily budgets for INR ad sets; lifetime budgets need this much per day. */
export const MIN_DAILY = 100
export const AGE = { min: 18, max: 65, advantageMinCap: 25 } as const

const metaId = z.string().regex(/^\d{1,30}$/)
const httpsUrl = z.string().trim().url().max(2000).refine(u => /^https:\/\//i.test(u), 'Use an https:// link')
const when = z.string().datetime({ offset: true }).nullable()
const amount = z.number().positive().max(100_000_000)

export const GeoTargetSchema = z.object({
  key: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(200),
  type: z.enum(GEO_TYPES),
  countryCode: z.string().max(4).nullable().optional(),
})
export type GeoTarget = z.infer<typeof GeoTargetSchema>

const ImageCreative = z.object({
  kind: z.literal('image'),
  productId: z.string().uuid().nullable().default(null),
  imageUrl: httpsUrl,
  link: httpsUrl,
  message: z.string().trim().min(1, 'Add the primary text').max(TEXT_LIMITS.message.max),
  headline: z.string().trim().min(1, 'Add a headline').max(TEXT_LIMITS.headline),
  description: z.string().trim().max(TEXT_LIMITS.description).default(''),
  cta: z.enum(CTA_TYPES),
})

/** Advantage+ catalogue ad: products from a set of the store's Meta catalogue, shown to likely buyers. */
const CatalogCreative = z.object({
  kind: z.literal('catalog'),
  productSetId: metaId,
  link: httpsUrl,
  message: z.string().trim().min(1, 'Add the primary text').max(TEXT_LIMITS.message.max),
  headline: z.string().trim().max(TEXT_LIMITS.headline).default(''),
  description: z.string().trim().max(TEXT_LIMITS.description).default(''),
  cta: z.enum(CTA_TYPES),
})

/** An existing published Facebook or Instagram post used as the ad (loaded server-side from the caller's own posts). */
const PostCreative = z.object({
  kind: z.literal('post'),
  postId: z.string().uuid(),
  cta: z.enum(CTA_TYPES).optional(),
  link: httpsUrl.optional(),
})

export const MadsCampaignSpecSchema = z.object({
  name: z.string().trim().min(1, 'Name the campaign').max(200),
  objective: z.enum(OBJECTIVES),
  goal: z.enum(ALL_GOALS).nullable().default(null),
  bidStrategy: z.enum(BID_STRATEGIES).default('LOWEST_COST_WITHOUT_CAP'),
  costCap: amount.nullable().default(null),
  budget: z.object({ level: z.enum(BUDGET_LEVELS), type: z.enum(BUDGET_TYPES), amount }),
  schedule: z.object({ start: when.default(null), end: when.default(null) }),
  audience: z.object({
    locations: z.array(GeoTargetSchema).min(1, 'Add at least one location').max(50),
    ageMin: z.number().int().min(AGE.min).max(AGE.max),
    ageMax: z.number().int().min(AGE.min).max(AGE.max),
    gender: z.enum(GENDERS).default('all'),
    advantage: z.boolean().default(true),
  }),
  placements: z.object({ automatic: z.boolean().default(true), platforms: z.array(z.enum(PLATFORMS)).max(2).default([]) }),
  creative: z.discriminatedUnion('kind', [ImageCreative, CatalogCreative, PostCreative]),
  adSetName: z.string().trim().max(200).default(''),
  adName: z.string().trim().max(200).default(''),
})
export type MadsCampaignSpec = z.infer<typeof MadsCampaignSpecSchema>
export type MadsCampaignInput = z.input<typeof MadsCampaignSpecSchema>

/** GET /api/admin/meta-ads/campaigns: what the wizard needs from the store and its ad account. */
export interface MadsWizardBootstrap {
  currency: string
  adAccountId: string
  pixelId: string | null
  page: { id: string; name: string | null; instagram: boolean } | null
  catalog: { id: string; name: string } | null
  productSets: { id: string; name: string; count: number | null }[]
  productSetsError: string | null
  /** The storefront's https home page (catalogue ads link there; Meta swaps in each product's link). */
  storeUrl: string
  defaultLocation: GeoTarget
}

/** What the wizard autosaves: the spec as typed so far, the step and the picked product. */
export interface MadsDraftFields {
  spec: MadsCampaignInput
  step: number
  product?: { id: string; name: string; slug: string; description: string | null; images: string[] } | null
}

export interface SpecContext {
  pixelId?: string | null
  hasPage?: boolean
  hasInstagram?: boolean
  hasCatalog?: boolean
  now?: Date
}

const DAY = 86_400_000
export const goalOf = (s: Pick<MadsCampaignSpec, 'objective' | 'goal'>): Goal =>
  s.goal && (GOALS[s.objective] as readonly string[]).includes(s.goal) ? s.goal : GOALS[s.objective][0]

/** Whole days the schedule runs (at least 1), for lifetime budgets. */
export function scheduleDays(s: { start: string | null; end: string | null }, now = new Date()): number | null {
  if (!s.end) return null
  const start = s.start ? new Date(s.start).getTime() : now.getTime()
  return Math.max(1, Math.ceil((new Date(s.end).getTime() - start) / DAY))
}

/** What stops the campaign from being created, in words the admin can act on. */
export function specProblems(s: MadsCampaignSpec, ctx: SpecContext = {}): string[] {
  const out: string[] = []
  const now = ctx.now ?? new Date()
  const { start, end } = s.schedule
  if (s.budget.type === 'lifetime' && !end) out.push('A lifetime budget needs an end date.')
  if (end && new Date(end).getTime() <= now.getTime()) out.push('The end date has passed.')
  if (start && end && new Date(end).getTime() <= new Date(start).getTime()) out.push('End the campaign after it starts.')
  if (s.budget.type === 'daily' && s.budget.amount < MIN_DAILY) out.push(`Use a daily budget of at least ${MIN_DAILY}.`)
  if (s.budget.type === 'lifetime') {
    const days = scheduleDays(s.schedule, now)
    if (days && s.budget.amount < MIN_DAILY * days) out.push(`A lifetime budget over ${days} days needs at least ${MIN_DAILY * days}.`)
  }
  if (s.bidStrategy === 'COST_CAP' && !s.costCap) out.push('Set the cost per result to aim for.')
  const a = s.audience
  if (a.ageMin > a.ageMax) out.push('The minimum age is above the maximum.')
  if (a.advantage && a.ageMin > AGE.advantageMinCap) out.push(`With Advantage+ audience the minimum age can be at most ${AGE.advantageMinCap}.`)
  if (!s.placements.automatic && !s.placements.platforms.length) out.push('Pick Facebook, Instagram or both.')
  if (!s.placements.automatic && s.placements.platforms.includes('instagram') && ctx.hasInstagram === false)
    out.push('Connect an Instagram account under Social to run on Instagram, or use automatic placements.')
  const c = s.creative
  const post = c.kind === 'post'
  if (c.kind === 'post') {
    if (s.objective === 'OUTCOME_SALES') out.push('A post ad runs in an Engagement or Traffic campaign.')
    if (s.objective === 'OUTCOME_TRAFFIC' && !c.link) out.push('Add the link the post sends people to.')
  }
  if (!post && s.objective === 'OUTCOME_ENGAGEMENT') out.push('Engagement campaigns promote an existing post.')
  if (!post && s.objective === 'OUTCOME_SALES' && ctx.pixelId === null) out.push('Sales campaigns need the store pixel: set it on the Conversions API tab.')
  if (!post && goalOf(s) === 'LANDING_PAGE_VIEWS' && ctx.pixelId === null) out.push('Landing page views need the store pixel; optimise for link clicks instead.')
  if (ctx.hasPage === false) out.push('Connect a Facebook Page under Social first; Meta ads run from a Page.')
  if (s.creative.kind === 'catalog') {
    if (s.objective !== 'OUTCOME_SALES') out.push('Catalogue ads run in Sales campaigns.')
    if (ctx.hasCatalog === false) out.push('Connect a Meta catalogue under Social first.')
  }
  return out
}

// ---- Changes to existing campaigns, ad sets and ads ----

const level = z.enum(['campaign', 'adset', 'ad'])
export const MadsControlSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('edit'),
    level,
    id: metaId,
    name: z.string().trim().min(1).max(200).optional(),
    budget: z.object({ type: z.enum(BUDGET_TYPES), amount }).optional(),
    start: when.optional(),
    end: when.optional(),
  }),
  z.object({ action: z.literal('duplicate'), level, id: metaId }),
  z.object({ action: z.literal('archive'), level, id: metaId }),
  z.object({ action: z.literal('delete'), level, id: metaId }),
  z.object({ action: z.literal('launch'), id: metaId }),
])
export type MadsControl = z.infer<typeof MadsControlSchema>

// ---- AI copy ----

export const COPY_COUNTS = { primaryTexts: 3, headlines: 5, descriptions: 3 } as const
export const MadsCopyContextSchema = z.object({
  productNames: z.array(z.string().trim().max(200)).max(10).default([]),
  link: z.string().max(500).nullable().default(null),
  objective: z.enum(OBJECTIVES).default('OUTCOME_SALES'),
  notes: z.string().max(1000).nullable().default(null),
  facts: z.array(z.string().trim().max(200)).max(10).default([]),
})
export type MadsCopyContext = z.infer<typeof MadsCopyContextSchema>
export interface MadsCopyResult {
  primaryTexts: string[]
  headlines: string[]
  descriptions: string[]
  dropped: number
}
