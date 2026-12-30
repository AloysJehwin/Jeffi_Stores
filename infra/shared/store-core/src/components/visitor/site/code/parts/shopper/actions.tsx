'use server'

import type { ReactNode } from 'react'
import { recentlyViewedProducts } from '@/lib/catalog/home-feed'
import { siteCard } from '@/lib/site/card'
import { siteData } from '@/lib/site/data'
import { ProductItem, SiteCardStyles } from '../../common/SiteCard'
import { rowViews } from '../product/views'

export interface RecentBatch {
  kind: 'recent' | 'because'
  /** The product a "because" batch is like. */
  seedName: string | null
  items: { id: string; node: ReactNode }[]
  /** The site card's styles, when the items use it. */
  styles: ReactNode
}

const id = (v: unknown) => (typeof v === 'string' && v.length <= 64 ? v : null)

/**
 * The RecentlyViewed part's products for this shopper, drawn with the site card: `ids` is their browser's list. Null
 * when there is nothing to show.
 */
export async function loadRecentlyViewed(ids: unknown, opts: unknown): Promise<RecentBatch | null> {
  const o = (opts && typeof opts === 'object' ? opts : {}) as Record<string, unknown>
  const limit = Math.min(12, Math.max(2, Math.floor(Number(o.limit) || 6)))
  const pick = await recentlyViewedProducts(ids, { limit, min: 2, exclude: id(o.exclude), seedId: id(o.seed) }).catch(() => null)
  if (!pick) return null
  const data = siteData()
  const [views, card] = await Promise.all([rowViews(pick.products, pick.gstEnabled), siteCard(data).catch(() => null)])
  return {
    kind: pick.kind,
    seedName: pick.seed?.name ?? null,
    items: views.map(v => ({ id: v.id, node: <ProductItem product={v} card={card} data={data} deferred /> })),
    styles: card ? <SiteCardStyles card={card} always /> : null,
  }
}
