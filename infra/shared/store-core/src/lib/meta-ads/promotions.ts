import crypto from 'crypto'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import type { ChangeOutcome } from '@/lib/channels/change-log'
import type { ChangeActor } from '@/lib/channels/types'
import { actOf, metaAdsGraph } from './client'
import { MadsCampaignSpecSchema, type MadsCampaignInput } from './campaign-spec'
import { createMetaCampaign, type CreatedCampaign } from './campaigns'
import { ecomMetaAdsWriteMode, isEcomMetaAds, metaAdsKeyOfSocial, socialOwnerOfMetaAds } from './owner'
import { loadPromotablePost } from './post-creative'

// Links between published social posts and the Meta campaigns that promote them (social_post_promotions,
// control plane). Every statement is scoped to the social owner: tenant_id NULL = flagship.

export const METRICS_TTL_MS = 15 * 60_000

export interface Promotion {
  id: string
  postId: string
  platform: string
  campaignId: string
  adsetId: string | null
  adId: string | null
  objective: string | null
  status: string
  createdAt: string
  spend: number
  impressions: number
  reach: number
  clicks: number
  results: number
  resultType: string | null
  metricsAt: string | null
}

export type PromoteSpec = Omit<MadsCampaignInput, 'creative'> & { creative?: { kind: 'post'; cta?: string; link?: string } }

const scoped = (owner: string | null, idx: number, alias = '') =>
  owner ? { sql: `${alias}tenant_id = $${idx}`, args: [owner] } : { sql: `${alias}tenant_id IS NULL`, args: [] as string[] }

const n = (v: unknown) => Number(v) || 0

export async function promotePost(args: {
  socialOwner: string | null
  postId: string
  spec: PromoteSpec
  actor: ChangeActor
  preview: boolean
}): Promise<ChangeOutcome<CreatedCampaign> & { promotion?: Promotion }> {
  const post = await loadPromotablePost(args.socialOwner, args.postId)
  const metaOwner = metaAdsKeyOfSocial(args.socialOwner)
  const parsed = MadsCampaignSpecSchema.parse({
    ...args.spec,
    creative: { kind: 'post', postId: post.id, ...(args.spec.creative?.cta ? { cta: args.spec.creative.cta } : {}), ...(args.spec.creative?.link ? { link: args.spec.creative.link } : {}) },
  })
  const out = await createMetaCampaign(parsed, args.actor, args.preview, { owner: metaOwner })
  const made = out.result
  // Ecom's validate mode creates nothing on Meta, so there is nothing to link.
  if (args.preview || !out.ok || !made?.campaignId || (out as { validated?: boolean }).validated || (isEcomMetaAds(metaOwner) && ecomMetaAdsWriteMode() === 'validate')) return out
  const owner = socialOwnerOfMetaAds(metaOwner)
  const { cfg } = await metaAdsGraph(metaOwner)
  const r = await controlPlanePool().query(
    `INSERT INTO social_post_promotions (id, tenant_id, post_id, platform, source_ref, ad_account_id, campaign_id, adset_id, ad_id, creative_id, objective, status, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'paused',$12) RETURNING *`,
    [crypto.randomUUID(), owner, post.id, post.platform, post.posted_id, actOf(cfg.ad_account_id), made.campaignId, made.adsetId, made.adId, made.creativeId, parsed.objective, args.actor.email ?? args.actor.adminId ?? null]
  )
  return { ...out, promotion: toPromotion(r.rows[0]) }
}

function toPromotion(r: any): Promotion {
  return {
    id: r.id,
    postId: r.post_id,
    platform: r.platform,
    campaignId: r.campaign_id,
    adsetId: r.adset_id ?? null,
    adId: r.ad_id ?? null,
    objective: r.objective ?? null,
    status: r.status,
    createdAt: new Date(r.created_at).toISOString(),
    spend: n(r.spend),
    impressions: n(r.impressions),
    reach: n(r.reach),
    clicks: n(r.clicks),
    results: n(r.results),
    resultType: r.result_type ?? null,
    metricsAt: r.metrics_at ? new Date(r.metrics_at).toISOString() : null,
  }
}

const RESULT_ACTION: Record<string, { action: string; type: string }> = {
  OUTCOME_ENGAGEMENT: { action: 'post_engagement', type: 'engagements' },
  OUTCOME_TRAFFIC: { action: 'link_click', type: 'link_clicks' },
}

async function refreshMetrics(socialOwner: string | null, rows: any[]): Promise<void> {
  const stale = rows.filter(r => !r.metrics_at || Date.now() - new Date(r.metrics_at).getTime() > METRICS_TTL_MS)
  if (!stale.length) return
  const metaOwner = metaAdsKeyOfSocial(socialOwner)
  const { graph } = await metaAdsGraph(metaOwner)
  const byAccount = new Map<string, any[]>()
  for (const r of stale) byAccount.set(r.ad_account_id, [...(byAccount.get(r.ad_account_id) ?? []), r])
  for (const [account, group] of byAccount) {
    const res = await graph.all<any>(`${actOf(account)}/insights`, {
      level: 'campaign',
      date_preset: 'maximum',
      fields: 'campaign_id,spend,impressions,reach,clicks,actions',
      filtering: JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: group.map(g => g.campaign_id) }]),
    })
    const byCampaign = new Map(res.map(x => [String(x.campaign_id), x]))
    for (const r of group) {
      const m = byCampaign.get(r.campaign_id) ?? {}
      const want = RESULT_ACTION[r.objective ?? ''] ?? { action: '', type: 'reach' }
      const hit = (m.actions ?? []).find((a: any) => a.action_type === want.action)
      const results = want.action ? n(hit?.value) : n(m.reach)
      const u = await controlPlanePool().query(
        `UPDATE social_post_promotions SET spend=$2, impressions=$3, reach=$4, clicks=$5, results=$6, result_type=$7, metrics_at=now() WHERE id=$1 RETURNING *`,
        [r.id, n(m.spend), n(m.impressions), n(m.reach), n(m.clicks), results, want.type]
      )
      if (u.rows[0]) Object.assign(r, u.rows[0])
    }
  }
}

/** The owner's promotions (optionally for some posts), with a metrics snapshot no older than 15 minutes. */
export async function listPromotions(socialOwner: string | null, postIds?: string[], opts: { metrics?: boolean } = {}): Promise<Promotion[]> {
  const s = scoped(socialOwner, 1)
  const args: unknown[] = [...s.args]
  let where = s.sql
  if (postIds?.length) {
    args.push(postIds)
    where += ` AND post_id = ANY($${args.length}::uuid[])`
  }
  const r = await controlPlanePool().query(`SELECT * FROM social_post_promotions WHERE ${where} ORDER BY created_at DESC LIMIT 500`, args)
  const rows = r.rows as any[]
  if (opts.metrics !== false) await refreshMetrics(socialOwner, rows).catch(e => console.error('[meta-ads] promotion metrics refresh failed', e))
  return rows.map(toPromotion)
}

/** The posts behind campaigns, for the Meta Ads console. */
export async function sourcePostsFor(
  metaOwner: string,
  campaignIds: string[]
): Promise<Record<string, { postId: string; platform: string; permalink: string | null; caption: string | null }>> {
  if (!campaignIds.length) return {}
  const s = scoped(socialOwnerOfMetaAds(metaOwner), 2, 'pr.')
  const r = await controlPlanePool().query(
    `SELECT pr.campaign_id, pr.post_id, pr.platform, sp.permalink, sp.caption
     FROM social_post_promotions pr LEFT JOIN scheduled_social_posts sp ON sp.id = pr.post_id
     WHERE pr.campaign_id = ANY($1::text[]) AND ${s.sql}`,
    [campaignIds, ...s.args]
  )
  return Object.fromEntries(
    r.rows.map((x: any) => [String(x.campaign_id), { postId: x.post_id, platform: x.platform, permalink: x.permalink ?? null, caption: x.caption ?? null }])
  )
}
