'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import SectionCarousel from '@/components/visitor/SectionCarousel'
import { readRecentIds } from '@/components/visitor/recent-ids'
import { loadRecentlyViewed, type RecentBatch } from './actions'

const GRID = 'grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4'
const SLIDE = 'w-[45%] md:w-[30%] lg:w-[16%]'
const SECTION_ID = /^[\w-]{1,80}$/

/**
 * The RecentlyViewed part (lib/site/code/parts/shopper.tsx): the shopper's own recently viewed products, else ones like
 * the product they viewed last, loaded once the page is up. Its section stays hidden until there is something to show.
 * A preview or the editor passes `sample` with `live` off: shown as it is, nothing loaded.
 */
export default function RecentlyViewedPart({
  sectionId,
  sample = null,
  live = true,
  limit = 6,
  productId = null,
  layout = 'carousel',
  className,
  itemClassName,
  headClassName,
  eyebrowClassName,
  titleClassName,
}: {
  sectionId: string
  sample?: RecentBatch | null
  live?: boolean
  limit?: number
  /** The page's product: left out of the list, and what "like it" is drawn from when the shopper's list is short. */
  productId?: string | null
  layout?: 'grid' | 'carousel'
  className?: string
  itemClassName?: string
  headClassName?: string
  eyebrowClassName?: string
  titleClassName?: string
}) {
  const t = useTranslations('storefront.home.feed')
  const [batch, setBatch] = useState<RecentBatch | null>(sample)

  useEffect(() => {
    if (!live) return
    let current = true
    loadRecentlyViewed(readRecentIds(), { limit, exclude: productId, seed: productId })
      .then(b => {
        if (current) setBatch(b)
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [live, limit, productId])

  if (!batch?.items.length) return SECTION_ID.test(sectionId) ? <style>{`[data-code-section="${sectionId}"]{display:none}`}</style> : null
  const because = batch.kind === 'because'
  const title = because ? t('because.title', { name: batch.seedName ?? '' }) : t('recent.title')
  return (
    <div className={className}>
      {batch.styles}
      <div className={headClassName ?? 'mb-6'}>
        <p className={eyebrowClassName ?? 'text-xs font-semibold uppercase tracking-wider text-foreground-muted'}>{because ? t('because.eyebrow') : t('recent.eyebrow')}</p>
        <h2 className={titleClassName ?? 'ui-heading text-2xl font-bold text-foreground'}>{title}</h2>
      </div>
      {layout === 'grid' ? (
        <div className={GRID}>
          {batch.items.map(i => (
            <div key={i.id} className={itemClassName}>
              {i.node}
            </div>
          ))}
        </div>
      ) : (
        <SectionCarousel ariaLabel={title} itemClassName={itemClassName || SLIDE}>
          {batch.items.map(i => (
            <div key={i.id} className="h-full">
              {i.node}
            </div>
          ))}
        </SectionCarousel>
      )}
    </div>
  )
}
