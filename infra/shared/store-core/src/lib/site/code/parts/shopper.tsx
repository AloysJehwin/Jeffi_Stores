import { z } from 'zod'
import { defineCodeComponent, type RenderCtx } from '../registry'
import { settings } from './cart'
import { siteCard } from '../../card'
import { ProductItem, SiteCardStyles } from '@/components/visitor/site/code/common/SiteCard'
import { productParts } from '@/components/visitor/site/code/parts/product/context'
import RecentlyViewedPart from '@/components/visitor/site/code/parts/shopper/RecentlyViewedPart'
import type { RecentBatch } from '@/components/visitor/site/code/parts/shopper/actions'
import { bundleCount, renderBundle } from '@/components/visitor/site/code/parts/shopper/bundle'

// Parts drawn from what this shopper and the store's other shoppers did: the products they viewed (RecentlyViewed,
// from their browser, so it loads on the page) and what is bought together (ProductBundle).

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined)
const cls = z.string().max(200).optional()

/** A preview or the editor's canvas: no shopper to read, so the part shows the catalogue's own products. */
const previewing = (ctx: RenderCtx) => !!ctx.data.sample || ctx.data.card !== undefined || !!ctx.edit

async function sampleBatch(ctx: RenderCtx, limit: number): Promise<RecentBatch | null> {
  const here = productParts()?.product?.id
  const items = (await ctx.data.products({ sort: 'featured', limit: limit + 1 }).catch(() => [])).filter(v => v.id !== here).slice(0, limit)
  if (!items.length) return null
  const card = await siteCard(ctx.data).catch(() => null)
  return {
    kind: 'recent',
    seedName: null,
    items: items.map(v => ({ id: v.id, node: <ProductItem product={v} card={card} data={ctx.data} deferred /> })),
    styles: card ? <SiteCardStyles card={card} /> : null,
  }
}

const RecentlyViewedProps = z.object({
  limit: z.number().int().min(2).max(12).default(6),
  layout: z.enum(['carousel', 'grid']).default('carousel').describe('carousel swipes one product a slide; grid wraps them'),
  itemClassName: cls.describe('carousel slide widths ("w-[45%] md:w-[23%]") or classes on each grid item'),
  headClassName: cls.describe('the heading block (eyebrow over title)'),
  eyebrowClassName: cls,
  titleClassName: cls,
})

defineCodeComponent({
  name: 'RecentlyViewed',
  pages: ['home', 'product', 'cart'],
  props: RecentlyViewedProps,
  describe:
    "The shopper's recently viewed products (kept in their browser), each as the site's product card; with fewer than two, products like the one they viewed last (or this product) instead. It draws its own heading, an eyebrow over the title, saying which it shows: write no heading for it, style it with headClassName, eyebrowClassName and titleClassName. Its section stays hidden until it has products, so give it a section of its own.",
  render: async (props, ctx) => {
    const o = settings(RecentlyViewedProps, props)
    const preview = previewing(ctx)
    return (
      <RecentlyViewedPart
        sectionId={ctx.sectionId}
        sample={preview ? await sampleBatch(ctx, o.limit) : null}
        live={!preview}
        limit={o.limit}
        productId={productParts()?.product?.id ?? null}
        layout={o.layout}
        className={str(props.className)}
        itemClassName={o.itemClassName}
        headClassName={o.headClassName}
        eyebrowClassName={o.eyebrowClassName}
        titleClassName={o.titleClassName}
      />
    )
  },
})

const ProductBundleProps = z.object({ limit: z.number().int().min(1).max(3).default(2).describe('products offered with this one') })

defineCodeComponent({
  name: 'ProductBundle',
  pages: ['product'],
  props: ProductBundleProps,
  describe:
    "Frequently bought together: this product and up to `limit` others from the store's own orders (else cheaper add-ons from its category), with tick boxes, the total and one Add selected to cart. It draws its own heading and box: className replaces the box's look. Nothing when the product has no bundle.",
  count: (props, data) => bundleCount(data, props),
  render: (props, ctx) => renderBundle(ctx, props),
})
