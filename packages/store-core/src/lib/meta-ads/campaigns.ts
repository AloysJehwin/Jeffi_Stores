import { countryInfo } from '@jeffi/i18n'
import { queryOne } from '@/lib/shared/db'
import type { ChangeOutcome } from '@/lib/channels/change-log'
import type { ChangeActor } from '@/lib/channels/types'
import { loadBrandGate } from '@/lib/channels/brand-approvals'
import { listedSql } from '@/lib/channels/product-choice'
import { errorText } from '@/lib/channels/sync-run'
import { asJpegOrPng } from '@/lib/shared/image-compat'
import { savedCatalog } from '@/lib/social/catalog'
import { catalogBaseUrl } from '@/lib/shared/customer-links'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { MetaApiError, actOf, metaAdsGraph, metaAdsTenantKey, toMinor, type MetaGraph } from './client'
import { createAd, createAdCreative, fetchImageBytes, metaPageForAds, objectStorySpec, uploadAdImage, type MetaPage } from './creative'
import { utmLink, utmTags } from './creative-spec'
import { AGE, GEO_TYPES, goalOf, specProblems, type GeoTarget, type MadsCampaignSpec, type MadsWizardBootstrap } from './campaign-spec'
import { mirrorCampaign, refreshCampaign } from './sync'
import { isEcomMetaAds, metaChangeRunner, socialOwnerOfMetaAds } from './owner'
import { loadPromotablePost, postCreativeParams, postEligibility, postLabel } from './post-creative'

// New campaigns from the console: campaign -> ad set -> creative -> ad through the Marketing API,
// every object PAUSED (Launch in manage.ts sets them running). The preview asks Meta to validate the
// campaign and creative (validate_only) and estimates the audience; an ad set cannot be validated
// before its campaign exists, so a failure part-way through deletes the new campaign again.

const VALIDATE = { execution_options: ['validate_only'] }
export const INDIA: GeoTarget = { key: 'IN', name: 'India', type: 'country', countryCode: 'IN' }

/** The whole of the store's own country, where a new campaign reaches unless the admin picks places. */
export function homeLocation(country: string): GeoTarget {
  const code = String(country ?? '').trim().toUpperCase()
  const name = countryInfo(code)?.english
  return name ? { key: code, name, type: 'country', countryCode: code } : INDIA
}

const budgetKey = (s: MadsCampaignSpec) => (s.budget.type === 'daily' ? 'daily_budget' : 'lifetime_budget')

export function targetingOf(s: MadsCampaignSpec): Record<string, unknown> {
  const a = s.audience
  const of = (t: GeoTarget['type']) => a.locations.filter(l => l.type === t)
  const geo: Record<string, unknown> = {}
  if (of('country').length) geo.countries = of('country').map(l => l.key)
  if (of('region').length) geo.regions = of('region').map(l => ({ key: l.key }))
  if (of('city').length) geo.cities = of('city').map(l => ({ key: l.key }))
  return {
    geo_locations: geo,
    // Advantage+ audience treats age and gender as suggestions; only a minimum age up to 25 stays a hard limit.
    age_min: a.advantage ? Math.min(a.ageMin, AGE.advantageMinCap) : a.ageMin,
    age_max: a.advantage ? AGE.max : a.ageMax,
    ...(!a.advantage && a.gender !== 'all' ? { genders: [a.gender === 'male' ? 1 : 2] } : {}),
    targeting_automation: { advantage_audience: a.advantage ? 1 : 0 },
    ...(s.placements.automatic ? {} : { publisher_platforms: s.placements.platforms }),
  }
}

export function campaignParams(s: MadsCampaignSpec, ctx: { catalogId?: string | null } = {}): Record<string, unknown> {
  const cbo = s.budget.level === 'campaign'
  return {
    name: s.name,
    objective: s.objective,
    status: 'PAUSED',
    buying_type: 'AUCTION',
    special_ad_categories: [],
    ...(cbo ? { [budgetKey(s)]: String(toMinor(s.budget.amount)), bid_strategy: s.bidStrategy } : { is_adset_budget_sharing_enabled: false }),
    ...(s.creative.kind === 'catalog' && ctx.catalogId ? { promoted_object: { product_catalog_id: ctx.catalogId } } : {}),
    ...(s.creative.kind === 'post' ? { adlabels: [{ name: postLabel(s.creative.postId) }] } : {}),
  }
}

export function adSetParams(s: MadsCampaignSpec, campaignId: string, ctx: { pixelId?: string | null; pageId?: string | null } = {}): Record<string, unknown> {
  const cbo = s.budget.level === 'campaign'
  const engagement = s.objective === 'OUTCOME_ENGAGEMENT'
  const sales = s.objective === 'OUTCOME_SALES'
  return {
    name: s.adSetName || `${s.name} - ad set`,
    campaign_id: campaignId,
    status: 'PAUSED',
    billing_event: 'IMPRESSIONS',
    optimization_goal: goalOf(s),
    destination_type: engagement ? 'ON_POST' : 'WEBSITE',
    targeting: targetingOf(s),
    ...(cbo ? {} : { [budgetKey(s)]: String(toMinor(s.budget.amount)), bid_strategy: s.bidStrategy }),
    ...(s.bidStrategy === 'COST_CAP' && s.costCap ? { bid_amount: String(toMinor(s.costCap)) } : {}),
    ...(s.schedule.start ? { start_time: s.schedule.start } : {}),
    ...(s.schedule.end ? { end_time: s.schedule.end } : {}),
    ...(engagement && ctx.pageId ? { promoted_object: { page_id: ctx.pageId } } : {}),
    ...(sales && ctx.pixelId
      ? {
          promoted_object: {
            pixel_id: ctx.pixelId,
            custom_event_type: 'PURCHASE',
            ...(s.creative.kind === 'catalog' ? { product_set_id: s.creative.productSetId } : {}),
          },
        }
      : {}),
  }
}

/** Catalogue (dynamic product) creative: Meta fills each product's name, image, price and link. */
export function catalogCreativeParams(s: MadsCampaignSpec, page: MetaPage, adsetId: string): Record<string, unknown> {
  const c = s.creative
  if (c.kind !== 'catalog') throw new Error('Not a catalogue ad')
  return {
    product_set_id: c.productSetId,
    url_tags: utmTags(adsetId),
    object_story_spec: {
      page_id: page.pageId,
      ...(page.igUserId ? { instagram_user_id: page.igUserId } : {}),
      template_data: {
        link: c.link,
        message: c.message,
        name: c.headline || '{{product.name}}',
        description: c.description || '{{product.current_price}}',
        call_to_action: { type: c.cta },
        multi_share_end_card: false,
      },
    },
  }
}

const socialOwnerFor = (owner: string) => socialOwnerOfMetaAds(owner)
const adName = (s: MadsCampaignSpec) => s.adName || `${s.name} - ad`

/** Audience size Meta expects for the targeting; a 400 means the targeting itself is wrong. */
export async function audienceEstimate(graph: MetaGraph, account: string, s: MadsCampaignSpec, pixelId: string | null, pageId?: string | null): Promise<{ lower: number; upper: number } | null> {
  const p = adSetParams(s, '0', { pixelId, pageId })
  try {
    const res = await graph.get<any>(`${account}/delivery_estimate`, {
      optimization_goal: String(p.optimization_goal),
      targeting_spec: JSON.stringify(p.targeting),
      ...(p.promoted_object ? { promoted_object: JSON.stringify(p.promoted_object) } : {}),
    })
    const row = res?.data?.[0]
    const lower = Number(row?.estimate_mau_lower_bound)
    const upper = Number(row?.estimate_mau_upper_bound)
    return Number.isFinite(lower) && Number.isFinite(upper) ? { lower, upper } : null
  } catch (e) {
    if (e instanceof MetaApiError && e.httpStatus === 400 && e.code === 100) throw e
    return null
  }
}

async function productProblem(s: MadsCampaignSpec): Promise<string | null> {
  if (s.creative.kind !== 'image' || !s.creative.productId) return null
  const row = await queryOne<{ brand_id: string | null; brand: string | null; listed: boolean; name: string }>(
    `SELECT p.brand_id::text AS brand_id, b.name AS brand, p.name, ${listedSql('meta_ads')} AS listed
       FROM products p LEFT JOIN brands b ON b.id = p.brand_id WHERE p.id = $1`,
    [s.creative.productId]
  )
  if (row?.listed === false) return `Your store does not list ${row.name} on Meta (the product's Channels tab).`
  if (!row?.brand_id) return null
  return (await loadBrandGate('meta_ads')).allows(row.brand_id) ? null : `${row.brand ?? 'This brand'} is not approved for Meta ads (Brands tab).`
}

export interface CreatedCampaign {
  campaignId: string
  adsetId: string
  creativeId: string
  adId: string
}

function describe(s: MadsCampaignSpec, page: MetaPage | null) {
  const a = s.audience
  return {
    objective: s.objective,
    goal: goalOf(s),
    budget: `${s.budget.amount} ${s.budget.type} (${s.budget.level === 'campaign' ? 'campaign budget' : 'ad set budget'})`,
    schedule: { start: s.schedule.start ?? 'when launched', end: s.schedule.end ?? 'ongoing' },
    locations: a.locations.map(l => l.name),
    audience: a.advantage ? `Advantage+ audience, ${Math.min(a.ageMin, AGE.advantageMinCap)}+` : `${a.ageMin}-${a.ageMax}, ${a.gender}`,
    placements: s.placements.automatic ? 'automatic' : s.placements.platforms.join(', '),
    ad: s.creative.kind === 'catalog' ? `catalogue (product set ${s.creative.productSetId})` : s.creative.kind === 'post' ? 'your existing post' : s.creative.headline,
    page: page?.pageName ?? page?.pageId ?? null,
    status: 'PAUSED',
    estimate: null as { lower: number; upper: number } | null,
  }
}

export async function createMetaCampaign(
  s: MadsCampaignSpec,
  actor: ChangeActor,
  preview: boolean,
  opts: { owner?: string } = {}
): Promise<ChangeOutcome<CreatedCampaign>> {
  const owner = opts.owner ?? (await metaAdsTenantKey())
  const ecom = isEcomMetaAds(owner)
  const { graph, cfg } = await metaAdsGraph(owner)
  const account = actOf(cfg.ad_account_id)
  // Ecom has no store catalogue or pixel, and its campaigns are not mirrored (mads_* live in the flagship DB).
  const pixelId = ecom ? null : (cfg.pixel_id ?? null)
  const [page, catalog] = await Promise.all([metaPageForAds(owner), !ecom && s.creative.kind === 'catalog' ? savedCatalog().catch(() => null) : null])
  const after = describe(s, page)
  const postId = s.creative.kind === 'post' ? s.creative.postId : null
  const loadedPost = () => loadPromotablePost(socialOwnerFor(owner), postId!)
  const postParams = async (adsetId: string) => {
    const c = s.creative
    if (c.kind !== 'post') throw new Error('Not a post ad')
    return postCreativeParams(owner, await loadedPost(), page!, { cta: c.cta, link: c.link, adsetId })
  }

  async function imageHash(): Promise<string> {
    if (s.creative.kind !== 'image') throw new Error('Not an image ad')
    return uploadAdImage(graph, account, await asJpegOrPng(await fetchImageBytes(s.creative.imageUrl)))
  }
  function imageSpec(hash: string, adsetId: string) {
    const c = s.creative
    if (c.kind !== 'image') throw new Error('Not an image ad')
    return objectStorySpec({ pageId: page!.pageId, igUserId: page!.igUserId, imageHash: hash, link: utmLink(c.link, adsetId), message: c.message, headline: c.headline, description: c.description, cta: c.cta })
  }

  return metaChangeRunner(owner)<CreatedCampaign>(
    {
      channel: 'meta_ads',
      action: 'campaign.create',
      entityType: 'campaign',
      entityId: null,
      summary: `Create campaign "${s.name}" (paused): ${after.budget}, ${after.locations.join(', ')}`,
      before: null,
      after,
      validate: async () => {
        const p = specProblems(s, { pixelId: ecom ? undefined : pixelId, hasPage: !!page, hasInstagram: !!page?.igUserId, hasCatalog: s.creative.kind === 'catalog' ? !!catalog : undefined })
        const product = ecom ? null : await productProblem(s)
        if (product) p.push(product)
        if (postId && page) {
          const post = await loadedPost()
          const e = await postEligibility(socialOwnerFor(owner), post)
          if (!e.eligible) p.push(e.reason ?? 'Meta does not allow this post to be promoted.')
        }
        if (p.length) return p
        await graph.post(`${account}/campaigns`, { ...campaignParams(s, { catalogId: catalog?.id }), ...VALIDATE })
        after.estimate = await audienceEstimate(graph, account, s, pixelId, page?.pageId)
        if (s.creative.kind === 'post') {
          await graph.post(`${account}/adcreatives`, { name: `${adName(s)} creative`, ...(await postParams('0')), ...VALIDATE })
        } else if (s.creative.kind === 'image') {
          await createAdCreative(graph, account, `${adName(s)} creative`, imageSpec(await imageHash(), '0'), true)
        } else {
          await graph.post(`${account}/adcreatives`, { name: `${adName(s)} creative`, ...catalogCreativeParams(s, page!, '0'), ...VALIDATE })
        }
        return []
      },
      apply: async () => {
        const made = await graph.post<{ id?: string }>(`${account}/campaigns`, campaignParams(s, { catalogId: catalog?.id }))
        const campaignId = made?.id ? String(made.id) : null
        if (!campaignId) throw new Error('Meta did not return a campaign id.')
        try {
          const set = await graph.post<{ id?: string }>(`${account}/adsets`, adSetParams(s, campaignId, { pixelId, pageId: page?.pageId }))
          const adsetId = set?.id ? String(set.id) : null
          if (!adsetId) throw new Error('Meta did not return an ad set id.')
          const creativeId =
            s.creative.kind === 'post'
              ? ((await graph.post<{ id?: string }>(`${account}/adcreatives`, { name: `${adName(s)} creative`, ...(await postParams(adsetId)) }))?.id ?? null)
              : s.creative.kind === 'image'
              ? await createAdCreative(graph, account, `${adName(s)} creative`, imageSpec(await imageHash(), adsetId))
              : ((await graph.post<{ id?: string }>(`${account}/adcreatives`, { name: `${adName(s)} creative`, ...catalogCreativeParams(s, page!, adsetId) }))?.id ?? null)
          if (!creativeId) throw new Error('Meta did not return a creative id.')
          const adId = await createAd(graph, account, { name: adName(s), adsetId, creative: { creative_id: String(creativeId) }, status: 'PAUSED' })
          if (!adId) throw new Error('Meta did not return an ad id.')
          if (ecom) return { campaignId, adsetId, creativeId: String(creativeId), adId }
          await refreshCampaign(graph, campaignId).catch(async e => {
            // Meta often throttles reads right after writes: mirror what was just made so it can be managed before the next sync.
            console.error('[meta-ads] read-back after create failed', e)
            await mirrorCampaign(
              { id: campaignId, ...campaignParams(s, { catalogId: catalog?.id }) },
              [{ id: adsetId, ...adSetParams(s, campaignId, { pixelId }) }],
              [{ id: adId, adset_id: adsetId, campaign_id: campaignId, name: adName(s), status: 'PAUSED' }]
            ).catch(err => console.error('[meta-ads] mirror after create failed', err))
          })
          return { campaignId, adsetId, creativeId: String(creativeId), adId }
        } catch (e) {
          // Nothing half-built stays in the account: the campaign takes its ad set and ads with it.
          await graph.del(campaignId).catch(err => console.error('[meta-ads] rollback of campaign failed', campaignId, err))
          throw e
        }
      },
    },
    actor,
    preview
  )
}

// ---- Wizard data ----

export async function loadWizardBootstrap(owner?: string): Promise<MadsWizardBootstrap> {
  const key = owner ?? (await metaAdsTenantKey())
  const ecom = isEcomMetaAds(key)
  const { graph, cfg } = await metaAdsGraph(key)
  const [page, catalog, storeUrl, region] = await Promise.all([
    metaPageForAds(key),
    ecom ? null : savedCatalog().catch(() => null),
    catalogBaseUrl().catch(() => ''),
    getStoreRegion().catch(() => INDIA_REGION),
  ])
  let productSets: MadsWizardBootstrap['productSets'] = []
  let productSetsError: string | null = null
  if (catalog) {
    try {
      const rows = await graph.all<any>(`${catalog.id}/product_sets`, { fields: 'id,name,product_count' }, 200)
      productSets = rows.map(r => ({ id: String(r.id), name: String(r.name ?? r.id), count: r.product_count == null ? null : Number(r.product_count) }))
    } catch (e) {
      productSetsError = errorText(e)
    }
  }
  return {
    currency: cfg.currency ?? region.currency,
    adAccountId: cfg.ad_account_id,
    pixelId: ecom ? null : (cfg.pixel_id ?? null),
    page: page ? { id: page.pageId, name: page.pageName, instagram: !!page.igUserId } : null,
    catalog: catalog ? { id: catalog.id, name: catalog.name } : null,
    productSets,
    productSetsError,
    storeUrl: /^https:\/\//i.test(storeUrl) ? storeUrl.replace(/\/+$/, '') : `https://${storeUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '') || 'jeffistores.in'}`,
    defaultLocation: homeLocation(region.country),
  }
}

/** Countries, regions and cities matching the search (Meta's ad location search). */
export async function searchGeo(q: string, owner?: string): Promise<GeoTarget[]> {
  const { graph } = await metaAdsGraph(owner)
  const res = await graph.get<{ data?: any[] }>('search', {
    type: 'adgeolocation',
    q,
    location_types: JSON.stringify(GEO_TYPES),
    limit: '15',
  })
  return (res?.data ?? [])
    .filter(r => (GEO_TYPES as readonly string[]).includes(r?.type))
    .map(r => ({
      key: String(r.key),
      name: [r.name, r.type === 'city' ? r.region : null, r.type !== 'country' ? r.country_name : null].filter(Boolean).join(', '),
      type: r.type,
      countryCode: r.country_code ?? null,
    }))
}
