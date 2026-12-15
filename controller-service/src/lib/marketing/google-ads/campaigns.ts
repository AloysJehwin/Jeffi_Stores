import { z } from 'zod'
import { CampaignSpecSchema, specProblems, type CampaignSpec } from '@/lib/google-ads/campaign-spec'
import { budgetOps, createCampaign, loadCampaignSettings, statusOps, type CreatePreview, type CreateResult } from '@/lib/google-ads/campaigns'
import { prepareImagesFromUrls, type PreparedImages } from '@/lib/google-ads/assets'
import { AdsMutationError, runMutation, type ChangeActor, type MutationPlan } from '@/lib/google-ads/mutate'
import type { GoogleAdsClient } from '@/lib/google-ads/client'
import { fetchPublic } from '@/lib/shared/safe-fetch'
import { ecomAdsClient, type WriteMode } from './account'
import { ecomChangeSink, logEcomChange } from './change-log'

// Campaigns in ecom's account: Search, Performance Max without a product feed (images by URL, search themes as the
// audience signal) and YouTube video ads (Demand Gen with a video ad, logo by URL). Every campaign is created paused,
// whatever the request says; enabling one is its own action and
// must name the daily budget the server reads back. In validate mode nothing reaches the account (validateOnly).

const MAX_IMAGE_BYTES = 15 * 1024 * 1024
const ALLOWED_TYPES = ['SEARCH', 'PERFORMANCE_MAX', 'DEMAND_GEN'] as const

export const EcomCreateSchema = z.object({
  spec: CampaignSpecSchema,
  imageUrls: z.array(z.string().trim().url().max(1000)).max(10).default([]),
  logoUrl: z.string().trim().url().max(1000).nullable().optional(),
  mode: z.enum(['preview', 'create']).default('preview'),
})
export type EcomCreateInput = z.infer<typeof EcomCreateSchema>

export const EcomActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('pause') }),
  z.object({ action: z.literal('enable'), confirmBudget: z.number().finite().positive() }),
  z.object({ action: z.literal('budget'), dailyBudget: z.number().finite().min(1).max(10_000_000) }),
])
export type EcomAction = z.infer<typeof EcomActionSchema>

export class EcomAdsInputError extends Error {
  constructor(message: string, readonly status = 400, readonly extra: Record<string, unknown> = {}) {
    super(message)
  }
}

/** Images a user typed in are fetched like any outside URL: public hosts only, size-capped. */
const publicFetch = (async (input: RequestInfo | URL) => {
  const { bytes, type } = await fetchPublic(String(input), MAX_IMAGE_BYTES)
  return new Response(new Uint8Array(bytes), { headers: { 'content-type': type } })
}) as typeof fetch

/** The spec as it may be sent: paused, and for Performance Max with no feed or store images. */
export function ecomSpec(input: CampaignSpec): CampaignSpec {
  if (!(ALLOWED_TYPES as readonly string[]).includes(input.type)) throw new EcomAdsInputError('Only Search, Performance Max and YouTube video campaigns are available here.')
  const spec: CampaignSpec = { ...input, status: 'PAUSED', listing: undefined }
  if (spec.type === 'PERFORMANCE_MAX') {
    if (!spec.assetGroup) throw new EcomAdsInputError('Set up the asset group')
    spec.assetGroup = { ...spec.assetGroup, feedOnly: false, imageIds: [], useStoreLogo: false }
  }
  if (spec.type === 'DEMAND_GEN') {
    if (spec.imageAd?.format !== 'video') throw new EcomAdsInputError('Demand Gen is only available here as a YouTube video ad.')
    spec.imageAd = { ...spec.imageAd, imageIds: [], audiences: [] }
  }
  return spec
}

export function ecomSpecProblems(spec: CampaignSpec, imageUrls: string[], logoUrl: string | null | undefined): string[] {
  const out = specProblems(spec, undefined, { feedless: true })
  if (spec.type === 'PERFORMANCE_MAX') {
    if (!imageUrls.length) out.push('Add at least one image link')
    if (!logoUrl) out.push('Add the logo link')
  }
  if (spec.type === 'DEMAND_GEN' && !logoUrl) out.push('Add the logo link')
  return out
}

type CreateOutcome =
  | ({ kind: 'preview' } & CreatePreview)
  | ({ kind: 'validated' } & CreatePreview)
  | ({ kind: 'created' } & CreateResult)

async function images(spec: CampaignSpec, input: EcomCreateInput): Promise<PreparedImages | null> {
  if (spec.type === 'DEMAND_GEN') {
    const logo = await prepareImagesFromUrls([], input.logoUrl ?? null, publicFetch)
    if (!logo.logo) throw new EcomAdsInputError('The logo link could not be used.')
    return logo
  }
  if (spec.type !== 'PERFORMANCE_MAX') return null
  const prepared = await prepareImagesFromUrls(input.imageUrls, input.logoUrl ?? null, publicFetch)
  if (!prepared.landscape.length) throw new EcomAdsInputError('None of the image links could be used.')
  if (!prepared.logo) throw new EcomAdsInputError('The logo link could not be used.')
  return prepared
}

const validatedEntry = (spec: CampaignSpec) => ({
  action: 'campaign.create' as const,
  entityType: 'campaign' as const,
  entityId: null,
  summary: `Validated ${spec.type.replace('_', ' ').toLowerCase()} campaign "${spec.name}" (not created)`,
  request: { type: spec.type, name: spec.name, dailyBudget: spec.dailyBudget },
})

export async function createEcomCampaign(input: EcomCreateInput, actor: ChangeActor, deps: { client?: { ads: GoogleAdsClient; writeMode: WriteMode } } = {}): Promise<CreateOutcome> {
  const spec = ecomSpec(input.spec)
  const problems = ecomSpecProblems(spec, input.imageUrls, input.logoUrl)
  if (problems.length) throw new EcomAdsInputError(problems[0], 400, { problems: problems.map(message => ({ message, code: 'INVALID' })) })
  const { ads, writeMode } = deps.client ?? (await ecomAdsClient())
  const ctx = { customerId: ads.customerId, feedless: true, images: await images(spec, input) }

  if (input.mode === 'preview') {
    return { kind: 'preview', ...((await createCampaign(spec, ctx, actor, { client: ads, preview: true })) as CreatePreview) }
  }
  if (writeMode === 'validate') {
    try {
      const preview = (await createCampaign(spec, ctx, actor, { client: ads, preview: true })) as CreatePreview
      await logEcomChange(validatedEntry(spec), actor, 'validated', { operations: preview.operations }, null)
      return { kind: 'validated', ...preview }
    } catch (e) {
      if (e instanceof AdsMutationError) await logEcomChange(validatedEntry(spec), actor, 'rejected', null, e)
      throw e
    }
  }
  return { kind: 'created', ...((await createCampaign(spec, ctx, actor, { client: ads, sink: ecomChangeSink })) as CreateResult) }
}

/** One write: committed in live mode, only validated (and logged so) in validate mode. */
export async function runEcomWrite(plan: MutationPlan, actor: ChangeActor, ads: GoogleAdsClient, writeMode: WriteMode) {
  if (writeMode === 'live') {
    const r = await runMutation(plan, actor, { client: ads, sink: ecomChangeSink })
    return { committed: r.committed, validated: false }
  }
  try {
    await runMutation(plan, actor, { client: ads, preview: true })
  } catch (e) {
    if (e instanceof AdsMutationError) await logEcomChange({ ...plan, summary: `${plan.summary} (not applied)` }, actor, 'rejected', null, e)
    throw e
  }
  await logEcomChange({ ...plan, summary: `${plan.summary} (validated only, not applied)` }, actor, 'validated', null, null)
  return { committed: false, validated: true }
}

export async function ecomCampaignAction(
  campaignId: string,
  action: EcomAction,
  actor: ChangeActor,
  deps: { client?: { ads: GoogleAdsClient; writeMode: WriteMode } } = {}
) {
  if (!/^\d{1,20}$/.test(campaignId)) throw new EcomAdsInputError('Invalid campaign id')
  const { ads, writeMode } = deps.client ?? (await ecomAdsClient())
  const s = await loadCampaignSettings(ads, campaignId)
  if (!s) throw new EcomAdsInputError('Campaign not found', 404)
  const base = { entityType: 'campaign' as const, entityId: campaignId }

  if (action.action === 'budget') {
    if (s.budgetShared) throw new EcomAdsInputError('This campaign uses a shared budget. Change it in Google Ads.')
    const ops = budgetOps(s, action.dailyBudget)
    const plan: MutationPlan = {
      ...base,
      action: 'campaign.budget',
      summary: `Daily budget of "${s.name}" from ${s.dailyBudget ?? '-'} to ${action.dailyBudget}`,
      request: { from: s.dailyBudget, to: action.dailyBudget },
      operations: ops.operations,
      labels: ops.labels,
    }
    return { ...(await runEcomWrite(plan, actor, ads, writeMode)), writeMode, dailyBudget: action.dailyBudget }
  }

  const status = action.action === 'enable' ? 'ENABLED' : 'PAUSED'
  if (action.action === 'enable') {
    // The confirm showed a budget; it must be the one the campaign has now.
    if (s.dailyBudget == null || Math.abs(s.dailyBudget - action.confirmBudget) > 0.005) {
      throw new EcomAdsInputError('The daily budget changed. Check it and confirm again.', 409, { dailyBudget: s.dailyBudget })
    }
  }
  const ops = statusOps(ads.customerId, { kind: 'campaign', campaignId }, status)
  const plan: MutationPlan = {
    ...base,
    action: 'campaign.status',
    summary: `${status === 'ENABLED' ? 'Enabled' : 'Paused'} "${s.name}"${status === 'ENABLED' ? ` at ${s.dailyBudget} a day` : ''}`,
    request: { status, dailyBudget: s.dailyBudget },
    operations: ops.operations,
    labels: ops.labels,
  }
  return { ...(await runEcomWrite(plan, actor, ads, writeMode)), writeMode, status }
}
