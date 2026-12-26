import { useEffect, useState } from 'react'
import { Package, Star } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import ImgWithSkeleton from '@/components/ui/ImgWithSkeleton'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import { badgeCls } from '@/components/admin/kit'
import { PreviewSellingUnits } from '@/components/admin/SellingUnits'
import { shownVariants, soldLines, unitsOnPage } from '../[id]/view/_components/product-view'

interface Props {
  product: any
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-foreground-muted">{label}</p>
      <p className="text-sm text-foreground font-medium break-words">{value}</p>
    </div>
  )
}

/** The units it sells in, from the product itself: a row of the list doesn't carry them. */
function Units({ productId }: { productId: string }) {
  const t = useTranslations('admin.commerce')
  const [full, setFull] = useState<any>(null)
  useEffect(() => {
    let current = true
    fetch(`/api/admin/products/${productId}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => current && setFull(d))
      .catch(() => {})
    return () => {
      current = false
    }
  }, [productId])
  return full && <PreviewSellingUnits product={full} units={unitsOnPage(full)} lines={soldLines(shownVariants(full))} different={t('products.mobile.differentUnits')} />
}

export default function ProductMobileDetailBody({ product: p }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  // India keeps its Rs. figures; abroad a price keeps its cents in the store's currency.
  const rs = (n: unknown) => (india ? `Rs. ${formatNumber(Number(n || 0), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : f.money(Number(n || 0)))
  const images: any[] = p.product_images || []
  const primaryImg = images.find((i: any) => i.is_primary) || images[0]
  const stock = p.has_variants ? Number(p.variant_inventory_total ?? 0) : Number(p.inventory_quantity ?? 0)

  return (
    <div className="p-5 space-y-4">
      <div className="aspect-square max-h-64 rounded-lg overflow-hidden bg-surface-secondary border border-border-default flex items-center justify-center">
        {primaryImg?.image_url || primaryImg?.thumbnail_url ? (
          <ImgWithSkeleton
            src={primaryImg.image_url || primaryImg.thumbnail_url}
            alt={p.name}
            blurhash={primaryImg.blurhash}
            className="w-full h-full object-contain"
          />
        ) : (
          <Package className="w-12 h-12 text-foreground-muted" />
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <span
          className={badgeCls(p.is_active ? 'green' : 'muted')}
        >
          {p.is_active ? tc('status.active') : tc('status.inactive')}
        </span>
        {p.is_featured && (
          <span className={`${badgeCls('amber')} inline-flex items-center gap-1`}>
            <Star className="w-3 h-3 fill-current" /> {t('products.stats.featured')}
          </span>
        )}
        <ProductWarningBadges fragile={p.fragile} hazardous={p.hazardous} flammable={p.flammable} size="xs" />
      </div>

      <div>
        <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1">{t('products.columns.price')}</p>
        {p.has_variants ? (
          <p className="text-xl font-bold text-foreground">
            {india
              ? t('products.table.fromPrice', {
                  price: formatNumber(Number(p.variant_min_price || 0), { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                })
              : t('products.abroad.fromPrice', { price: rs(p.variant_min_price) })}
          </p>
        ) : (
          <div className="flex items-baseline gap-3">
            <p className="text-xl font-bold text-foreground">
              {rs(p.base_price)}
            </p>
            {p.mrp && Number(p.mrp) > Number(p.base_price) && (
              <p className="text-sm text-foreground-muted line-through">
                {rs(p.mrp)}
              </p>
            )}
          </div>
        )}
      </div>

      <Units productId={p.id} />

      <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border-default pt-4">
        <Field label={t('products.columns.category')} value={p.categories?.name || '—'} />
        <Field label={t('products.columns.brand')} value={p.brands?.name || '—'} />
        <Field
          label={t('products.detail.inventoryStock')}
          value={
            <>
              {stock}
              {p.has_variants && <span className="ms-1 text-xs text-foreground-muted">{t('products.detail.acrossVariants')}</span>}
            </>
          }
        />
        <Field label={t('products.detail.onlineStatus')} value={p.stock_status || '—'} />
        <Field label={t('products.columns.sku')} value={p.sku || '—'} />
        {india && <Field label={t('products.detail.hsnCode')} value={p.hsn_code || '—'} />}
      </div>

      {p.description && (
        <div className="border-t border-border-default pt-4">
          <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1">{t('products.detail.description')}</p>
          <p className="text-sm text-foreground leading-relaxed line-clamp-6">{p.description}</p>
        </div>
      )}
    </div>
  )
}
