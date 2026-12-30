import { useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import SectionCarousel from '@/components/visitor/SectionCarousel'
import { CardPrice } from '@/components/visitor/PackNote'
import { pickUnitPrice } from '@/lib/catalog/pricing'
import { responsiveImg } from '@/lib/shared/image-url'

interface CategoryShowcaseProps {
  items: any[]
  gstEnabled?: boolean
  title?: string | null
  eyebrow?: string | null
  carousel?: boolean
  /** Product thumbnail shape (width / height); unset keeps them square. */
  aspect?: number | null
}

const THUMB = 'ui-media overflow-hidden rounded-lg bg-surface-secondary flex items-center justify-center'

export default function CategoryShowcase({
  items,
  gstEnabled = false,
  title,
  eyebrow,
  carousel = false,
  aspect,
}: CategoryShowcaseProps) {
  const t = useTranslations('storefront.listing')
  const heading = title ?? t('topCategories')
  const cards = items.map((cat: any) => (
    <div
      key={cat.id}
      className="ui-card h-full bg-surface-elevated rounded-2xl border border-border-default overflow-hidden hover:border-accent-500/40 hover:shadow-lg transition-all duration-200"
    >
      {/* Category title; below lg the name alone links to the category (no room for "See all" too). */}
      <div className="px-4 pt-4 pb-2 flex items-center justify-between">
        <Link
          href={`/categories/${encodeURIComponent(cat.link_slug ?? cat.slug)}`}
          className="flex min-h-11 -my-3 min-w-0 items-center font-bold text-foreground hover:text-accent-500 transition-colors text-sm leading-tight"
        >
          {cat.name}
        </Link>
        <Link
          href={`/categories/${encodeURIComponent(cat.link_slug ?? cat.slug)}`}
          className="hidden lg:flex min-h-11 min-w-11 -my-3 items-center justify-end text-[10px] text-accent-500 hover:text-accent-400 font-semibold whitespace-nowrap ms-2 flex-shrink-0"
        >
          {t('seeAll')}
        </Link>
      </div>
      {/* 2×2 product thumbnails */}
      <div className="grid grid-cols-2 gap-1 p-2 pt-1">
        {cat.products.slice(0, 4).map((p: any) => {
          const img = p.product_images?.[0]
          const price =
            p.has_variants && p.variant_min_price
              ? Number(p.variant_min_price)
              : pickUnitPrice(
                  {
                    inclusive: Number(p.base_price),
                    exGst: p.price_ex_gst != null ? Number(p.price_ex_gst) : undefined,
                  },
                  gstEnabled
                )
          return (
            <Link
              key={p.id}
              href={`/products/${p.slug}`}
              className="ui-card group bg-surface rounded-xl p-2 flex flex-col gap-1.5 hover:bg-surface-secondary transition-colors"
            >
              <div
                className={aspect ? THUMB : `aspect-square ${THUMB}`}
                style={aspect ? { aspectRatio: aspect } : undefined}
              >
                {img ? (
                  <img
                    {...responsiveImg(img.thumbnail_url || img.image_url, '(min-width: 768px) 160px, 33vw')}
                    alt={p.name}
                    className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full bg-surface-secondary rounded-lg" />
                )}
              </div>
              <p className="text-[11px] font-medium text-foreground line-clamp-2 leading-tight">{p.name}</p>
              <p className="text-[11px] font-bold text-accent-500"><CardPrice amount={price} plain hasVariants={p.has_variants} pack={p.pack} /></p>
            </Link>
          )
        })}
      </div>
    </div>
  ))

  return (
    <section className="py-10 md:py-14">
      <div className="container mx-auto px-4">
        <div className="flex items-end justify-between mb-6">
          <div>
            <p className="text-accent-500 text-[10px] font-black uppercase tracking-[0.2em] mb-1">
              {eyebrow ?? t('shopByCategory')}
            </p>
            <h2 className="ui-heading text-2xl md:text-3xl font-black text-foreground tracking-tight">{heading}</h2>
          </div>
          <Link
            href="/categories"
            className="hidden sm:flex min-h-11 -my-3 items-center gap-1 text-sm text-accent-500 hover:text-accent-400 font-semibold shrink-0 transition-colors"
          >
            {t('allCategoriesLink')}
            <svg className="w-4 h-4 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </Link>
        </div>
        {carousel ? (
          <SectionCarousel ariaLabel={heading} itemClassName="w-[75%] sm:w-[45%] md:w-[30%] lg:w-[23%]">
            {cards}
          </SectionCarousel>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">{cards}</div>
        )}
      </div>
    </section>
  )
}
