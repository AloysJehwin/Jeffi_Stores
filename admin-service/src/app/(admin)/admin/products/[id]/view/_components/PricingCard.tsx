import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Card } from '@/components/admin/kit'
import { GREEN, discountPct } from './product-view'

function Figure({ label, children, className = 'text-foreground' }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className="min-w-0">
      <p className="mb-0.5 text-xs text-foreground-muted">{label}</p>
      <p className={`text-base font-semibold tabular-nums ${className}`}>{children}</p>
    </div>
  )
}

export function PricingCard({ p }: { p: any }) {
  const t = useTranslations('admin.commerce')
  const fmt = useStoreFormatters()
  // Abroad a product has one price and one list price: no MRP or ex-GST figure.
  const india = useStoreIsIndia()
  const figures = [
    { label: india ? 'MRP' : t('products.abroad.listPrice'), val: p.mrp },
    { label: p.has_variants ? t('products.view.pricing.from') : t('products.view.fields.sellingPrice'), val: p.has_variants ? p.variant_min_price : p.base_price },
    { label: t('products.view.pricing.exGst'), val: p.has_variants || !india ? null : p.price_ex_gst },
  ]
  const pct = discountPct(p)
  return (
    <Card title={t('products.view.pricing.title')}>
      <div className="grid grid-cols-2 gap-4">
        {figures.map(
          ({ label, val }) =>
            val != null && (
              <Figure key={label} label={label}>
                {fmt.money(Number(val))}
              </Figure>
            )
        )}
        {pct > 0 && (
          <Figure label={t('products.view.pricing.discount')} className={GREEN}>
            {t('products.view.pctOff', { pct })}
          </Figure>
        )}
      </div>
    </Card>
  )
}
