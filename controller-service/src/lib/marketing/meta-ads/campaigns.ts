import { z } from 'zod'
import type { ChangeActor } from '@/lib/channels/types'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { MadsCampaignSpecSchema, type MadsCampaignSpec } from '@/lib/meta-ads/campaign-spec'
import { createMetaCampaign, loadWizardBootstrap } from '@/lib/meta-ads/campaigns'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner-id'
import { platformBrandName } from '@/lib/catalog/brand'

// New campaigns for ecom: Engagement or Traffic only (ecom has no pixel or catalogue), every ad pointing at an ecom page.
// Always created paused; in validate mode "create" is only validated by Meta and logged.

export const ECOM_OBJECTIVES = ['OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT'] as const

const onEcomHost = (link: string | undefined) => {
  if (!link) return true
  try {
    return new URL(link).host === new URL(ecomOrigin()).host
  } catch {
    return false
  }
}

export const EcomMetaCampaignSchema = z.object({
  mode: z.enum(['preview', 'create']),
  spec: MadsCampaignSpecSchema.superRefine((s, ctx) => {
    if (!(ECOM_OBJECTIVES as readonly string[]).includes(s.objective)) ctx.addIssue({ code: 'custom', path: ['objective'], message: 'Use Engagement or Traffic.' })
    if (s.creative.kind === 'catalog') ctx.addIssue({ code: 'custom', path: ['creative'], message: 'Catalogue ads are not available for ecom.' })
    if (s.creative.kind !== 'catalog' && !onEcomHost(s.creative.link)) ctx.addIssue({ code: 'custom', path: ['creative', 'link'], message: `Link to a page on ${new URL(ecomOrigin()).host}.` })
  }),
})
export type EcomMetaCampaignInput = z.infer<typeof EcomMetaCampaignSchema>

export const createEcomMetaCampaign = (spec: MadsCampaignSpec, actor: ChangeActor, preview: boolean) =>
  createMetaCampaign(spec, actor, preview, { owner: ECOM_SOCIAL_OWNER })

/** What the builder starts from: the ecom origin and brand, and the ad account's currency, Page and default location. */
export async function ecomMetaBuilderBootstrap() {
  return { origin: ecomOrigin(), brand: platformBrandName(), bootstrap: await loadWizardBootstrap(ECOM_SOCIAL_OWNER) }
}
