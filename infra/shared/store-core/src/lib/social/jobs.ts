import crypto from 'crypto'
import { DEFAULT_CURRENCY, numberTagFor } from '@jeffi/i18n'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { enqueueSocialPost, type SocialPlatform } from '@/lib/tenant-registry'
import { getCurrentTenantId } from '@/lib/tenancy/tenant-context'
import { queryMany } from '@/lib/shared/db'
import { moneyCurrency, moneyText } from '@/lib/orders/store-money'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { fromPriceWords } from '@/lib/i18n/from-price'
import { PRICE_VARIES_SQL, SAVED_PRICE_SQL, SOLD_PACK_SQL, SOLD_PRICE_SQL } from '@/lib/queries/shared'
import { authFor, listAccounts } from './accounts'
import { isReviewRequest } from '@/lib/auth/review-request'
import { fillPrices, type PostPrice } from './post-price'
import { networkOf, providerFor } from './providers'
import type { Network } from './providers/types'

// Per-store social jobs (the cron fan-out runs them in each store's context): post metrics every
// 6 hours for 30 days after posting, comments and reviews into the inbox every 15 minutes, and
// auto-post rules every 15 minutes.

const INSIGHT_DAYS = 30
const AUTOPOST_PER_RULE = 5

const tenantFilter = (tenantId: string | null, col = 'tenant_id', idx = 1) =>
  tenantId ? { sql: `${col} = $${idx}`, args: [tenantId] } : { sql: `${col} IS NULL`, args: [] as string[] }

interface PostedRow {
  id: string
  platform: string
  posted_id: string
}

async function postedByNetwork(tenantId: string | null): Promise<Map<Network, PostedRow[]>> {
  const t = tenantFilter(tenantId)
  const r = await controlPlanePool().query(
    `SELECT id, platform, posted_id FROM scheduled_social_posts
     WHERE ${t.sql} AND status = 'posted' AND posted_id IS NOT NULL AND scheduled_at > now() - interval '${INSIGHT_DAYS} days'`,
    t.args
  )
  const out = new Map<Network, PostedRow[]>()
  for (const row of r.rows as PostedRow[]) {
    const n = networkOf(row.platform)
    out.set(n, [...(out.get(n) ?? []), row])
  }
  return out
}

const isMetaNetwork = (n: string) => n === 'facebook' || n === 'instagram'

export async function hasSocialAccounts(tenantId = getCurrentTenantId()): Promise<boolean> {
  if (!tenantId) return !!process.env.META_JEFFI_PAGE_TOKEN || (await listAccounts(null)).length > 0
  return (await listAccounts(tenantId)).length > 0
}

export interface JobSummary {
  networks: Record<string, number | string>
}

export async function refreshSocialInsights(tenantId = getCurrentTenantId()): Promise<JobSummary> {
  const summary: JobSummary = { networks: {} }
  // These write the store's own tables from its posts: a review session's accounts take no part in them.
  const review = await isReviewRequest()
  for (const [network, posts] of await postedByNetwork(tenantId)) {
    const p = providerFor(network)
    if (!p.metrics) continue
    if (review && !isMetaNetwork(network)) continue
    try {
      const auth = await authFor(tenantId, network)
      if (!auth) continue
      const byExternal = new Map(posts.map(x => [x.posted_id, x.id]))
      const metrics = await p.metrics(auth, [...byExternal.keys()])
      let n = 0
      for (const [ext, m] of Object.entries(metrics)) {
        const postId = byExternal.get(ext)
        if (!postId) continue
        await controlPlanePool().query(
          `INSERT INTO social_post_insights (post_id, impressions, reach, likes, comments, shares, saves, clicks, video_views, fetched_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())
           ON CONFLICT (post_id) DO UPDATE SET impressions = EXCLUDED.impressions, reach = EXCLUDED.reach, likes = EXCLUDED.likes,
             comments = EXCLUDED.comments, shares = EXCLUDED.shares, saves = EXCLUDED.saves, clicks = EXCLUDED.clicks,
             video_views = EXCLUDED.video_views, fetched_at = now()`,
          [postId, m.impressions ?? null, m.reach ?? null, m.likes ?? null, m.comments ?? null, m.shares ?? null, m.saves ?? null, m.clicks ?? null, m.videoViews ?? null]
        )
        n++
      }
      summary.networks[network] = n
    } catch (e: any) {
      summary.networks[network] = `error: ${String(e?.message ?? e).slice(0, 160)}`
    }
  }
  return summary
}

export async function syncSocialInbox(tenantId = getCurrentTenantId()): Promise<JobSummary> {
  const summary: JobSummary = { networks: {} }
  const posted = await postedByNetwork(tenantId)
  // Reviews (Business Profile) are not tied to a post, so that network is checked even with no posts.
  const networks = new Set<Network>([...posted.keys()])
  if ((await listAccounts(tenantId)).some(a => a.provider === 'gbp' && a.status === 'connected')) networks.add('gbp')
  const review = await isReviewRequest()
  for (const network of networks) {
    const p = providerFor(network)
    if (!p.inbox) continue
    if (review && !isMetaNetwork(network)) continue
    try {
      const auth = await authFor(tenantId, network)
      if (!auth) continue
      const rows = posted.get(network) ?? []
      const postIdOf = new Map(rows.map(x => [x.posted_id, x.id]))
      const items = await p.inbox(auth, rows.map(x => x.posted_id))
      for (const it of items) {
        await controlPlanePool().query(
          `INSERT INTO social_inbox (tenant_id, network, kind, external_id, post_id, author, text, rating, created_at, replied_at, reply_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, CASE WHEN $10 THEN now() END, CASE WHEN $10 THEN 'on ${p.label}' END)
           ON CONFLICT (network, external_id) DO UPDATE SET text = EXCLUDED.text, rating = EXCLUDED.rating, fetched_at = now(),
             replied_at = COALESCE(social_inbox.replied_at, EXCLUDED.replied_at), reply_by = COALESCE(social_inbox.reply_by, EXCLUDED.reply_by)`,
          [tenantId, network, it.kind, it.externalId, it.postExternalId ? (postIdOf.get(it.postExternalId) ?? null) : null, it.author, it.text, it.rating ?? null, it.createdAt, !!it.replied]
        )
      }
      summary.networks[network] = items.length
    } catch (e: any) {
      summary.networks[network] = `error: ${String(e?.message ?? e).slice(0, 160)}`
    }
  }
  return summary
}

export async function replyToInboxItem(tenantId: string | null, id: string, text: string, by: string | null): Promise<void> {
  const t = tenantFilter(tenantId, 'tenant_id', 2)
  const r = await controlPlanePool().query(`SELECT network, kind, external_id FROM social_inbox WHERE id = $1 AND ${t.sql}`, [id, ...t.args])
  const item = r.rows[0]
  if (!item) throw Object.assign(new Error('Not found'), { status: 404 })
  const p = providerFor(item.network)
  if (!p.reply) throw Object.assign(new Error(`${p.label} replies are not supported`), { status: 400 })
  const auth = await authFor(tenantId, item.network)
  if (!auth) throw Object.assign(new Error(`${p.label} is not connected`), { status: 409 })
  await p.reply(auth, { externalId: item.external_id, kind: item.kind }, text)
  await controlPlanePool().query(`UPDATE social_inbox SET replied_at = now(), reply_text = $2, reply_by = $3, is_read = true WHERE id = $1`, [id, text, by])
}

// ── Auto-post rules ──

interface ProductState extends PostPrice {
  id: string
  name: string
  slug: string
  price: number
  in_stock: boolean
  created_at: string
  image_url: string | null
}

interface Seen {
  in_stock: boolean | null
  price: number | null
}

export type Trigger = 'new_product' | 'back_in_stock' | 'price_drop'

/** Which rules a product's change fires, against what we saw last run. A product never seen
 * before only counts as new when it was created in the last day (so a first run posts nothing). */
export function triggersFor(p: ProductState, seen: Seen | undefined, minDropPct: number, now = Date.now()): Trigger[] {
  const out: Trigger[] = []
  if (!seen) {
    if (now - new Date(p.created_at).getTime() < 86_400_000) out.push('new_product')
    return out
  }
  if (seen.in_stock === false && p.in_stock) out.push('back_in_stock')
  if (seen.price != null && p.price > 0 && p.price <= seen.price * (1 - minDropPct / 100)) out.push('price_drop')
  return out
}

/** A price in a post, whole: India's "Rs 1,23,456" as always; elsewhere the store's own sign and grouping. */
export function postPrice(v: number, currency: string = DEFAULT_CURRENCY): string {
  const whole = Math.round(v)
  const code = moneyCurrency(currency)
  return code === DEFAULT_CURRENCY ? `Rs ${whole.toLocaleString(numberTagFor(code, 'en'))}` : moneyText(whole, code, { maximumFractionDigits: 0 })
}

export function fillTemplate(
  tpl: string,
  p: PostPrice & { name: string; url: string },
  currency: string = DEFAULT_CURRENCY,
  from?: string
): string {
  return fillPrices(tpl.replace(/\{name\}/g, p.name), p, v => postPrice(v, currency), from).replace(/\{url\}/g, p.url)
}

/** A product as the last run left it: its own price, and when that was read in the store's database. */
interface LastRun extends Seen {
  seen_at: string
}

/** The products on sale, and whether an option of each got a new price since the last run. */
const listedProducts = (seen: Map<string, LastRun>) =>
  queryMany<Omit<ProductState, 'price'> & { own_price: number; repriced: boolean; read_at: string }>(
    `SELECT p.id, p.name, p.slug, p.base_price::float AS own_price, (p.stock_status IS DISTINCT FROM 'Out of Stock') AS in_stock, p.created_at,
       (SELECT i.image_url FROM product_images i WHERE i.product_id = p.id ORDER BY i.is_primary DESC NULLS LAST, i.created_at LIMIT 1) AS image_url,
       now()::text AS read_at,
       COALESCE(p.has_variants, false) AND EXISTS (SELECT 1 FROM product_price_history h
         WHERE h.product_id = p.id AND h.variant_id IS NOT NULL AND h.recorded_at > s.seen_at) AS repriced
     FROM products p LEFT JOIN unnest($1::uuid[], $2::timestamptz[]) AS s(id, seen_at) ON s.id = p.id
     WHERE p.is_active`,
    [[...seen.keys()], [...seen.values()].map(s => s.seen_at)]
  )

/** Those that changed since the last run, with what the shop asks today and what it asked then for the same options and packs. */
async function changedProducts(products: Awaited<ReturnType<typeof listedProducts>>, seen: Map<string, LastRun>): Promise<ProductState[]> {
  const changed = products.filter(p => {
    const was = seen.get(p.id)
    return !was || p.repriced || was.in_stock !== p.in_stock || was.price !== p.own_price
  })
  if (!changed.length) return []
  const last = changed.map(p => seen.get(p.id))
  const rows = await queryMany<PostPrice & { id: string; price: number }>(
    `SELECT p.id, (${SOLD_PRICE_SQL})::float AS price, (${SAVED_PRICE_SQL})::float AS "oldPrice", ${PRICE_VARIES_SQL} AS varies, ${SOLD_PACK_SQL} AS pack
     FROM products p JOIN unnest($1::uuid[], $2::numeric[], $3::timestamptz[]) AS wi(product_id, snapshot_price, snapshot_taken_at) ON wi.product_id = p.id`,
    [changed.map(p => p.id), last.map(s => s?.price ?? null), last.map(s => s?.seen_at ?? null)]
  )
  const prices = new Map(rows.map(r => [r.id, r]))
  return changed.flatMap(p => (prices.has(p.id) ? [{ ...p, ...prices.get(p.id)! }] : []))
}

export async function runAutopost(tenantId = getCurrentTenantId()): Promise<{ posted: number; rules: number; firstRun?: boolean }> {
  const pool = controlPlanePool()
  const t = tenantFilter(tenantId)
  const rules = (await pool.query(`SELECT * FROM social_autopost_rules WHERE ${t.sql} AND enabled`, t.args)).rows
  if (!rules.length) return { posted: 0, rules: 0 }
  const key = tenantId ?? '00000000-0000-0000-0000-000000000000'

  const seenRows = (await pool.query(`SELECT product_id, in_stock, price::float AS price, seen_at::text AS seen_at FROM social_autopost_seen WHERE tenant_id = $1`, [key])).rows
  const seen = new Map<string, LastRun>(seenRows.map((r: any) => [r.product_id, { in_stock: r.in_stock, price: r.price, seen_at: r.seen_at }]))
  const firstRun = seen.size === 0
  const products = await listedProducts(seen)

  let posted = 0
  if (!firstRun) {
    const { productUrl } = await import('./product-url')
    const { storeBaseUrlAsync } = await import('@/lib/catalog/brand')
    const base = tenantId ? await storeBaseUrlAsync() : undefined
    const { currency } = await getStoreRegion().catch(() => INDIA_REGION)
    const templates = new Map<string, any>(
      (await pool.query(`SELECT id, caption, hashtags FROM social_templates WHERE ${t.sql}`, t.args)).rows.map((x: any) => [x.id, x])
    )
    const from = await fromPriceWords()
    const changed = await changedProducts(products, seen)
    for (const rule of rules) {
      let n = 0
      for (const p of changed) {
        if (n >= AUTOPOST_PER_RULE) break
        const last = seen.get(p.id)
        const prev = last && { in_stock: last.in_stock, price: p.oldPrice ?? null }
        if (!triggersFor(p, prev, Number(rule.min_drop_pct), Date.now()).includes(rule.trigger)) continue
        if (!p.image_url) continue
        const url = productUrl(p.slug, base)
        const tpl = rule.template_id ? templates.get(rule.template_id) : null
        const groupId = crypto.randomUUID()
        for (const platform of rule.platforms as SocialPlatform[]) {
          if (platform === 'ig_reel' || platform === 'youtube') continue
          await enqueueSocialPost({
            tenantId,
            productId: p.id,
            platform,
            caption: tpl ? fillTemplate(tpl.caption, { ...p, url }, currency, from) : null,
            hashtags: tpl?.hashtags ?? null,
            imageUrl: p.image_url,
            groupId,
            title: p.name,
            approvalStatus: rule.require_approval ? 'pending' : 'none',
            source: 'autopost',
            autopostRuleId: rule.id,
          })
        }
        n++
        posted++
      }
    }
  }

  if (products.length) {
    await pool.query(
      `INSERT INTO social_autopost_seen (tenant_id, product_id, in_stock, price, seen_at)
       SELECT $1, u.id, u.in_stock, u.price, $5::timestamptz FROM unnest($2::uuid[], $3::boolean[], $4::numeric[]) AS u(id, in_stock, price)
       ON CONFLICT (tenant_id, product_id) DO UPDATE SET in_stock = EXCLUDED.in_stock, price = EXCLUDED.price, seen_at = EXCLUDED.seen_at`,
      [key, products.map(p => p.id), products.map(p => p.in_stock), products.map(p => p.own_price), products[0].read_at]
    )
  }
  return { posted, rules: rules.length, ...(firstRun ? { firstRun: true } : {}) }
}
