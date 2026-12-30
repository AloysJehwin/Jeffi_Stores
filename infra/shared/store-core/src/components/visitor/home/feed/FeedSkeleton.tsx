import { Sk } from '@/components/admin/kit/skeleton'
import { ProductCardSkeleton } from '@/components/visitor/skeletons/listing'
import type { FeedShape } from '@/lib/catalog/home-feed-config'
import {
  FEED_CARD_ITEM,
  FEED_EYEBROW,
  FEED_HEAD,
  FEED_RAIL,
  FEED_SECTION,
  FEED_TILE,
  FEED_TILE_COUNT,
  FEED_TILE_ITEM,
  FEED_TILE_MEDIA,
  FEED_TILE_NAME,
  FEED_TITLE,
} from './feed-classes'

/** A feed row while it loads: the same head, rail and items as FeedRow, so nothing moves when it lands. */
export default function FeedSkeleton({ shape, index }: { shape: FeedShape; index: number }) {
  const tiles = shape !== 'products'
  return (
    <section aria-hidden="true" className={FEED_SECTION[index % FEED_SECTION.length]} data-feed-skeleton={shape}>
      <div className="container mx-auto px-4">
        <div className={FEED_HEAD}>
          <div className="min-w-0 flex-1">
            <div className={`${FEED_EYEBROW} flex items-center`}>
              <Sk className="h-2.5 w-20" />
            </div>
            <div className={`${FEED_TITLE} flex items-center`}>
              <Sk className="h-5 md:h-6 w-56 max-w-full" />
            </div>
          </div>
          <Sk className="h-4 w-14 shrink-0" />
        </div>
        <div className={FEED_RAIL}>
          {Array.from({ length: tiles ? 10 : 6 }).map((_, i) =>
            tiles ? (
              <div key={i} className={`${FEED_TILE_ITEM} shrink-0`}>
                <div className={FEED_TILE}>
                  <Sk className={`${FEED_TILE_MEDIA} ${shape === 'brands' ? 'rounded-full' : 'rounded-xl'}`} />
                  <div className={`${FEED_TILE_NAME} flex items-center justify-center`}>
                    <Sk className="h-3 w-3/4" />
                  </div>
                  {shape === 'brands' && (
                    <div className={`${FEED_TILE_COUNT} flex items-center`}>
                      <Sk className="h-2 w-10" />
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div key={i} className={`${FEED_CARD_ITEM} shrink-0`}>
                <ProductCardSkeleton />
              </div>
            )
          )}
        </div>
      </div>
    </section>
  )
}
