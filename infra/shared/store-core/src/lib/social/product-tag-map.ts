// Stored product tags to what Instagram takes (pure; the publisher uses it without pulling in the Graph client).

export const MAX_FEED_TAGS = 20
export const MAX_REEL_TAGS = 30
export const MAX_SLIDE_TAGS = 5

export interface StoredProductTag {
  productId: string
  name?: string | null
  imageUrl?: string | null
  x?: number
  y?: number
  slide?: number
}

export const clamp = (n: unknown, d = 0.5) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : d)

/** Stored tags to what Meta takes: unique products, x/y kept in 0..1, per-post and per-slide caps. */
export function toIgTags(tags: StoredProductTag[] | null | undefined, platform: string): { product_id: string; x?: number; y?: number; slide?: number }[] | undefined {
  if (!tags?.length) return undefined
  const reel = platform === 'ig_reel'
  const seen = new Set<string>()
  const perSlide = new Map<number, number>()
  const out: { product_id: string; x?: number; y?: number; slide?: number }[] = []
  for (const t of tags) {
    if (!t?.productId || seen.has(t.productId)) continue
    const slide = t.slide ?? 0
    if (!reel && (perSlide.get(slide) ?? 0) >= MAX_SLIDE_TAGS) continue
    seen.add(t.productId)
    perSlide.set(slide, (perSlide.get(slide) ?? 0) + 1)
    out.push(reel ? { product_id: t.productId } : { product_id: t.productId, x: clamp(t.x), y: clamp(t.y), slide })
  }
  return out.slice(0, reel ? MAX_REEL_TAGS : MAX_FEED_TAGS)
}
