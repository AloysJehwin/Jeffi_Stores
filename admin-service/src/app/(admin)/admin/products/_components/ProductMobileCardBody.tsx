import { Star } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import ProductImage from './ProductImage'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import { badgeCls } from '@/components/admin/kit'
import Ltr from '@/components/ui/Ltr'

interface Props {
  product: any
}

export default function ProductMobileCardBody({ product }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  // India keeps its Rs. figures; abroad a price keeps its cents in the store's currency.
  const rs = (n: unknown) => (india ? `Rs. ${formatNumber(Number(n || 0))}` : f.money(Number(n || 0)))
  const stock = product.has_variants
    ? Number(product.variant_inventory_total)
    : Number(product.inventory_quantity ?? 0)
  const listedStock = product.has_variants ? Number(product.variant_stock_total) : null
  const stockStatus: string = product.stock_status || 'In Stock'
  const isOut = stock === 0 || stockStatus === 'Out of Stock'
  const isLow = !isOut && (stockStatus === 'Low Stock' || (product.has_variants && stock > 0 && stock <= 3))

  return (
    <>
      <div className="flex items-start gap-3 mb-3">
        <div className="flex-shrink-0 h-12 w-12">
          <ProductImage
            thumbnailUrl={
              product.product_images?.find((img: any) => img.is_primary)?.thumbnail_url ||
              product.product_images?.[0]?.thumbnail_url
            }
            altText={product.name}
          />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium text-foreground line-clamp-2 [overflow-wrap:anywhere]" title={product.name}>{product.name}</div>
          <div className="text-xs text-foreground-muted truncate"><Ltr>{product.sku}</Ltr></div>
          <ProductWarningBadges
            fragile={product.fragile}
            hazardous={product.hazardous}
            flammable={product.flammable}
            size="xs"
          />
        </div>
        <div className="flex flex-col items-end gap-1 flex-shrink-0">
          <span
            className={badgeCls(product.is_active ? 'green' : 'muted')}
          >
            {product.is_active ? tc('status.active') : tc('status.inactive')}
          </span>
          {product.is_featured && (
            <span className={`${badgeCls('amber')} inline-flex items-center gap-1`}>
              <Star className="w-3 h-3 fill-current" /> {t('products.stats.featured')}
            </span>
          )}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          {product.has_variants ? (
            <div className="flex items-baseline gap-1.5">
              <span className="text-sm font-semibold text-foreground">
                {india ? t('products.table.fromPrice', { price: formatNumber(Number(product.variant_min_price || 0)) }) : t('products.abroad.fromPrice', { price: rs(product.variant_min_price) })}
              </span>
              {product.variant_min_mrp && Number(product.variant_min_mrp) > Number(product.variant_min_price || 0) && (
                <span className="text-xs text-foreground-muted line-through">
                  {rs(product.variant_min_mrp)}
                </span>
              )}
            </div>
          ) : (
            <div className="flex items-baseline gap-1.5">
              <span className="text-sm font-semibold text-foreground">
                {rs(product.base_price)}
              </span>
              {product.mrp && Number(product.mrp) > Number(product.base_price || 0) && (
                <span className="text-xs text-foreground-muted line-through">
                  {rs(product.mrp)}
                </span>
              )}
            </div>
          )}
          <div className="text-xs text-foreground-muted mt-0.5 truncate">
            {product.categories?.name || 'N/A'} / {product.brands?.name || 'N/A'}
          </div>
        </div>
        <div className="shrink-0 space-y-0.5 text-end">
          <div className="flex items-center justify-end gap-1.5">
            <span className="text-xs text-foreground-muted">{t('products.mobile.inv')}</span>
            <span
              className={`text-sm font-semibold ${isOut ? 'text-red-600 dark:text-red-400' : isLow ? 'text-orange-500 dark:text-orange-400' : 'text-foreground'}`}
            >
              {stock}
            </span>
          </div>
          {listedStock !== null && (
            <div className="flex items-center justify-end gap-1.5">
              <span className="text-xs text-foreground-muted">{t('products.mobile.listed')}</span>
              <span className="text-sm text-foreground">{listedStock}</span>
            </div>
          )}
          <span
            className={badgeCls(isOut ? 'red' : isLow ? 'amber' : 'green')}
          >
            {isOut ? t('products.stockShort.out') : isLow ? t('products.stockShort.low') : t('products.stockShort.inStock')}
          </span>
        </div>
      </div>
    </>
  )
}
