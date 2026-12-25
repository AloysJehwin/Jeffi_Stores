import { useTranslations } from 'next-intl'
import ShopperPrice, { WithShopperPrice } from '@/components/visitor/ShopperPrice'
import Link from '@/components/i18n/LocaleLink'
import { Package } from 'lucide-react'
import StoreImage from '@/components/visitor/StoreImage'
import DealCountdown from './DealCountdown'
import type { CardProps } from '@/lib/catalog/product-card-props'
import PriorPriceNote from '@/components/shared/PriorPrice'
import { ribbonPillCls } from '@/components/shared/ribbon-styles'

const IMAGE_BOX = 'relative block w-full mx-auto rounded-xl bg-surface-elevated overflow-hidden'
const SQUARE_BOX = 'relative block w-full max-w-sm mx-auto aspect-square rounded-xl bg-surface-elevated overflow-hidden'
// The width cap keeps a tall shape under the banner height cap without breaking its ratio.
const shaped = (aspect: number) => ({ aspectRatio: aspect, maxWidth: `calc(min(80vh, 640px) * ${aspect})` })

interface CountdownDealBannerProps {
  product: CardProps
  endsAt: string | null
  eyebrow?: string | null
  title?: string | null
  ctaLabel?: string | null
  /** Product image shape (width / height); unset keeps a small square. */
  aspect?: number | null
}

export default function CountdownDealBanner({
  product,
  endsAt,
  eyebrow,
  title,
  ctaLabel,
  aspect,
}: CountdownDealBannerProps) {
  const t = useTranslations('storefront')
  const price = Number(product.displayPrice)
  const href = `/products/${product.slug}`
  const image = product.primaryImage
  const showMrp = product.mrp != null && product.mrp > product.displayPrice

  return (
    <section className="py-10 md:py-14 bg-surface">
      <div className="container mx-auto px-4">
        <div className="ui-card overflow-hidden rounded-2xl border border-border-default bg-gradient-to-br from-primary-500/10 via-surface-elevated to-accent-500/10">
          <div className="grid md:grid-cols-2 items-center gap-6 md:gap-10 p-5 md:p-10">
            <Link
              href={href}
              className={aspect ? IMAGE_BOX : SQUARE_BOX}
              style={aspect ? shaped(aspect) : undefined}
            >
              {image ? (
                <StoreImage
                  src={image.image_url}
                  alt={product.name}
                  blurhash={image.blurhash}
                  sizes="(min-width: 768px) 384px, 90vw"
                  className="w-full h-full object-contain p-4"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Package className="w-16 h-16 text-foreground-muted" aria-hidden="true" />
                </div>
              )}
              {product.ribbon !== undefined ? (
                product.ribbon && (
                  <span className={`${ribbonPillCls(product.ribbon)} absolute top-3 start-3 px-2.5 py-1 rounded-full text-sm font-bold`}>
                    {product.ribbon.text}
                  </span>
                )
              ) : (
                product.mrpDiscount > 0 && (
                  <span className="ui-badge absolute top-3 start-3 bg-accent-500 dark:bg-accent-600 text-white px-2.5 py-1 rounded-full text-sm font-bold">
                    {t('product.price.off', { percent: product.mrpDiscount })}
                  </span>
                )
              )}
            </Link>

            <div className="flex flex-col items-center md:items-start text-center md:text-start gap-3">
              <p className="text-primary-500 text-[10px] font-black uppercase tracking-[0.2em]">
                {eyebrow ?? t('home.countdownDeal.eyebrow')}
              </p>
              <h2 className="ui-heading text-2xl md:text-4xl font-black text-foreground tracking-tight">{title ?? t('home.countdownDeal.title')}</h2>
              {product.brandName && (
                <p className="text-xs font-medium uppercase tracking-wide text-accent-600 dark:text-accent-400">
                  {product.brandName}
                </p>
              )}
              <Link
                href={href}
                className="text-lg md:text-xl font-semibold text-foreground hover:text-accent-600 transition-colors"
              >
                {product.name}
              </Link>
              <div className="flex items-baseline gap-3">
                <span className="text-3xl font-black text-primary-600 dark:text-primary-400">
                  {product.hasVariants ? (
                    <WithShopperPrice text={t('product.bundle.from', { price: '{amount}' })} amount={price} plain={false} />
                  ) : (
                    <ShopperPrice amount={price} />
                  )}
                </span>
                {showMrp && (
                  <span className="text-base text-foreground-muted line-through">
                    <ShopperPrice amount={Number(product.mrp)} />
                  </span>
                )}
              </div>
              {(showMrp || product.mrpDiscount > 0) && <PriorPriceNote prior={product.priorPrice} />}
              {endsAt && (
                <div className="flex flex-col items-center md:items-start gap-1.5">
                  <span className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
                    {t('home.countdown.endsIn')}
                  </span>
                  <DealCountdown endsAt={endsAt} />
                </div>
              )}
              <Link
                href={href}
                className="ui-btn mt-2 inline-flex items-center gap-2 bg-primary-500 hover:bg-primary-600 text-white px-8 py-3 rounded-xl font-bold transition-all shadow-lg shadow-primary-500/20"
              >
                {ctaLabel ?? t('home.countdownDeal.cta')}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
